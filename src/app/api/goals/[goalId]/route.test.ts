import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  goalFindFirst: vi.fn(),
  goalUpdate: vi.fn(),
  profileFindUnique: vi.fn(),
  goalDeleteMany: vi.fn(),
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
      findFirst: mocks.goalFindFirst,
      update: mocks.goalUpdate,
      deleteMany: mocks.goalDeleteMany,
    },
    profile: { findUnique: mocks.profileFindUnique },
  },
}));

import { DELETE, PATCH } from "./route";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/goals/goal-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ goalId: "goal-1" }) },
  );
}

const goal = {
  id: "goal-1",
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
};

describe("/api/goals/[goalId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.goalFindFirst.mockResolvedValue(goal);
    mocks.goalUpdate.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...goal,
        ...data,
      }),
    );
    mocks.profileFindUnique.mockResolvedValue({
      monthlyIncomePaise: 500_000n,
    });
    mocks.goalDeleteMany.mockResolvedValue({ count: 1 });
  });

  it("persists the selected option and its timeline from server calculations", async () => {
    const response = await patch({ selectedOptionId: "hybrid" });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data).toMatchObject({
      selectedOptionId: "hybrid",
      plannedMonthlyPaise: "700000",
      plannedPocketPaise: "300000",
      plannedExtraPaise: "400000",
      plannedMonths: 10,
    });
    expect(mocks.goalUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "goal-1" },
        data: expect.objectContaining({
          selectedOptionId: "hybrid",
          plannedMonths: 10,
        }),
      }),
    );
  });

  it("saves the plan using the saving limit the user was shown", async () => {
    const response = await patch({
      selectedOptionId: "hybrid",
      maxSaveRatio: 0.4,
    });

    expect((await response.json()).data).toMatchObject({
      plannedPocketPaise: "200000",
      plannedMonthlyPaise: "600000",
      plannedMonths: 12,
    });
  });

  it("keeps the picked plan on a rename and clears it when the target changes", async () => {
    const unchanged = {
      targetPaise: "6999000",
      alreadySavedPaise: "0",
      targetDate: "2027-05-30",
    };
    await patch({ ...unchanged, name: "PS5 Pro" });
    expect(mocks.goalUpdate.mock.calls[0]?.[0].data).not.toHaveProperty(
      "selectedOptionId",
    );

    await patch({ ...unchanged, targetPaise: "7999000" });
    expect(mocks.goalUpdate.mock.calls[1]?.[0].data).toMatchObject({
      selectedOptionId: null,
      plannedMonths: null,
    });
  });

  it("does not reveal or delete another user's goal", async () => {
    mocks.goalFindFirst.mockResolvedValueOnce(null);
    const notOwned = await patch({ name: "Other" });
    expect(notOwned.status).toBe(404);
    expect(mocks.goalUpdate).not.toHaveBeenCalled();

    mocks.goalDeleteMany.mockResolvedValueOnce({ count: 0 });
    const deletion = await DELETE(
      new Request("http://localhost/api/goals/goal-1", { method: "DELETE" }),
      { params: Promise.resolve({ goalId: "goal-1" }) },
    );
    expect(deletion.status).toBe(404);
    expect(mocks.goalDeleteMany).toHaveBeenCalledWith({
      where: { id: "goal-1", userId: "user-1" },
    });
  });
});
