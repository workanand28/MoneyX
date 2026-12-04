import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { createGroupInviteToken } from "@/lib/groups/invite";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ groupId: string }> };

async function findMembership(groupId: string, userId: string) {
  return prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
    select: { groupId: true, group: { select: { inviteVersion: true } } },
  });
}

export async function POST(request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to invite members." },
      },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId } = await context.params;
  const membership = await findMembership(groupId, session.user.id);
  if (!membership) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "You are not a group member." } },
      { status: 403 },
    );
  }

  const token = createGroupInviteToken(groupId, membership.group.inviteVersion);
  const inviteUrl = new URL(
    `/groups/join?token=${encodeURIComponent(token)}`,
    request.url,
  ).toString();
  return NextResponse.json({
    data: {
      inviteUrl,
      expiresInSeconds: 7 * 24 * 60 * 60,
    },
  });
}

/**
 * Turns off every invite link made so far, such as one shared too widely.
 * Any member may do it: it only stops new people joining.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to manage invites.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId } = await context.params;
  const membership = await findMembership(groupId, session.user.id);
  if (!membership) {
    return errorResponse(403, "FORBIDDEN", "You are not a group member.");
  }
  await prisma.group.update({
    where: { id: groupId },
    data: { inviteVersion: { increment: 1 } },
  });
  return NextResponse.json({ data: { revoked: true } });
}
