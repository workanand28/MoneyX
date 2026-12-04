"use client";

import { randomId } from "@/lib/random-id";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRupees } from "@/lib/money";
import { GroupBalancePanel } from "@/components/group-balance-panel";
import { EmptyState } from "./empty-state";

export type GroupCategory = { id: string; name: string };
export type GroupBill = {
  id: string;
  merchant: string;
  totalPaise: string;
  items: { id: string; name: string }[];
  splitGroupId: string | null;
};
export type GroupRule = {
  categoryId: string;
  memberId: string;
  mode: "exclude" | "ratio";
  ratio: number;
};
export type GroupTransfer = {
  fromUserId: string;
  toUserId: string;
  amountPaise: string;
};
export type PendingGroupSettlement = {
  id: string;
  fromUserId: string;
  toUserId: string;
  fromName: string;
  toName: string;
  amountPaise: string;
  recipientVpa: string | null;
  senderConfirmed: boolean;
  recipientConfirmed: boolean;
  upiUrl: string | null;
};
export type GroupSummary = {
  id: string;
  name: string;
  type: "flat" | "trip" | "friends";
  createdById: string;
  members: { id: string; userId: string; name: string }[];
  rules: GroupRule[];
  balances: Record<string, string>;
  transfers: GroupTransfer[];
  pendingSettlements: PendingGroupSettlement[];
};

type GroupManagerProps = {
  groups: GroupSummary[];
  currentUserId: string;
  inviteToken: string;
  categories: GroupCategory[];
  bills: GroupBill[];
  myUpiVpa: string;
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
}

