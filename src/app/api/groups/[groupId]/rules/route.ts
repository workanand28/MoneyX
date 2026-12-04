import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { usableCategories } from "@/lib/categories";
import { saveGroupRulesSchema } from "@/lib/groups/schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function PUT(
  request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to edit group rules.",
        },
      },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId } = await context.params;
  const membership = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId: session.user.id } },
    select: { groupId: true },
  });
  if (!membership) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "You are not a group member." } },
      { status: 403 },
    );
  }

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
  const parsed = saveGroupRulesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid category split rules.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const [members, categories] = await Promise.all([
    prisma.groupMember.findMany({
      where: { groupId },
      select: { id: true },
    }),
    prisma.category.findMany({
      where: {
        id: {
          in: [
            ...new Set(parsed.data.rules.map(({ categoryId }) => categoryId)),
          ],
        },
        ...usableCategories(session.user.id),
      },
      select: { id: true },
    }),
  ]);
  const memberIds = new Set(members.map(({ id }) => id));
  const categoryIds = new Set(categories.map(({ id }) => id));
  if (
    parsed.data.rules.some(
      (rule) =>
        !memberIds.has(rule.memberId) || !categoryIds.has(rule.categoryId),
    )
  ) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_RULE_REFERENCE",
          message: "A rule references a category or member outside this group.",
        },
      },
      { status: 422 },
    );
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.splitRule.deleteMany({ where: { groupId } });
    if (parsed.data.rules.length) {
      await transaction.splitRule.createMany({
        data: parsed.data.rules.map((rule) => ({
          groupId,
          categoryId: rule.categoryId,
          memberId: rule.memberId,
          mode: rule.mode,
          ratio: rule.ratio,
        })),
      });
    }
  });

  return NextResponse.json({ data: { saved: parsed.data.rules.length } });
}
