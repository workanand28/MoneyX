import {
  GroupManager,
  type GroupBill,
  type GroupCategory,
  type GroupSummary,
} from "@/components/group-manager";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import {
  calculateGroupBalances,
  collectBalanceMemberIds,
} from "@/lib/balances";
import { createUpiPaymentLink } from "@/lib/upi";
import { loadUserCategories } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);

  const [{ token }, memberships, categories, bills, profile] =
    await Promise.all([
      searchParams,
      prisma.groupMember.findMany({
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
                  id: true,
                  userId: true,
                  user: { select: { name: true } },
                },
              },
              rules: {
                select: {
                  categoryId: true,
                  memberId: true,
                  mode: true,
                  ratio: true,
                },
              },
              billSplits: {
                select: {
                  payerId: true,
                  bill: { select: { totalPaise: true } },
                  shares: { select: { userId: true, sharePaise: true } },
                },
              },
              settlements: {
                where: { status: { in: ["pending", "settled"] } },
                orderBy: { createdAt: "asc" },
                select: {
                  id: true,
                  userId: true,
                  toUserId: true,
                  amountPaise: true,
                  status: true,
                  recipientVpa: true,
                  senderConfirmedAt: true,
                  recipientConfirmedAt: true,
                  user: { select: { name: true } },
                  recipient: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      loadUserCategories(session.user.id),
      prisma.bill.findMany({
        where: { userId: session.user.id },
        orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
        take: 100,
        select: {
          id: true,
          merchant: true,
          totalPaise: true,
          items: { select: { id: true, name: true } },
          split: { select: { groupId: true } },
        },
      }),
      prisma.profile.findUnique({
        where: { userId: session.user.id },
        select: { upiVpa: true },
      }),
    ]);
  const groups: GroupSummary[] = memberships.map(({ group }) => {
    const splits = group.billSplits.map((split) => ({
      payerId: split.payerId,
      totalPaise: split.bill.totalPaise,
      shares: split.shares,
    }));
    const settled = group.settlements
      .filter((settlement) => settlement.status === "settled")
      .map((settlement) => ({
        fromUserId: settlement.userId,
        toUserId: settlement.toUserId,
        amountPaise: settlement.amountPaise,
      }));
    const balanceMembers = collectBalanceMemberIds({
      members: group.members.map(({ userId }) => ({ id: userId })),
      splits,
      settlements: settled,
    });
    const balances = calculateGroupBalances(balanceMembers, splits, settled);
    return {
      ...group,
      type:
        group.type === "flat" || group.type === "trip" ? group.type : "friends",
      members: group.members.map(({ id, userId, user }) => ({
        id,
        userId,
        name: user.name,
      })),
      rules: group.rules.flatMap((rule) =>
        rule.categoryId && (rule.mode === "exclude" || rule.mode === "ratio")
          ? [
              {
                categoryId: rule.categoryId,
                memberId: rule.memberId,
                mode: rule.mode,
                ratio: rule.ratio,
              },
            ]
          : [],
      ),
      balances: Object.fromEntries(
        Object.entries(balances.netPaise).map(([userId, amountPaise]) => [
          userId,
          amountPaise.toString(),
        ]),
      ),
      transfers: balances.transfers.map((transfer) => ({
        ...transfer,
        amountPaise: transfer.amountPaise.toString(),
      })),
      pendingSettlements: group.settlements
        .filter((settlement) => settlement.status === "pending")
        .map((settlement) => ({
          id: settlement.id,
          fromUserId: settlement.userId,
          toUserId: settlement.toUserId,
          fromName: settlement.user.name,
          toName: settlement.recipient.name,
          amountPaise: settlement.amountPaise.toString(),
          recipientVpa: settlement.recipientVpa,
          senderConfirmed: settlement.senderConfirmedAt !== null,
          recipientConfirmed: settlement.recipientConfirmedAt !== null,
          upiUrl: settlement.recipientVpa
            ? createUpiPaymentLink({
                vpa: settlement.recipientVpa,
                name: settlement.recipient.name,
                amountPaise: settlement.amountPaise,
              })
            : null,
        })),
    };
  });
  const categoryOptions: GroupCategory[] = categories.map(({ id, name }) => ({
    id,
    name,
  }));
  const billOptions: GroupBill[] = bills.map((bill) => ({
    id: bill.id,
    merchant: bill.merchant,
    totalPaise: bill.totalPaise.toString(),
    items: bill.items,
    splitGroupId: bill.split?.groupId ?? null,
  }));

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="enter text-3xl font-bold sm:text-4xl">Groups</h1>
      <GroupManager
        currentUserId={session.user.id}
        groups={groups}
        inviteToken={token ?? ""}
        categories={categoryOptions}
        bills={billOptions}
        myUpiVpa={profile?.upiVpa ?? ""}
      />
    </main>
  );
}
