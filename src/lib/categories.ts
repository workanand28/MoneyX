import { cacheLife } from "next/cache";
import { prisma } from "./prisma";

/**
 * Every category, shared by all users. Categories only change when the seed
 * runs, so they are read from the database once an hour per instance rather
 * than on every page view.
 */
export async function loadCategories() {
  "use cache";
  cacheLife("hours");
  return prisma.category.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, keywords: true },
  });
}
