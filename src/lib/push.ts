import { sendNotification } from "web-push";
import { addCalendarDays, getKolkataDate } from "./cycle";
import { formatRupees } from "./money";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  /** A newer notification with the same tag replaces the older one. */
  tag: string;
};

export type StoredSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushSender = (
  subscription: StoredSubscription,
  payload: PushPayload,
) => Promise<unknown>;

// The endpoint is a URL the server will call, so only real push services count.
const pushServiceHosts = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    pushServiceHosts.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
    )
  );
}

export function vapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

export function isPushConfigured() {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.VAPID_SUBJECT,
  );
}

const TWELVE_HOURS_IN_SECONDS = 12 * 60 * 60;

export const sendPush: PushSender = async (subscription, payload) => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    throw new Error(
      "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT are required.",
    );
  }
  return sendNotification(
    {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    },
    JSON.stringify(payload),
    {
      // A daily reminder that arrives a day late is noise.
      TTL: TWELVE_HOURS_IN_SECONDS,
      timeout: 10_000,
      vapidDetails: {
        subject: VAPID_SUBJECT,
        publicKey: VAPID_PUBLIC_KEY,
        privateKey: VAPID_PRIVATE_KEY,
      },
    },
  );
};

/** The day's reminders for one user, or none. */
export function buildReminders(input: {
  now: Date;
  /** Exclusive end of the user's current cycle. */
  cycleEnd: Date;
  spendPaise: bigint;
  goals: readonly {
    id: string;
    name: string;
    targetPaise: bigint;
    savedPaise: bigint;
    plannedMonthlyPaise: bigint | null;
    contributedThisCyclePaise: bigint;
  }[];
  owedToYou: readonly { userId: string; name: string; amountPaise: bigint }[];
  /** Repeat charges and the days until each is next due. */
  upcomingCharges?: readonly {
    key: string;
    merchant: string;
    latestPaise: bigint;
    dueInDays: number;
  }[];
}): PushPayload[] {
  const reminders: PushPayload[] = [];
  const tomorrow = addCalendarDays(getKolkataDate(input.now), 1);
  const lastDay = addCalendarDays(
    input.cycleEnd.toISOString().slice(0, 10),
    -1,
  );

  if (lastDay === tomorrow) {
    reminders.push({
      title: "Your cycle ends tomorrow",
      body: `You've spent ${formatRupees(input.spendPaise)} so far. Check your summary.`,
      url: "/summary",
      tag: "cycle-end",
    });
    for (const goal of input.goals) {
      const planned = goal.plannedMonthlyPaise ?? 0n;
      const unplanned = planned - goal.contributedThisCyclePaise;
      const remaining = goal.targetPaise - goal.savedPaise;
      const due = unplanned < remaining ? unplanned : remaining;
      if (due <= 0n) continue;
      reminders.push({
        title: `${goal.name} contribution due`,
        body: `${formatRupees(due)} left to save before your cycle ends tomorrow.`,
        url: "/goals",
        tag: `goal-${goal.id}`,
      });
    }
  }
  for (const charge of input.upcomingCharges ?? []) {
    if (charge.dueInDays !== 1) continue;
    reminders.push({
      title: `${charge.merchant} is due tomorrow`,
      body: `About ${formatRupees(charge.latestPaise)}, going by your past bills. Cancel it now if you no longer use it.`,
      url: "/insights",
      tag: `renewal-${charge.key}`,
    });
  }
  for (const debt of input.owedToYou) {
    reminders.push({
      title: `${debt.name} owes you ${formatRupees(debt.amountPaise)}`,
      body: "Open Groups to settle up.",
      url: "/groups",
      tag: `debt-${debt.userId}`,
    });
  }
  return reminders;
}

function isExpired(cause: unknown) {
  const statusCode =
    typeof cause === "object" && cause !== null && "statusCode" in cause
      ? cause.statusCode
      : null;
  return statusCode === 404 || statusCode === 410;
}

/** Sends every reminder to every device; one bad device never stops the rest. */
export async function deliverReminders(input: {
  subscriptions: readonly StoredSubscription[];
  reminders: readonly PushPayload[];
  send: PushSender;
  removeSubscription: (id: string) => Promise<unknown>;
}) {
  const result = { delivered: 0, removed: 0, failed: 0 };
  for (const subscription of input.subscriptions) {
    for (const reminder of input.reminders) {
      try {
        await input.send(subscription, reminder);
        result.delivered += 1;
      } catch (cause) {
        if (isExpired(cause)) {
          await input.removeSubscription(subscription.id);
          result.removed += 1;
        } else {
          console.error(
            "Push delivery failed:",
            cause instanceof Error ? cause.message : cause,
          );
          result.failed += 1;
        }
        break;
      }
    }
  }
  return result;
}
