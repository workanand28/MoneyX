import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

type InvitePayload = {
  groupId: string;
  expiresAt: number;
};

function getSecret(): string {
  const secret = process.env.INVITE_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "INVITE_TOKEN_SECRET must be set to at least 32 characters",
    );
  }
  return secret;
}

function sign(encodedPayload: string): Buffer {
  return createHmac("sha256", getSecret()).update(encodedPayload).digest();
}

export function createGroupInviteToken(
  groupId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const payload: InvitePayload = {
    groupId,
    expiresAt: nowSeconds + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString(
    "base64url",
  );
  const signature = sign(encodedPayload).toString("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyGroupInviteToken(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): { groupId: string; expiresAt: number } | null {
  const [encodedPayload, encodedSignature, ...extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra.length > 0) return null;

  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(encodedSignature, "base64url");
  } catch {
    return null;
  }
  const expectedSignature = sign(encodedPayload);
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as Partial<InvitePayload>;
    if (
      typeof payload.groupId !== "string" ||
      !payload.groupId ||
      typeof payload.expiresAt !== "number" ||
      !Number.isSafeInteger(payload.expiresAt) ||
      payload.expiresAt <= nowSeconds
    ) {
      return null;
    }
    return { groupId: payload.groupId, expiresAt: payload.expiresAt };
  } catch {
    return null;
  }
}
