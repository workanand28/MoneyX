import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  groupFindUnique: vi.fn(),
  memberUpsert: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    group: { findUnique: mocks.groupFindUnique },
    groupMember: { upsert: mocks.memberUpsert },
  },
}));

import { POST } from "./route";
import { createGroupInviteToken } from "@/lib/groups/invite";

function post(token: string) {
  return POST(
    new Request("http://localhost/api/groups/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }),
  );
}

describe("POST /api/groups/join", () => {
  beforeEach(() => {
    process.env.INVITE_TOKEN_SECRET =
      "moneyx-group-invite-test-secret-longer-than-thirty-two-characters";
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-2" } });
    mocks.groupFindUnique.mockResolvedValue({
      id: "group-1",
      name: "Flatmates",
      type: "flat",
      inviteVersion: 0,
    });
    mocks.memberUpsert.mockResolvedValue({});
  });

  it("joins a group using a valid signed invite", async () => {
    const response = await post(createGroupInviteToken("group-1"));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data).toEqual({
      id: "group-1",
      name: "Flatmates",
      type: "flat",
    });
    expect(mocks.memberUpsert).toHaveBeenCalledWith({
      where: {
        groupId_userId: { groupId: "group-1", userId: "user-2" },
      },
      update: {},
      create: { groupId: "group-1", userId: "user-2" },
    });
  });

  it("rejects invalid invites and reports deleted groups", async () => {
    const invalid = await post("invalid.token");
    expect(invalid.status).toBe(422);
    expect(mocks.groupFindUnique).not.toHaveBeenCalled();

    mocks.groupFindUnique.mockResolvedValueOnce(null);
    const deletedGroup = await post(createGroupInviteToken("deleted-group"));
    expect(deletedGroup.status).toBe(404);
    expect(mocks.memberUpsert).not.toHaveBeenCalled();
  });

  it("refuses a link made before the group's links were turned off", async () => {
    mocks.groupFindUnique.mockResolvedValue({
      id: "group-1",
      name: "Flatmates",
      type: "flat",
      inviteVersion: 1,
    });
    const response = await post(createGroupInviteToken("group-1", 0));
    expect(response.status).toBe(410);
    expect(mocks.memberUpsert).not.toHaveBeenCalled();

    const current = await post(createGroupInviteToken("group-1", 1));
    expect(current.status).toBe(200);
  });
});
