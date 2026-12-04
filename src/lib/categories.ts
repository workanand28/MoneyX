import type { Prisma } from "@prisma/client";
import { cacheLife } from "next/cache";
import { prisma } from "./prisma";

/** How many categories of their own one user can make. */
export const MAX_CUSTOM_CATEGORIES = 50;

/**
 * The built-in categories, shared by all users. They only change when the
 * seed runs, so they are read from the database once an hour per instance
 * rather than on every page view.
 */
export async function loadCategories() {
  "use cache";
  cacheLife("hours");
  return prisma.category.findMany({
    where: { userId: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, keywords: true },
  });
}

/** A category as the forms list it; `custom` marks the user's own. */
export type CategoryOption = {
  id: string;
  name: string;
  keywords: string[];
  custom: boolean;
};

/** The built-in categories and this user's own, by name. */
export async function loadUserCategories(
  userId: string,
): Promise<CategoryOption[]> {
  const [builtIn, own] = await Promise.all([
    loadCategories(),
    prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, keywords: true },
    }),
  ]);
  return [
    ...builtIn.map((category) => ({ ...category, custom: false })),
    ...own.map((category) => ({ ...category, custom: true })),
  ].sort((a, b) => a.name.localeCompare(b.name, "en-IN"));
}

/** Categories this user may put on a bill or rule: built-in, or their own. */
export function usableCategories(userId: string) {
  return {
    OR: [{ userId: null }, { userId }],
  } satisfies Prisma.CategoryWhereInput;
}

/** True when every id is a category this user may use. */
export async function areCategoriesUsable(userId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return true;
  const found = await prisma.category.count({
    where: { id: { in: unique }, ...usableCategories(userId) },
  });
  return found === unique.length;
}
