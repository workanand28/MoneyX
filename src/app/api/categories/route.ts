import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  errorResponse,
  invalidJsonError,
  readJsonBody,
  validationError,
} from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { MAX_CUSTOM_CATEGORIES, usableCategories } from "@/lib/categories";
import { normalizeCategoryKey } from "@/lib/categorize";
import { customCategorySchema } from "@/lib/category-schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

/** Makes a category of the user's own, such as "Pet care" or "Gym". */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to add a category.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const userId = session.user.id;

  const body = await readJsonBody(request);
  if (body === undefined) return invalidJsonError();
  const parsed = customCategorySchema.safeParse(body);
  if (!parsed.success) {
    return validationError(
      parsed.error,
      parsed.error.issues[0]?.message ?? "Invalid category.",
    );
  }
  const { name } = parsed.data;
  const key = normalizeCategoryKey(name);

  const usable = await prisma.category.findMany({
    where: usableCategories(userId),
    select: { id: true, name: true, keywords: true, userId: true },
  });
  const existing = usable.find(
    (category) => normalizeCategoryKey(category.name) === key,
  );
  if (existing) {
    // The form picks the existing one instead of making a second.
    return NextResponse.json(
      {
        error: {
          code: "CATEGORY_EXISTS",
          message: `${existing.name} is already a category.`,
          existing: {
            id: existing.id,
            name: existing.name,
            keywords: existing.keywords,
            custom: existing.userId !== null,
          },
        },
      },
      { status: 409 },
    );
  }
  const own = usable.filter((category) => category.userId === userId).length;
  if (own >= MAX_CUSTOM_CATEGORIES) {
    return errorResponse(
      422,
      "TOO_MANY_CATEGORIES",
      `You can have up to ${MAX_CUSTOM_CATEGORIES} categories of your own. Delete one to add another.`,
    );
  }

  const category = await prisma.category.create({
    data: {
      userId,
      name,
      slug: `custom-${randomUUID()}`,
      // Items named like the category are filed under it automatically.
      keywords: [key],
    },
    select: { id: true, name: true, keywords: true },
  });
  return NextResponse.json(
    { data: { ...category, custom: true } },
    { status: 201 },
  );
}
