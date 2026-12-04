import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createGroupSchema } from "@/lib/groups/schema";
import { limitWrites } from "@/lib/rate-limit";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to view groups." } },
      { status: 401 },
    );
  }

  const memberships = await prisma.groupMember.findMany({
    where: { userId: session.user.id },
    orderBy: { group: { createdAt: "desc" } },
    select: {
      group: {
        select: {
          id: true,
          name: true,
          type: true,
          createdById: true,
          members: {
            orderBy: { id: "asc" },
            select: {
              userId: true,
              user: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  return NextResponse.json({
    data: memberships.map(({ group }) => ({
      ...group,
      members: group.members.map(({ userId, user }) => ({
        id: userId,
        name: user.name,
      })),
    })),
  });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to create a group." },
      },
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

  const parsed = createGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Enter a group name and type.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const { clientId, name, type } = parsed.data;
  const existing = await prisma.group.findUnique({
    where: {
      createdById_clientId: {
        createdById: session.user.id,
        clientId,
      },
    },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json(
      {
        error: {
          code: "CLIENT_ID_CONFLICT",
          message: "This group creation request has already been used.",
        },
        data: { id: existing.id },
      },
      { status: 409 },
    );
  }

  try {
    const group = await prisma.group.create({
      data: {
        clientId,
        createdById: session.user.id,
        name,
        type,
        members: { create: { userId: session.user.id } },
      },
      select: { id: true, name: true, type: true },
    });
    return NextResponse.json({ data: group }, { status: 201 });
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "P2002") {
      const duplicate = await prisma.group.findUnique({
        where: {
          createdById_clientId: {
            createdById: session.user.id,
            clientId,
          },
        },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json(
          {
            error: {
              code: "CLIENT_ID_CONFLICT",
              message: "This group creation request has already been used.",
            },
            data: { id: duplicate.id },
          },
          { status: 409 },
        );
      }
    }
    throw cause;
  }
}