function getErrorMessage(body: unknown, fallback: string): string {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "object" &&
    body.error !== null &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

function withoutKey(record: Record<string, string>, key: string) {
  const next = { ...record };
  delete next[key];
  return next;
}

export function GroupManager({
  groups,
  currentUserId,
  inviteToken,
  categories,
  bills,
  myUpiVpa,
}: GroupManagerProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [type, setType] = useState<GroupSummary["type"]>("friends");
  const [token, setToken] = useState(inviteToken);
  const [inviteUrls, setInviteUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [upiVpa, setUpiVpa] = useState(myUpiVpa);
  // The member a remove is waiting to be confirmed for.
  const [confirmingRemoval, setConfirmingRemoval] = useState<{
    groupId: string;
    userId: string;
  } | null>(null);

  async function saveUpiVpa(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/me/upi-vpa", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ upiVpa }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not save your UPI ID."));
      }
      setNotice("UPI ID saved for receiving group payments.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save UPI ID.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function createGroup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: randomId(),
          name,
          type,
        }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not create the group."));
      }
      setName("");
      setNotice("Group created.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create the group.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function joinGroup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setIsSubmitting(true);
    try {
      const candidate = token.includes("token=")
        ? new URL(token).searchParams.get("token")
        : token.trim();
      if (!candidate)
        throw new Error("Enter a valid group invite link or token.");
      const response = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: candidate }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not join the group."));
      }
      setToken("");
      setNotice("You joined the group.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not join the group.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function createInvite(groupId: string) {
    setError("");
    setNotice("");
    setBusyGroupId(groupId);
    try {
      const response = await fetch(`/api/groups/${groupId}/invite`, {
        method: "POST",
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not create an invite."));
      }
      if (
        typeof body !== "object" ||
        body === null ||
        !("data" in body) ||
        typeof body.data !== "object" ||
        body.data === null ||
        !("inviteUrl" in body.data) ||
        typeof body.data.inviteUrl !== "string"
      ) {
        throw new Error("The server returned an invalid group invite.");
      }
      const inviteUrl = body.data.inviteUrl;
      setInviteUrls((current) => ({
        ...current,
        [groupId]: inviteUrl,
      }));
      setNotice("Invite link created. It expires in 7 days.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create an invite.",
      );
    } finally {
      setBusyGroupId(null);
    }
  }

  async function copyInvite(groupId: string) {
    const inviteUrl = inviteUrls[groupId];
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice("Invite link copied.");
      setError("");
    } catch {
      setError("Could not copy the invite link. Select and copy it manually.");
    }
  }

  /** Stops every invite link made so far from working. */
  async function turnOffInvites(groupId: string) {
    setError("");
    setNotice("");
    setBusyGroupId(groupId);
    try {
      const response = await fetch(`/api/groups/${groupId}/invite`, {
        method: "DELETE",
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, "Could not turn off the invite links."),
        );
      }
      setInviteUrls((current) => withoutKey(current, groupId));
      setNotice(
        "Earlier invite links no longer work. Create a new one to invite someone.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not turn off the invite links.",
      );
    } finally {
      setBusyGroupId(null);
    }
  }

  async function removeMember(
    group: GroupSummary,
    member: GroupSummary["members"][number],
  ) {
    setError("");
    setNotice("");
    setBusyGroupId(group.id);
    try {
      const response = await fetch(
        `/api/groups/${group.id}/members/${encodeURIComponent(member.userId)}`,
        { method: "DELETE" },
      );
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not remove the member."));
      }
      setConfirmingRemoval(null);
      setInviteUrls((current) => withoutKey(current, group.id));
      setNotice(
        `${member.name} was removed from ${group.name}. Earlier invite links no longer work.`,
      );
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove the member.",
      );
    } finally {
      setBusyGroupId(null);
    }
  }

  async function leaveGroup(groupId: string) {
    setError("");
    setNotice("");
    setBusyGroupId(groupId);
    try {
      const response = await fetch(`/api/groups/${groupId}/members/me`, {
        method: "DELETE",
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not leave the group."));
      }
      setNotice("You left the group.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not leave the group.",
      );
    } finally {
      setBusyGroupId(null);
    }
  }

  const input =
    "mt-1.5 block h-11 w-full rounded-xl border bg-card px-3.5 text-sm font-normal";

  const joinSection = (
    <section aria-labelledby="join-heading">
      <h3 className="font-semibold" id="join-heading">
        Join a group
      </h3>
      <form className="mt-3 flex items-end gap-2" onSubmit={joinGroup}>
        <label className="min-w-0 flex-1 text-sm font-medium">
          Invite link or token
          <input
            className={input}
            onChange={(event) => setToken(event.currentTarget.value)}
            placeholder="Paste a MoneyX invite link"
            value={token}
          />
        </label>
        <button
          className="pressable h-11 shrink-0 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground"
          disabled={isSubmitting || !token.trim()}
          type="submit"
        >
          Join group
        </button>
      </form>
    </section>
  );

  return (
    <div className="mt-8 space-y-10">
      {error ? (
        <p
          className="border-l-2 border-destructive py-1 pl-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="border-l-2 border-ink py-1 pl-3 text-sm" role="status">
          {notice}
        </p>
      ) : null}

      {/* Someone who followed an invite came here to join. */}
      {inviteToken ? <div className="enter">{joinSection}</div> : null}

      <section aria-label="Your groups" className="enter">
        <div className="flex items-baseline justify-between gap-3 border-b pb-3">
          <h2 className="font-heading text-2xl font-semibold">Your groups</h2>
          {groups.length ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              {groups.length}
            </p>
          ) : null}
        </div>
        {groups.length === 0 ? (
          <EmptyState kind="groups">
            You haven’t joined any groups yet. Start one below, or paste an
            invite from a friend.
          </EmptyState>
        ) : (
          <ul className="row-list">
            {groups.map((group) => {
              // The creator runs the group; if they have left, anyone does.
              const canManage =
                group.createdById === currentUserId ||
                !group.members.some(
                  ({ userId }) => userId === group.createdById,
                );
              return (
                <li className="py-6" key={group.id}>
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-11 shrink-0 place-items-center rounded-full bg-wash font-heading text-base leading-none font-semibold text-ink"
                    >
                      {group.name.trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-heading text-lg font-semibold">
                        {group.name}
                      </h3>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        <span className="capitalize">{group.type}</span> ·{" "}
                        {group.members.length}{" "}
                        {group.members.length === 1 ? "member" : "members"}
                      </p>
                    </div>
                    <button
                      className="pressable shrink-0 rounded-full bg-secondary px-4 py-2 text-sm font-semibold hover:bg-muted"
                      disabled={busyGroupId === group.id}
                      onClick={() => void createInvite(group.id)}
                      type="button"
                    >
                      Create invite
                    </button>
                  </div>
                  <ul
                    aria-label={`Members of ${group.name}`}
                    className="mt-3 ml-14 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground"
                  >
                    {group.members.map((member) => {
                      const confirming =
                        confirmingRemoval?.groupId === group.id &&
                        confirmingRemoval.userId === member.userId;
                      return (
                        <li
                          className="inline-flex flex-wrap items-center gap-1"
                          key={member.id}
                        >
                          {member.name}
                          {member.userId === currentUserId ? " (you)" : ""}
                          {canManage && member.userId !== currentUserId ? (
                            confirming ? (
                              <span className="inline-flex flex-wrap items-center gap-1 text-foreground">
                                <span>
                                  Remove {member.name}? Bills they split here
                                  become theirs alone.
                                </span>
                                <button
                                  className="pressable rounded-full px-2 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
                                  disabled={busyGroupId === group.id}
                                  onClick={() =>
                                    void removeMember(group, member)
                                  }
                                  type="button"
                                >
                                  Remove
                                </button>
                                <button
                                  className="pressable rounded-full px-2 py-0.5 text-xs font-semibold hover:bg-secondary"
                                  onClick={() => setConfirmingRemoval(null)}
                                  type="button"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                aria-label={`Remove ${member.name} from ${group.name}`}
                                className="pressable rounded-full px-1.5 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
                                onClick={() =>
                                  setConfirmingRemoval({
                                    groupId: group.id,
                                    userId: member.userId,
                                  })
                                }
                                type="button"
                              >
                                Remove
                              </button>
                            )
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    className="mt-2 ml-14 rounded-full px-0 text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    disabled={busyGroupId === group.id}
                    onClick={() => void turnOffInvites(group.id)}
                    type="button"
                  >
                    Turn off invite links
                  </button>
                  {inviteUrls[group.id] ? (
                    <div className="mt-4 ml-14 flex gap-2">
                      <input
                        aria-label={`Invite link for ${group.name}`}
                        className="h-10 min-w-0 flex-1 rounded-full border bg-card px-4 text-sm"
                        readOnly
                        value={inviteUrls[group.id]}
                      />
                      <button
                        className="pressable h-10 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
                        onClick={() => void copyInvite(group.id)}
                        type="button"
                      >
                        Copy
                      </button>
                    </div>
                  ) : null}
                  <GroupSplitAndRules
                    bills={bills}
                    categories={categories}
                    group={group}
                    currentUserId={currentUserId}
                  />
                  <button
                    className="mt-3 -ml-3 rounded-full px-3 py-1.5 text-sm font-medium text-destructive hover:bg-destructive/10"
                    disabled={busyGroupId === group.id}
                    onClick={() => void leaveGroup(group.id)}
                    type="button"
                  >
                    Leave group
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="manage-heading"
        className="enter enter-1 space-y-10 border-t pt-8"
      >
        <h2 className="section-label" id="manage-heading">
          Start, join or get paid
        </h2>
        <section aria-labelledby="create-heading">
          <h3 className="font-semibold" id="create-heading">
            Create a group
          </h3>
          <form
            className="mt-3 grid grid-cols-[1fr_auto] gap-2"
            onSubmit={createGroup}
          >
            <label className="text-sm font-medium">
              Group name
              <input
                className={input}
                maxLength={80}
                onChange={(event) => setName(event.currentTarget.value)}
                placeholder="Flat 4B"
                required
                value={name}
              />
            </label>
            <label className="text-sm font-medium">
              Type
              <select
                className={input}
                onChange={(event) =>
                  setType(event.currentTarget.value as GroupSummary["type"])
                }
                value={type}
              >
                <option value="flat">Flat</option>
                <option value="trip">Trip</option>
                <option value="friends">Friends</option>
              </select>
            </label>
            <button
              className="pressable col-span-2 mt-1 h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
              disabled={isSubmitting}
              type="submit"
            >
              Create group
            </button>
          </form>
        </section>

        {inviteToken ? null : joinSection}

        <section aria-labelledby="upi-heading">
          <h3 className="font-semibold" id="upi-heading">
            UPI ID
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Members who owe you get a payment link to this ID.
          </p>
          <form className="mt-3 flex items-center gap-2" onSubmit={saveUpiVpa}>
            <label className="sr-only" htmlFor="upi-vpa">
              Your UPI ID
            </label>
            <input
              autoComplete="off"
              className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-3.5 text-sm"
              id="upi-vpa"
              onChange={(event) => setUpiVpa(event.currentTarget.value)}
              placeholder="name@bank"
              required
              value={upiVpa}
            />
            <button
              className="pressable h-11 shrink-0 rounded-full bg-secondary px-5 text-sm font-semibold hover:bg-muted"
              disabled={isSubmitting}
              type="submit"
            >
              Save UPI ID
            </button>
          </form>
        </section>
      </section>
    </div>
  );
}

function GroupSplitAndRules({
  group,
  categories,
  bills,
  currentUserId,
}: {
  group: GroupSummary;
  categories: GroupCategory[];
  bills: GroupBill[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<
    "equal" | "by_item" | "by_shares" | "by_percentage"
  >("equal");
  const [selectedBillId, setSelectedBillId] = useState("");
  const [weights, setWeights] = useState<Record<string, string>>(
    Object.fromEntries(group.members.map(({ userId }) => [userId, "1"])),
  );
  const [assignments, setAssignments] = useState<Record<string, string[]>>({});
  const [ruleCategoryId, setRuleCategoryId] = useState(categories[0]?.id ?? "");
  const [ruleMemberId, setRuleMemberId] = useState(group.members[0]?.id ?? "");
  const [ruleMode, setRuleMode] = useState<"exclude" | "ratio">("exclude");
  const [ruleRatio, setRuleRatio] = useState("40");
  const [rules, setRules] = useState(group.rules);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const selectedBill = bills.find((bill) => bill.id === selectedBillId);

  function changeMode(value: typeof mode) {
    setMode(value);
    if (group.members.length === 0) return;
    if (value === "by_percentage") {
      const base = Math.floor(100 / group.members.length);
      const remainder = 100 % group.members.length;
      setWeights(
        Object.fromEntries(
          group.members.map(({ userId }, index) => [
            userId,
            String(base + (index < remainder ? 1 : 0)),
          ]),
        ),
      );
    } else if (value === "by_shares") {
      setWeights(
        Object.fromEntries(group.members.map(({ userId }) => [userId, "1"])),
      );
    }
  }

  function updateAssignment(itemId: string, userId: string, checked: boolean) {
    setAssignments((current) => {
      const currentMembers = current[itemId] ?? [];
      return {
        ...current,
        [itemId]: checked
          ? [...new Set([...currentMembers, userId])]
          : currentMembers.filter((memberId) => memberId !== userId),
      };
    });
  }

  async function saveRules() {
    setError("");
    setNotice("");
    setIsSaving(true);
    try {
      const response = await fetch(`/api/groups/${group.id}/rules`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rules }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not save group rules."));
      }
      setNotice("Category rules saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save rules.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  function addRule() {
    const ratio = ruleMode === "exclude" ? 0 : Number(ruleRatio);
    const nextRule: GroupRule = {
      categoryId: ruleCategoryId,
      memberId: ruleMemberId,
      mode: ruleMode,
      ratio,
    };
    setRules((current) => [
      ...current.filter(
        (rule) =>
          rule.categoryId !== nextRule.categoryId ||
          rule.memberId !== nextRule.memberId,
      ),
      nextRule,
    ]);
  }

  async function removeSplit() {
    setError("");
    setNotice("");
    setIsSaving(true);
    try {
      const response = await fetch(
        `/api/groups/${group.id}/split?billId=${encodeURIComponent(selectedBillId)}`,
        { method: "DELETE" },
      );
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not remove the split."));
      }
      setNotice("Split removed. The bill is now only your spending.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove the split.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function splitBill(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setIsSaving(true);
    try {
      const values = Object.fromEntries(
        group.members.map(({ userId }) => [
          userId,
          Number(weights[userId] ?? "0"),
        ]),
      );
      const response = await fetch(`/api/groups/${group.id}/split`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: selectedBillId,
          mode,
          ...(mode === "by_shares" ? { shares: values } : {}),
          ...(mode === "by_percentage" ? { percentages: values } : {}),
          ...(mode === "by_item"
            ? {
                itemAssignments:
                  selectedBill?.items.map((item) => ({
                    itemId: item.id,
                    memberIds: assignments[item.id] ?? [],
                  })) ?? [],
              }
            : {}),
        }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(getErrorMessage(body, "Could not split this bill."));
      }
      if (
        typeof body !== "object" ||
        body === null ||
        !("data" in body) ||
        typeof body.data !== "object" ||
        body.data === null ||
        !("shares" in body.data) ||
        typeof body.data.shares !== "object" ||
        body.data.shares === null
      ) {
        throw new Error("The server returned invalid split shares.");
      }
      const shareValues = body.data.shares as Record<string, unknown>;
      const summary = group.members
        .map(({ userId, name }) => {
          const amount = shareValues[userId];
          if (typeof amount !== "string" || !/^\d+$/.test(amount)) {
            throw new Error("The server returned an invalid member share.");
          }
          return `${name}: ${formatRupees(BigInt(amount))}`;
        })
        .join(" · ");
      setNotice(`Bill split saved. ${summary}`);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not split this bill.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <details className="mt-4 border-t pt-4">
        <summary className="cursor-pointer text-sm font-semibold">
          Split bills and category rules
        </summary>
        <div className="mt-4 space-y-5">
          <section>
            <h4 className="text-sm font-medium">Category rules</h4>
            {categories.length && group.members.length ? (
              <>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-medium">
                    Category
                    <select
                      className="mt-1.5 block w-full rounded-xl border bg-card px-3 py-2.5 text-sm"
                      onChange={(event) =>
                        setRuleCategoryId(event.currentTarget.value)
                      }
                      value={ruleCategoryId}
                    >
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium">
                    Member
                    <select
                      className="mt-1.5 block w-full rounded-xl border bg-card px-3 py-2.5 text-sm"
                      onChange={(event) =>
                        setRuleMemberId(event.currentTarget.value)
                      }
                      value={ruleMemberId}
                    >
                      {group.members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium">
                    Rule
                    <select
                      className="mt-1.5 block w-full rounded-xl border bg-card px-3 py-2.5 text-sm"
                      onChange={(event) =>
                        setRuleMode(
                          event.currentTarget.value as "exclude" | "ratio",
                        )
                      }
                      value={ruleMode}
                    >
                      <option value="exclude">Exclude from category</option>
                      <option value="ratio">Fixed ratio weight</option>
                    </select>
                  </label>
                  {ruleMode === "ratio" ? (
                    <label className="text-xs font-medium">
                      Ratio weight
                      <input
                        className="mt-1 block w-full rounded-lg border px-2 py-2 text-sm"
                        min="1"
                        onChange={(event) =>
                          setRuleRatio(event.currentTarget.value)
                        }
                        type="number"
                        value={ruleRatio}
                      />
                    </label>
                  ) : null}
                </div>
                <button
                  className="mt-2 py-1.5 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
                  onClick={addRule}
                  type="button"
                >
                  Add or update rule
                </button>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {rules.map((rule) => {
                    const category = categories.find(
                      ({ id }) => id === rule.categoryId,
                    );
                    const member = group.members.find(
                      ({ id }) => id === rule.memberId,
                    );
                    return (
                      <li
                        key={`${rule.categoryId}-${rule.memberId}-${rule.mode}`}
                      >
                        {category?.name ?? "Category"} ·{" "}
                        {member?.name ?? "Member"} ·{" "}
                        {rule.mode === "exclude"
                          ? "excluded"
                          : `weight ${rule.ratio}`}
                        <button
                          aria-label="Remove rule"
                          className="ml-2 underline"
                          onClick={() =>
                            setRules((current) =>
                              current.filter((candidate) => candidate !== rule),
                            )
                          }
                          type="button"
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button
                  className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground"
                  disabled={isSaving}
                  onClick={() => void saveRules()}
                  type="button"
                >
                  Save category rules
                </button>
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Add members and categories before defining rules.
              </p>
            )}
          </section>

          <section className="border-t pt-4">
            <h4 className="text-sm font-medium">Split one of your bills</h4>
            {bills.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Save a bill first; only its owner can create a group split.
              </p>
            ) : (
              <form className="mt-2 space-y-3" onSubmit={splitBill}>
                <label className="block text-xs font-medium">
                  Bill
                  <select
                    className="mt-1.5 block w-full rounded-xl border bg-card px-3 py-2.5 text-sm"
                    onChange={(event) =>
                      setSelectedBillId(event.currentTarget.value)
                    }
                    required
                    value={selectedBillId}
                  >
                    <option value="">Choose a bill</option>
                    {bills.map((bill) => (
                      <option key={bill.id} value={bill.id}>
                        {bill.merchant} —{" "}
                        {formatRupees(BigInt(bill.totalPaise))}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium">
                  Split mode
                  <select
                    className="mt-1.5 block w-full rounded-xl border bg-card px-3 py-2.5 text-sm"
                    onChange={(event) =>
                      changeMode(event.currentTarget.value as typeof mode)
                    }
                    value={mode}
                  >
                    <option value="equal">Equal</option>
                    <option value="by_item">By item</option>
                    <option value="by_shares">By shares</option>
                    <option value="by_percentage">By percentage</option>
                  </select>
                </label>
                {mode === "by_shares" || mode === "by_percentage" ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {group.members.map((member) => (
                      <label
                        className="text-xs font-medium"
                        key={member.userId}
                      >
                        {member.name}{" "}
                        {mode === "by_percentage" ? "(%)" : "(shares)"}
                        <input
                          className="mt-1 block w-full rounded-lg border px-2 py-2 text-sm"
                          min="0"
                          onChange={(event) => {
                            const { value } = event.currentTarget;
                            setWeights((current) => ({
                              ...current,
                              [member.userId]: value,
                            }));
                          }}
                          type="number"
                          value={weights[member.userId] ?? "0"}
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
                {mode === "by_item" && selectedBill ? (
                  <fieldset className="space-y-2">
                    <legend className="text-xs font-medium">
                      Assign each item to one or more members
                    </legend>
                    {selectedBill.items.map((item) => (
                      <fieldset className="border-t pt-2" key={item.id}>
                        <legend className="px-1 text-xs">{item.name}</legend>
                        <div className="flex flex-wrap gap-3">
                          {group.members.map((member) => (
                            <label
                              className="flex items-center gap-1 text-xs"
                              key={member.userId}
                            >
                              <input
                                checked={(assignments[item.id] ?? []).includes(
                                  member.userId,
                                )}
                                onChange={(event) =>
                                  updateAssignment(
                                    item.id,
                                    member.userId,
                                    event.currentTarget.checked,
                                  )
                                }
                                type="checkbox"
                              />
                              {member.name}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </fieldset>
                ) : null}
                <button
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                  disabled={isSaving || !selectedBillId}
                  type="submit"
                >
                  Calculate and save split
                </button>
                {selectedBill?.splitGroupId === group.id ? (
                  <button
                    className="ml-2 py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground text-red-700 dark:text-red-400"
                    disabled={isSaving}
                    onClick={() => void removeSplit()}
                    type="button"
                  >
                    Remove split
                  </button>
                ) : null}
              </form>
            )}
          </section>
        </div>
      </details>
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="text-sm text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      <GroupBalancePanel
        currentUserId={currentUserId}
        group={group}
        onError={setError}
        onNotice={setNotice}
      />
    </>
  );
}
