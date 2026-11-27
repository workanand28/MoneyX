import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  profileFindUnique: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { profile: { findUnique: mocks.profileFindUnique } },
}));

import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/planner/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/planner/simulate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.profileFindUnique.mockResolvedValue({
      monthlyIncomePaise: 500_000n,
    });
  });

  it("returns the documented PS5 plan in paise strings", async () => {
    const response = await post({
      name: "PS5",
      targetPaise: "6999000",
      months: 6,
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data).toEqual({
      goal: { name: "PS5", targetPaise: "6999000", months: 6 },
      monthlyIncomePaise: "500000",
      requiredMonthlyPaise: "1166500",
      feasibleFromIncome: false,
      shortfallMonthlyPaise: "666500",
      status: "active",
      annualInterestRateBps: 0,
      options: [
        {
          id: "hit-date",
          fromPocketPaise: "300000",
          extraEarnPaise: "866500",
          months: 6,
        },
        {
          id: "hybrid",
          fromPocketPaise: "300000",
          extraEarnPaise: "400000",
          months: 10,
        },
        {
          id: "save-80",
          fromPocketPaise: "400000",
          extraEarnPaise: "0",
          months: 18,
        },
        {
          id: "save-60",
          fromPocketPaise: "300000",
          extraEarnPaise: "0",
          months: 24,
        },
      ],
    });
  });

  it("requires authentication and rejects zero-month plans", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect(
      (
        await post({
          name: "PS5",
          targetPaise: "6999000",
          months: 6,
        })
      ).status,
    ).toBe(401);

    const invalid = await post({
      name: "PS5",
      targetPaise: "6999000",
      months: 0,
    });
    expect(invalid.status).toBe(422);
    expect(mocks.profileFindUnique).not.toHaveBeenCalled();
  });
});
