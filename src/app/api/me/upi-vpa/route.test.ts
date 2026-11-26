import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  profileUpsert: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { profile: { upsert: mocks.profileUpsert } },
}));

import { PATCH } from "./route";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/me/upi-vpa", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("PATCH /api/me/upi-vpa", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "alice" } });
    mocks.profileUpsert.mockResolvedValue({ upiVpa: "alice@upi" });
  });

  it("saves the signed-in user's valid UPI ID", async () => {
    const response = await patch({ upiVpa: "alice@upi" });

    expect(response.status).toBe(200);
    expect(mocks.profileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "alice" },
        update: { upiVpa: "alice@upi" },
      }),
    );
  });

  it("rejects malformed UPI IDs without writing to the profile", async () => {
    const response = await patch({ upiVpa: "not-an-upi-id" });

    expect(response.status).toBe(422);
    expect(mocks.profileUpsert).not.toHaveBeenCalled();
  });
});
