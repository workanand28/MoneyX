import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ categoryId: string }> };

/**
 * Deletes one of the user's own categories. Bill items in it become
 * uncategorized; rules that pointed at it go too, since a rule without a
 * category would otherwise apply to every uncategorized item.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to delete a category.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const userId = session.user.id;
  const { categoryId } = await context.params;

  const deleted = await prisma.$transaction(async (transaction) => {
    const category = await transaction.category.findFirst({
      where: { id: categoryId, userId },
      select: { id: true },
    });
    if (!category) return false;
    await transaction.splitRule.deleteMany({ where: { categoryId } });
    await transaction.merchantCategoryPreference.deleteMany({
      where: { categoryId },
    });
    await transaction.personalItemCategoryRule.deleteMany({
      where: { categoryId },
    });
    await transaction.category.delete({ where: { id: categoryId } });
    return true;
  });
  // Another user's category answers like a missing one.
  if (!deleted) {
    return errorResponse(404, "NOT_FOUND", "That category was not found.");
  }
  return NextResponse.json({ data: { id: categoryId } });
}
