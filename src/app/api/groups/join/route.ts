import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { verifyGroupInviteToken } from "@/lib/groups/invite";
import { joinGroupSchema } from "@/lib/groups/schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to join a group." } },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      { status: 400 },
    );
  }

  const parsed = joinGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid group invite.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const invite = verifyGroupInviteToken(parsed.data.token);
  if (!invite) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_INVITE",
          message: "This invite link is invalid or has expired.",
        },
      },
      { status: 422 },
    );
  }

  const found = await prisma.group.findUnique({
    where: { id: invite.groupId },
    select: { id: true, name: true, type: true, inviteVersion: true },
  });
  if (!found) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "This group no longer exists." } },
      { status: 404 },
    );
  }
  const { inviteVersion, ...group } = found;
  if (invite.version !== inviteVersion) {
    return NextResponse.json(
      {
        error: {
          code: "INVITE_REVOKED",
          message:
            "This invite link was turned off. Ask a group member for a new one.",
        },
      },
      { status: 410 },
    );
  }

  await prisma.groupMember.upsert({
    where: {
      groupId_userId: { groupId: group.id, userId: session.user.id },
    },
    update: {},
    create: { groupId: group.id, userId: session.user.id },
  });

  return NextResponse.json({ data: group });
}
