import { describe, expect, it } from "vitest";
import { matchInstruments } from "./instruments";

const now = new Date("2026-11-30T00:00:00.000Z");

function getMatch(id: string, goalDays: number, monthlySavingPaise: bigint) {
  const matches = matchInstruments({
    goalDate: new Date(now.getTime() + goalDays * 86_400_000),
    targetPaise: 20_000_000n,
    alreadySavedPaise: 0n,
    monthlySavingPaise,
    monthsUntilGoal: Math.max(1, Math.ceil(goalDays / 30)),
    now,
  });
  return matches.find((match) => match.id === id);
}

describe("instrument eligibility rules", () => {
  it("rejects a T-bill when ₹25,000 cannot be reached by its latest buy date", () => {
    const tBill = getMatch("rbi-tbill-182", 365, 300_000n);

    expect(tBill?.eligible).toBe(false);
    expect(tBill?.reason).toContain("Needs ₹25,000");
    expect(tBill?.reason).toContain("you'll have ₹21,000");
  });

  it("counts a T-bill's delayed purchase when reporting its maturity date", () => {
    const tBill = getMatch("rbi-tbill-182", 365, 500_000n);

    expect(tBill?.eligible).toBe(true);
    expect(tBill?.maturityDays).toBe(365);
  });

  it("rejects SBI RD for a six-month goal because its minimum tenure is one year", () => {
    const rd = getMatch("sbi-rd-one-year", 180, 300_000n);

    expect(rd?.eligible).toBe(false);
    expect(rd?.reason).toContain("at least 365 days");
  });

  it("lists corporate bonds as unsuitable for a six-month goal", () => {
    const bond = getMatch("corporate-bond-obpp", 181, 500_000n);

    expect(bond?.eligible).toBe(false);
    expect(bond?.reason).toContain("at least 365 days");
  });

  it("rejects a seven-year bond for a goal shorter than seven years", () => {
    const bond = getMatch("rbi-floating-rate-savings-bond", 2_500, 300_000n);

    expect(bond?.eligible).toBe(false);
    expect(bond?.reason).toContain("at least 2555 days");
  });
});
