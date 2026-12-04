import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  memberFindUnique: vi.fn(),
  groupUpdate: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    groupMember: { findUnique: mocks.memberFindUnique },
    group: { update: mocks.groupUpdate },
  },
}));

import { verifyGroupInviteToken } from "@/lib/groups/invite";
import { DELETE, POST } from "./route";

describe("POST /api/groups/[groupId]/invite", () => {
  beforeEach(() => {
    process.env.INVITE_TOKEN_SECRET =
      "moneyx-group-invite-test-secret-longer-than-thirty-two-characters";
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.memberFindUnique.mockResolvedValue({
      groupId: "group-1",
      group: { inviteVersion: 2 },
    });
  });

  it("returns a shareable invite link for group members", async () => {
    const response = await POST(
      new Request("http://localhost/api/groups/group-1/invite", {
        method: "POST",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );
    const result = await response.json();
    const inviteUrl = new URL(result.data.inviteUrl);
    const token = inviteUrl.searchParams.get("token");

    expect(response.status).toBe(200);
    expect(inviteUrl.pathname).toBe("/groups/join");
    expect(result.data.expiresInSeconds).toBe(7 * 24 * 60 * 60);
    expect(verifyGroupInviteToken(token ?? "")).toMatchObject({
      groupId: "group-1",
      version: 2,
    });
  });

  it("lets a member turn off every earlier link", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/groups/group-1/invite", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );
    expect(response.status).toBe(200);
    expect(mocks.groupUpdate).toHaveBeenCalledWith({
      where: { id: "group-1" },
      data: { inviteVersion: { increment: 1 } },
    });

    mocks.memberFindUnique.mockResolvedValueOnce(null);
    const outsider = await DELETE(
      new Request("http://localhost/api/groups/group-1/invite", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );
    expect(outsider.status).toBe(403);
  });

  it("forbids non-members from creating invites", async () => {
    mocks.memberFindUnique.mockResolvedValueOnce(null);
    const response = await POST(
      new Request("http://localhost/api/groups/group-1/invite", {
        method: "POST",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );

    expect(response.status).toBe(403);
  });
});
