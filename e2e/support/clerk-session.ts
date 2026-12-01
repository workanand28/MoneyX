import { createSign, generateKeyPairSync } from "node:crypto";

// A key pair made for this run only. The config runs first and Playwright's
// workers inherit its environment, so they sign with the same key.
if (!process.env.E2E_CLERK_PRIVATE_KEY) {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.E2E_CLERK_PRIVATE_KEY = pair.privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  process.env.E2E_CLERK_PUBLIC_KEY = pair.publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
}

export const clerkPublicKey = process.env.E2E_CLERK_PUBLIC_KEY ?? "";

// A production-style key, because development ones redirect every first visit
// to Clerk. The reserved .invalid domain never resolves, so the browser runs
// without Clerk's script and no test can reach a real Clerk application.
export const clerkPublishableKey = `pk_live_${Buffer.from("clerk.e2e.invalid$").toString("base64")}`;

// Marks a JWT as a Clerk session token rather than a template or machine one.
const SESSION_TOKEN_CATEGORY = "cl_B7d4PD111AAA";

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

export function createClerkUserId(user: { name: string; email: string }) {
  return `user_${encode(user)}`;
}

/** The cookies a browser signed in to Clerk would hold. */
export function createSessionCookies(clerkUserId: string, url: string) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT", cat: SESSION_TOKEN_CATEGORY })}.${encode(
    {
      iss: "https://clerk.e2e.invalid",
      azp: url,
      sub: clerkUserId,
      sid: "sess_e2e",
      iat: now,
      nbf: now - 10,
      exp: now + 3600,
    },
  )}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(process.env.E2E_CLERK_PRIVATE_KEY ?? "", "base64url");
  return [
    { name: "__session", value: `${unsigned}.${signature}`, url },
    { name: "__client_uat", value: String(now - 10), url },
  ];
}
