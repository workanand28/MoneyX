import { afterEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ sendNotification }));

import {
  buildReminders,
  deliverReminders,
  isPushConfigured,
  isPushServiceEndpoint,
  sendPush,
  vapidPublicKey,
} from "./push";

const goal = {
  id: "ps5",
  name: "PS5",
  targetPaise: 6_999_000n,
  savedPaise: 0n,
  plannedMonthlyPaise: 700_000n,
  contributedThisCyclePaise: 200_000n,
};

const cycleEnd = new Date("2026-12-01T00:00:00.000Z");
// 09:00 IST on 29 Nov: the cycle's last day, 30 Nov, is tomorrow.
const dayBeforeLast = new Date("2026-11-29T03:30:00.000Z");

const base = {
  now: dayBeforeLast,
  cycleEnd,
  spendPaise: 123_456n,
  goals: [],
  owedToYou: [],
};

const subscriptions = ["phone", "laptop"].map((id) => ({
  id,
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  p256dh: "key",
  auth: "auth",
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  sendNotification.mockReset();
});

describe("buildReminders", () => {
  it("builds the cycle-end, contribution and debt payloads", () => {
    expect(
      buildReminders({
        ...base,
        goals: [goal],
        owedToYou: [{ userId: "rohan", name: "Rohan", amountPaise: 45_000n }],
      }),
    ).toEqual([
      {
        title: "Your cycle ends tomorrow",
        body: "You've spent ₹1,234.56 so far. Check your summary.",
        url: "/summary",
        tag: "cycle-end",
      },
      {
        title: "PS5 contribution due",
        body: "₹5,000 left to save before your cycle ends tomorrow.",
        url: "/goals",
        tag: "goal-ps5",
      },
      {
        title: "Rohan owes you ₹450",
        body: "Open Groups to settle up.",
        url: "/groups",
        tag: "debt-rohan",
      },
    ]);
  });

  it("keeps paise in amounts", () => {
    const [reminder] = buildReminders({
      ...base,
      now: new Date("2026-11-10T03:30:00.000Z"),
      owedToYou: [{ userId: "r", name: "Rohan", amountPaise: 45_050n }],
    });
    expect(reminder?.title).toBe("Rohan owes you ₹450.50");
  });

  it("counts tomorrow in India, and stays quiet on other days", () => {
    // 23:59 IST on 28 Nov is too early; 00:01 IST on 29 Nov is not.
    const at = (now: string) =>
      buildReminders({ ...base, now: new Date(now), goals: [goal] }).length;
    expect(at("2026-11-28T18:29:00.000Z")).toBe(0);
    expect(at("2026-11-28T18:31:00.000Z")).toBe(2);
    expect(at("2026-11-29T18:31:00.000Z")).toBe(0);
  });

  it("skips funded, unplanned and fully contributed goals", () => {
    const titles = buildReminders({
      ...base,
      goals: [
        { ...goal, name: "Funded", savedPaise: 6_999_000n },
        { ...goal, name: "No plan", plannedMonthlyPaise: null },
        { ...goal, name: "Paid", contributedThisCyclePaise: 700_000n },
        { ...goal, name: "Nearly", savedPaise: 6_998_900n },
      ],
    });
    expect(titles.map(({ title }) => title)).toEqual([
      "Your cycle ends tomorrow",
      "Nearly contribution due",
    ]);
    expect(titles[1]?.body).toContain("₹1 left");
  });

  it("warns the day before a repeat charge, not earlier", () => {
    const charge = {
      key: "netflix",
      merchant: "Netflix",
      latestPaise: 64_900n,
    };
    const renewals = buildReminders({
      ...base,
      upcomingCharges: [
        { ...charge, dueInDays: 1 },
        { ...charge, key: "gym", merchant: "Gym", dueInDays: 3 },
      ],
    }).filter(({ tag }) => tag.startsWith("renewal-"));
    expect(renewals).toEqual([
      {
        title: "Netflix is due tomorrow",
        body: "About ₹649, going by your past bills. Cancel it now if you no longer use it.",
        url: "/insights",
        tag: "renewal-netflix",
      },
    ]);
  });
});

describe("deliverReminders", () => {
  const reminders = buildReminders({ ...base, goals: [goal] });

  it.each([404, 410])(
    "removes a subscription that answers %i and still reaches the others",
    async (statusCode) => {
      const removeSubscription = vi.fn(async () => undefined);
      const send = vi.fn(async ({ id }: { id: string }) => {
        if (id === "phone") throw Object.assign(new Error(), { statusCode });
      });
      expect(
        await deliverReminders({
          subscriptions,
          reminders,
          send,
          removeSubscription,
        }),
      ).toEqual({ delivered: 2, removed: 1, failed: 0 });
      expect(removeSubscription.mock.calls).toEqual([["phone"]]);
      // The expired device is tried once, not once per reminder.
      expect(send).toHaveBeenCalledTimes(3);
    },
  );

  it("keeps a subscription after a temporary failure and reaches the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const removeSubscription = vi.fn();
    const result = await deliverReminders({
      subscriptions,
      reminders,
      send: async ({ id }) => {
        if (id === "phone")
          throw Object.assign(new Error(), { statusCode: 500 });
      },
      removeSubscription,
    });
    expect(result).toEqual({ delivered: 2, removed: 0, failed: 1 });
    expect(removeSubscription).not.toHaveBeenCalled();
  });
});

describe("sending", () => {
  it("needs all three VAPID settings", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    expect(vapidPublicKey()).toBeNull();
    expect(isPushConfigured()).toBe(false);
    await expect(
      sendPush(subscriptions[0]!, buildReminders(base)[0]!),
    ).rejects.toThrow("VAPID");
  });

  it("signs and sends the payload as JSON", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private");
    vi.stubEnv("VAPID_SUBJECT", "mailto:a@example.com");
    expect(isPushConfigured()).toBe(true);
    const payload = buildReminders(base)[0]!;
    await sendPush(subscriptions[0]!, payload);
    expect(sendNotification).toHaveBeenCalledWith(
      {
        endpoint: "https://fcm.googleapis.com/fcm/send/phone",
        keys: { p256dh: "key", auth: "auth" },
      },
      JSON.stringify(payload),
      expect.objectContaining({
        vapidDetails: {
          subject: "mailto:a@example.com",
          publicKey: "public",
          privateKey: "private",
        },
      }),
    );
  });

  it("uses an export the installed web-push really has", async () => {
    const actual = await vi.importActual<Record<string, unknown>>("web-push");
    expect(actual.sendNotification).toBeTypeOf("function");
  });

  it("accepts only real push services as endpoints", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-sg2p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushServiceEndpoint(endpoint)).toBe(true);
    }
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://localhost/abc",
      "https://169.254.169.254/latest",
      "https://evilfcm.googleapis.com.example.com/",
      "https://fcm.googleapis.com:8443/abc",
      "nonsense",
    ]) {
      expect(isPushServiceEndpoint(endpoint)).toBe(false);
    }
  });
});
