import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { usableCategories } from "@/lib/categories";
import { categorizationPreferenceSchema } from "@/lib/bills/schema";
import { normalizeCategoryKey } from "@/lib/categorize";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

function errorResponse(
  status: number,
  code: string,
  message: string,
  fields?: Record<string, string[] | undefined>,
) {
  return NextResponse.json(
    { error: { code, message, ...(fields ? { fields } : {}) } },
    { status },
  );
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(
      401,
      "UNAUTHORIZED",
      "Sign in to save category rules.",
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(
      400,
      "INVALID_JSON",
      "Request body must be valid JSON.",
    );
  }

  const parsed = categorizationPreferenceSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      422,
      "VALIDATION_ERROR",
      "Invalid category preference.",
      getFieldErrors(parsed.error),
    );
  }

  const itemKey = normalizeCategoryKey(parsed.data.itemName);
  const merchantKey = parsed.data.merchant
    ? normalizeCategoryKey(parsed.data.merchant)
    : "";
  const { categoryId } = parsed.data;

  if (categoryId) {
    const category = await prisma.category.findFirst({
      where: { id: categoryId, ...usableCategories(session.user.id) },
      select: { id: true },
    });
    if (!category) {
      return errorResponse(
        422,
        "INVALID_CATEGORY",
        "The selected category no longer exists.",
      );
    }
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.personalItemCategoryRule.upsert({
      where: {
        userId_itemKey: { userId: session.user.id, itemKey },
      },
      update: { categoryId },
      create: { userId: session.user.id, itemKey, categoryId },
    });

    if (merchantKey && categoryId) {
      await transaction.merchantCategoryPreference.upsert({
        where: {
          userId_merchantKey: { userId: session.user.id, merchantKey },
        },
        update: { categoryId },
        create: { userId: session.user.id, merchantKey, categoryId },
      });
    }
  });

  return NextResponse.json({ data: { saved: true } });
}
