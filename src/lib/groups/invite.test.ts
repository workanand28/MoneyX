import { beforeEach, describe, expect, it } from "vitest";
import { createGroupInviteToken, verifyGroupInviteToken } from "./invite";

const nowSeconds = 1_800_000_000;

describe("signed group invite tokens", () => {
  beforeEach(() => {
    process.env.INVITE_TOKEN_SECRET =
      "moneyx-group-invite-test-secret-longer-than-thirty-two-characters";
  });

  it("verifies the group and expiry from a signed seven-day token", () => {
    const token = createGroupInviteToken("group-1", 0, nowSeconds);
    const payload = verifyGroupInviteToken(token, nowSeconds + 1);

    expect(payload).toEqual({
      groupId: "group-1",
      expiresAt: nowSeconds + 7 * 24 * 60 * 60,
      version: 0,
    });
  });

  it("carries the group's invite version, so older links can be turned off", () => {
    const token = createGroupInviteToken("group-1", 3, nowSeconds);
    expect(verifyGroupInviteToken(token, nowSeconds)?.version).toBe(3);
  });

  it("rejects expired, modified, and malformed tokens", () => {
    const token = createGroupInviteToken("group-1", 0, nowSeconds);
    const [payload, signature] = token.split(".");
    const tampered = `${payload}.${signature?.replace(/^./, "x")}`;

    expect(
      verifyGroupInviteToken(token, nowSeconds + 7 * 24 * 60 * 60),
    ).toBeNull();
    expect(verifyGroupInviteToken(tampered, nowSeconds)).toBeNull();
    expect(verifyGroupInviteToken("not-a-token", nowSeconds)).toBeNull();
  });
});
