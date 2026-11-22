import { describe, expect, it } from "vitest";
import { getOnboardingPath, getSafeReturnPath } from "./auth-paths";

const origin = "https://moneyx.example";

describe("return paths", () => {
  it.each([
    ["/groups/join?token=a", "/groups/join?token=a"],
    ["https://moneyx.example/home#top", "/home#top"],
  ])("keeps %s", (value, expected) => {
    expect(getSafeReturnPath(value, origin)).toBe(expected);
  });

  it.each([
    "https://evil.example/home",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "",
    null,
    undefined,
    ["/home"],
  ])("refuses %j", (value) => {
    expect(getSafeReturnPath(value, origin)).toBeNull();
  });

  it("carries the return path through onboarding", () => {
    expect(getOnboardingPath(null)).toBe("/onboarding");
    expect(getOnboardingPath("/groups/join?token=a")).toBe(
      "/onboarding?next=%2Fgroups%2Fjoin%3Ftoken%3Da",
    );
  });
});
