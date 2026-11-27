import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  goalFindMany: vi.fn(),
  goalFindUnique: vi.fn(),
  goalCreate: vi.fn(),
  profileFindUnique: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    goal: {
      findMany: mocks.goalFindMany,
      findUnique: mocks.goalFindUnique,
      create: mocks.goalCreate,
    },
    profile: { findUnique: mocks.profileFindUnique },
  },
}));

import { GET, POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const validGoal = {
  clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
  name: "PS5",
  targetPaise: "6999000",
  alreadySavedPaise: "0",
  priority: 1,
  targetMonths: 6,
};

const storedGoal = {
  id: "goal-1",
  clientId: validGoal.clientId,
  userId: "user-1",
  name: "PS5",
  targetPaise: 6_999_000n,
  targetDate: new Date("2027-05-30T00:00:00.000Z"),
  targetMonths: 6,
  priority: 1,
  alreadySavedPaise: 0n,
  selectedOptionId: null,
  plannedMonthlyPaise: null,
  plannedPocketPaise: null,
  plannedExtraPaise: null,
  plannedMonths: null,
  plannedStartedAt: null,
  createdAt: new Date("2026-11-30T00:00:00.000Z"),
  updatedAt: new Date("2026-11-30T00:00:00.000Z"),
};

describe("/api/goals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.goalFindMany.mockResolvedValue([]);
    mocks.goalFindUnique.mockResolvedValue(null);
    mocks.goalCreate.mockResolvedValue(storedGoal);
    mocks.profileFindUnique.mockResolvedValue({
      monthlyIncomePaise: 500_000n,
      cycleDay: 1,
    });
  });

  it("creates an owned goal with the requested duration", async () => {
    const response = await post(validGoal);
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result.data).toMatchObject({
      id: "goal-1",
      targetPaise: "6999000",
      targetMonths: 6,
      alreadySavedPaise: "0",
    });
    expect(mocks.goalCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          targetPaise: 6_999_000n,
          targetMonths: 6,
        }),
      }),
    );
  });

  it("rejects ambiguous schedules and only lists the signed-in user's goals", async () => {
    const invalid = await post({
      ...validGoal,
      targetDate: "2027-05-30",
    });
    expect(invalid.status).toBe(422);
    expect(mocks.goalCreate).not.toHaveBeenCalled();

    await GET();
    expect(mocks.goalFindMany.mock.calls[0]?.[0].where).toEqual({
      userId: "user-1",
    });
  });
});
