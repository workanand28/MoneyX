"use client";

import { randomId } from "@/lib/random-id";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRupees } from "@/lib/money";
import {
  type GroupSummary,
  type GroupTransfer,
} from "@/components/group-manager";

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

export function GroupBalancePanel({
  group,
  currentUserId,
  onError,
  onNotice,
}: {
  group: GroupSummary;
  currentUserId: string;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState("");

  async function createSettlement(transfer: GroupTransfer) {
    onError("");
    onNotice("");
    setBusyId(`${transfer.fromUserId}-${transfer.toUserId}`);
    try {
      const response = await fetch(`/api/groups/${group.id}/settlements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: randomId(),
          toUserId: transfer.toUserId,
          amountPaise: transfer.amountPaise,
        }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, "Could not create the payment link."),
        );
      }
      onNotice("Payment link ready. Confirm only after the payment is sent.");
      router.refresh();
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Could not create the payment link.",
      );
    } finally {
      setBusyId("");
    }
  }

  async function confirmSettlement(settlementId: string) {
    onError("");
    onNotice("");
    setBusyId(settlementId);
    try {
      const response = await fetch(
        `/api/groups/${group.id}/settlements/${settlementId}/confirm`,
        { method: "POST" },
      );
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, "Could not confirm this payment."),
        );
      }
      onNotice("Your confirmation was recorded.");
      router.refresh();
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Could not confirm this payment.",
      );
    } finally {
      setBusyId("");
    }
  }

  async function cancelSettlement(settlementId: string) {
    onError("");
    onNotice("");
    setBusyId(settlementId);
    try {
      const response = await fetch(
        `/api/groups/${group.id}/settlements/${settlementId}`,
        { method: "DELETE" },
      );
      const body = await readJson(response);
      if (!response.ok) {
        throw new Error(
          getErrorMessage(body, "Could not cancel this payment."),
        );
      }
      onNotice("Payment cancelled.");
      router.refresh();
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Could not cancel this payment.",
      );
    } finally {
      setBusyId("");
    }
  }

  return (
    <details className="mt-4 border-t pt-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Balances and settle up
      </summary>
      <div className="mt-3 space-y-4">
        <ul className="grid gap-2 sm:grid-cols-2">
          {group.members.map((member) => {
            const amount = BigInt(group.balances[member.userId] ?? "0");
            return (
              <li
                className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm"
                key={member.userId}
              >
                <span>
                  {member.name}
                  {member.userId === currentUserId ? " (you)" : ""}
                </span>
                <span
                  className={
                    amount < 0n
                      ? "text-red-700 dark:text-red-400"
                      : "text-green-800 dark:text-green-400"
                  }
                >
                  {amount > 0n
                    ? `gets ${formatRupees(amount)}`
                    : amount < 0n
                      ? `owes ${formatRupees(-amount)}`
                      : "settled"}
                </span>
              </li>
            );
          })}
        </ul>

        {group.transfers.length ? (
          <section>
            <h4 className="text-sm font-medium">Suggested payments</h4>
            <ul className="row-list mt-2">
              {group.transfers.map((transfer) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  key={`${transfer.fromUserId}-${transfer.toUserId}`}
                >
                  <span>
                    {transfer.fromUserId === currentUserId
                      ? "You"
                      : group.members.find(
                          ({ userId }) => userId === transfer.fromUserId,
                        )?.name}{" "}
                    pays{" "}
                    {
                      group.members.find(
                        ({ userId }) => userId === transfer.toUserId,
                      )?.name
                    }{" "}
                    {formatRupees(BigInt(transfer.amountPaise))}
                  </span>
                  {transfer.fromUserId === currentUserId ? (
                    <button
                      className="rounded-lg bg-primary px-3 py-1.5 text-xs text-primary-foreground"
                      disabled={busyId !== ""}
                      onClick={() => void createSettlement(transfer)}
                      type="button"
                    >
                      Create UPI payment link
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">
            Everyone is settled up.
          </p>
        )}

        {group.pendingSettlements.length ? (
          <section className="border-t pt-3">
            <h4 className="text-sm font-medium">Awaiting both confirmations</h4>
            <ul className="row-list mt-2">
              {group.pendingSettlements.map((settlement) => {
                const isSender = settlement.fromUserId === currentUserId;
                const confirmed = isSender
                  ? settlement.senderConfirmed
                  : settlement.recipientConfirmed;
                return (
                  <li className="py-3 text-sm" key={settlement.id}>
                    <p>
                      {settlement.fromName} pays {settlement.toName}{" "}
                      {formatRupees(BigInt(settlement.amountPaise))}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Sender:{" "}
                      {settlement.senderConfirmed ? "confirmed" : "waiting"} ·
                      Recipient:{" "}
                      {settlement.recipientConfirmed ? "confirmed" : "waiting"}
                    </p>
                    {settlement.upiUrl && !settlement.senderConfirmed ? (
                      <a
                        className="mt-2 inline-block py-1.5 text-xs font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
                        href={settlement.upiUrl}
                      >
                        Open UPI payment
                      </a>
                    ) : null}
                    {isSender || settlement.toUserId === currentUserId ? (
                      <button
                        className="ml-2 mt-2 rounded-lg bg-primary px-3 py-1.5 text-xs text-primary-foreground"
                        disabled={confirmed || busyId !== ""}
                        onClick={() => void confirmSettlement(settlement.id)}
                        type="button"
                      >
                        {confirmed
                          ? "Your confirmation recorded"
                          : isSender
                            ? "Confirm I sent payment"
                            : "Confirm I received payment"}
                      </button>
                    ) : null}
                    {settlement.toUserId === currentUserId ||
                    (isSender && !settlement.recipientConfirmed) ? (
                      <button
                        className="ml-2 mt-2 py-1.5 text-xs font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground text-red-700 dark:text-red-400"
                        disabled={busyId !== ""}
                        onClick={() => void cancelSettlement(settlement.id)}
                        type="button"
                      >
                        {isSender ? "Cancel payment" : "Decline payment"}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </details>
  );
}
