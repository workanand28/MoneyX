import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  currentUser: mocks.currentUser,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
      update: mocks.update,
    },
  },
}));

import { auth } from "./auth";

const row = {
  id: "moneyx-1",
  clerkUserId: "user_1",
  name: "Asha",
  email: "asha@example.com",
  emailVerified: true,
  updatedAt: new Date(),
};

function clerkUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "user_1",
    fullName: "Asha",
    username: null,
    primaryEmailAddress: {
      emailAddress: "asha@example.com",
      verification: { status: "verified" },
    },
    ...overrides,
  };
}

describe("Clerk application session", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user_1" });
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockImplementation(async ({ create }) => ({
      id: "moneyx-1",
      ...create,
    }));
  });

  it("returns no session when signed out", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    expect(await auth.api.getSession()).toBeNull();
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("answers a known user from the database alone", async () => {
    mocks.findUnique.mockResolvedValue(row);
    expect(await auth.api.getSession()).toEqual({
      user: {
        id: "moneyx-1",
        name: "Asha",
        email: "asha@example.com",
        emailVerified: true,
      },
    });
    expect(mocks.currentUser).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  describe("a day later", () => {
    const stale = { ...row, updatedAt: new Date(Date.now() - 25 * 3_600_000) };
    const changed = (status: string) =>
      clerkUser({
        primaryEmailAddress: {
          emailAddress: "new@example.com",
          verification: { status },
        },
      });

    beforeEach(() => {
      mocks.findUnique.mockResolvedValue(stale);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    it("copies an email changed and verified in Clerk", async () => {
      mocks.currentUser.mockResolvedValue(changed("verified"));
      mocks.update.mockImplementation(async ({ data }) => ({
        ...stale,
        ...data,
      }));
      expect((await auth.api.getSession())?.user.email).toBe("new@example.com");
    });

    it("ignores an unverified email", async () => {
      mocks.currentUser.mockResolvedValue(changed("unverified"));
      expect((await auth.api.getSession())?.user.email).toBe(
        "asha@example.com",
      );
      // Only marked as checked, so the next request does not ask Clerk again.
      expect(mocks.update).toHaveBeenCalledOnce();
      expect(mocks.update.mock.calls[0]![0].data).toEqual({
        updatedAt: expect.any(Date),
      });
    });

    it("keeps the session when Clerk or the update fails", async () => {
      mocks.currentUser.mockRejectedValueOnce(new Error("unreachable"));
      expect((await auth.api.getSession())?.user.id).toBe("moneyx-1");
      mocks.currentUser.mockResolvedValue(changed("verified"));
      mocks.update
        .mockResolvedValueOnce(stale)
        .mockRejectedValueOnce(new Error("taken"));
      expect((await auth.api.getSession())?.user.email).toBe(
        "asha@example.com",
      );
    });
  });

  it("creates a user on the first visit", async () => {
    mocks.currentUser.mockResolvedValue(clerkUser());
    expect((await auth.api.getSession())?.user.id).toBe("moneyx-1");
    expect(mocks.upsert.mock.calls[0]![0].create).toEqual({
      clerkUserId: "user_1",
      name: "Asha",
      email: "asha@example.com",
      emailVerified: true,
    });
  });

  it.each([
    [{ fullName: null, username: "asha_k" }, "asha_k"],
    [{ fullName: " ", username: null }, "asha"],
  ])("falls back to a username or email name: %j", async (names, expected) => {
    mocks.currentUser.mockResolvedValue(clerkUser(names));
    expect((await auth.api.getSession())?.user.name).toBe(expected);
  });

  it("links a verified email to the existing user and keeps its ID", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, clerkUserId: null });
    mocks.currentUser.mockResolvedValue(clerkUser());
    mocks.upsert.mockResolvedValue(row);
    expect((await auth.api.getSession())?.user.id).toBe("moneyx-1");
    expect(mocks.upsert.mock.calls[0]![0].update).toEqual({
      clerkUserId: "user_1",
      emailVerified: true,
    });
  });

  it("does not link an unverified email to an existing account", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, clerkUserId: null });
    mocks.currentUser.mockResolvedValue(
      clerkUser({
        primaryEmailAddress: {
          emailAddress: "asha@example.com",
          verification: { status: "unverified" },
        },
      }),
    );
    await expect(auth.api.getSession()).rejects.toThrow("Verify your email");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("does not take over an email linked to another Clerk user", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, clerkUserId: "user_2" });
    mocks.currentUser.mockResolvedValue(clerkUser());
    await expect(auth.api.getSession()).rejects.toThrow("already linked");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("rejects an account without an email, and treats a deleted one as signed out", async () => {
    mocks.currentUser.mockResolvedValueOnce(
      clerkUser({ primaryEmailAddress: null }),
    );
    await expect(auth.api.getSession()).rejects.toThrow("missing an email");
    mocks.currentUser.mockResolvedValueOnce(null);
    expect(await auth.api.getSession()).toBeNull();
  });

  it("uses the row a parallel first request created", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(row);
    mocks.currentUser.mockResolvedValue(clerkUser());
    mocks.upsert.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "test",
      }),
    );
    expect((await auth.api.getSession())?.user.id).toBe("moneyx-1");
  });
});
