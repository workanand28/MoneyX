import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  groupFindUnique: vi.fn(),
  groupCreate: vi.fn(),
  groupMemberFindMany: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    group: {
      findUnique: mocks.groupFindUnique,
      create: mocks.groupCreate,
    },
    groupMember: { findMany: mocks.groupMemberFindMany },
  },
}));

import { GET, POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("/api/groups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.groupFindUnique.mockResolvedValue(null);
    mocks.groupCreate.mockResolvedValue({
      id: "group-1",
      name: "Flatmates",
      type: "flat",
    });
    mocks.groupMemberFindMany.mockResolvedValue([]);
  });

  it("creates a group and adds its creator as the first member", async () => {
    const response = await post({
      clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
      name: " Flatmates ",
      type: "flat",
    });
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result.data.id).toBe("group-1");
    expect(mocks.groupCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Flatmates",
          createdById: "user-1",
          members: { create: { userId: "user-1" } },
        }),
      }),
    );
  });

  it("rejects anonymous and invalid group creation", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    const unauthorized = await post({
      clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
      name: "Flatmates",
      type: "flat",
    });
    expect(unauthorized.status).toBe(401);

    const invalid = await post({
      clientId: "not-a-uuid",
      name: "",
      type: "work",
    });
    expect(invalid.status).toBe(422);
    expect(mocks.groupCreate).not.toHaveBeenCalled();
  });

  it("lists only the authenticated user's memberships", async () => {
    mocks.groupMemberFindMany.mockResolvedValue([
      {
        group: {
          id: "group-1",
          name: "Trip",
          type: "trip",
          createdById: "user-2",
          members: [{ userId: "user-1", user: { name: "Asha" } }],
        },
      },
    ]);

    const response = await GET();
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data[0].members).toEqual([{ id: "user-1", name: "Asha" }]);
    expect(mocks.groupMemberFindMany.mock.calls[0]?.[0].where).toEqual({
      userId: "user-1",
    });
  });

  it("returns a conflict for a duplicate client request", async () => {
    mocks.groupFindUnique.mockResolvedValue({ id: "group-existing" });

    const response = await post({
      clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
      name: "Flatmates",
      type: "flat",
    });
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.data.id).toBe("group-existing");
    expect(mocks.groupCreate).not.toHaveBeenCalled();
  });
});
