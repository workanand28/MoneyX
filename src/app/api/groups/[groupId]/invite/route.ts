import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createGroupInviteToken } from "@/lib/groups/invite";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to invite members." },
      },
      { status: 401 },
    );
  }
  const { groupId } = await context.params;
  const membership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: { groupId, userId: session.user.id },
    },
    select: { groupId: true },
  });
  if (!membership) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "You are not a group member." } },
      { status: 403 },
    );
  }

  const token = createGroupInviteToken(groupId);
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
