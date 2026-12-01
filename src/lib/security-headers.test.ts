import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  getClerkOrigin,
} from "./security-headers";

const key = (host: string, kind = "live") =>
  `pk_${kind}_${Buffer.from(`${host}$`).toString("base64")}`;

describe("security headers", () => {
  it("reads Clerk's origin from the publishable key", () => {
    expect(getClerkOrigin(key("clerk.moneyx.example"))).toBe(
      "https://clerk.moneyx.example",
    );
    expect(getClerkOrigin(key("a.clerk.accounts.dev", "test"))).toBe(
      "https://a.clerk.accounts.dev",
    );
    for (const bad of [
      undefined,
      "",
      "pk_live_",
      "sk_live_abc",
      "pk_test_%%",
    ]) {
      expect(getClerkOrigin(bad)).toBeNull();
    }
    // A key must not be able to add directives of its own.
    expect(getClerkOrigin(key("x.example; script-src *"))).toBeNull();
  });

  it("allows eval only in development", () => {
    const options = { publishableKey: key("clerk.moneyx.example") };
    const production = buildContentSecurityPolicy({
      ...options,
      development: false,
    });
    expect(production).not.toContain("'unsafe-eval'");
    expect(production).toContain("frame-ancestors 'none'");
    expect(production).toContain("object-src 'none'");
    expect(production).toMatch(
      /script-src [^;]*https:\/\/clerk\.moneyx\.example/,
    );
    expect(production).not.toMatch(/script-src [^;]* (\*|https:)( |;)/);
    expect(
      buildContentSecurityPolicy({ ...options, development: true }),
    ).toContain("'unsafe-eval'");
  });

  it("lets Clerk load its bot protection and icons through the worker", () => {
    const policy = buildContentSecurityPolicy({
      publishableKey: key("clerk.moneyx.example"),
      development: false,
    });
    const sources = (name: string) =>
      policy.split("; ").find((part) => part.startsWith(`${name} `)) ?? "";
    expect(sources("script-src")).toContain("https://*.protect.clerk.com");
    for (const origin of [
      "https://clerk.moneyx.example",
      "https://*.protect.clerk.com",
      "https://img.clerk.com",
    ]) {
      expect(sources("connect-src")).toContain(origin);
    }
  });

  it("includes every header the plan asks for", () => {
    const names = buildSecurityHeaders({
      publishableKey: undefined,
      development: false,
    }).map((header) => header.key);
    expect(names).toEqual(
      expect.arrayContaining([
        "Content-Security-Policy",
        "X-Content-Type-Options",
        "Referrer-Policy",
      ]),
    );
  });
});
