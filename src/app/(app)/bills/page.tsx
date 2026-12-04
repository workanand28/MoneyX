import { Suspense } from "react";
import { BillCapture } from "@/components/bill-capture";
import { BillList, type SavedBillListItem } from "@/components/bill-list";
import { CategoryManager } from "@/components/category-manager";
import type { BillReviewCategory } from "@/components/bill-review";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { billSelect, serializeBill } from "@/lib/bills/serialize";
import type { CategorizationMemory } from "@/lib/categorize";
import { loadUserCategories } from "@/lib/categories";
import { buildExpenseHistory } from "@/lib/expense-suggestions";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

async function BillPageContent() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);

  const userId = session.user.id;
  const [categories, bills, profile, merchantPreferences, itemCategoryRules] =
    await Promise.all([
      loadUserCategories(userId),
      prisma.bill.findMany({
        // Bills a group member split with you also count toward your spend.
        where: { OR: [{ userId }, { shares: { some: { userId } } }] },
        orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
        select: {
          ...billSelect,
          userId: true,
          user: { select: { name: true } },
          shares: { where: { userId }, select: { sharePaise: true } },
        },
      }),
      prisma.profile.findUnique({
        where: { userId },
        select: { cycleDay: true },
      }),
      prisma.merchantCategoryPreference.findMany({
        where: { userId },
        select: { merchantKey: true, categoryId: true },
      }),
      prisma.personalItemCategoryRule.findMany({
        where: { userId },
        select: { itemKey: true, categoryId: true },
      }),
    ]);
  if (!profile) redirect("/onboarding");

  const savedBills = bills.map(
    ({ userId: ownerId, user, shares, ...bill }): SavedBillListItem => ({
      ...serializeBill(bill),
      sharePaise: (shares[0]?.sharePaise ?? 0n).toString(),
      paidBy: ownerId === userId ? null : user.name,
    }),
  );
  // Suggestions for "What was it for?", from what this user entered: a group
  // mate's bill names were typed by them.
  const expenseHistory = buildExpenseHistory(
    bills
      .filter((bill) => bill.userId === userId)
      .map((bill) => ({
        merchant: bill.merchant,
        billDate: bill.billDate.toISOString().slice(0, 10),
        items: bill.items,
      })),
  );
  const categoryOptions: BillReviewCategory[] = categories;
  const categorizationMemory: CategorizationMemory = {
    merchantCategories: Object.fromEntries(
      merchantPreferences.map(({ merchantKey, categoryId }) => [
        merchantKey,
        categoryId,
      ]),
    ),
    itemCategories: Object.fromEntries(
      itemCategoryRules.map(({ itemKey, categoryId }) => [itemKey, categoryId]),
    ),
  };

  return (
    <>
      <BillCapture
        categories={categoryOptions}
        categorizationMemory={categorizationMemory}
        expenseHistory={expenseHistory}
        userId={userId}
      />
      <CategoryManager categories={categoryOptions} />
      <BillList
        bills={savedBills}
        categories={categoryOptions}
        cycleDay={profile.cycleDay}
        userId={userId}
      />
    </>
  );
}

export default function BillsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="enter text-3xl font-bold sm:text-4xl">Bills</h1>
      <Suspense
        fallback={
          <p className="mt-6 text-sm text-muted-foreground" role="status">
            Loading your bills…
          </p>
        }
      >
        <BillPageContent />
      </Suspense>
    </main>
  );
}
