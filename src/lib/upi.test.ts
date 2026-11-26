import { describe, expect, it } from "vitest";
import { createUpiPaymentLink } from "./upi";

describe("UPI payment links", () => {
  it("encodes names containing spaces and formats paise to two decimals", () => {
    const link = createUpiPaymentLink({
      vpa: "rohan@upi",
      name: "Rohan Mehta",
      amountPaise: 45000n,
    });
    const params = new URL(link).searchParams;

    expect(link).toContain("pn=Rohan%20Mehta");
    expect(params.get("pn")).toBe("Rohan Mehta");
    expect(params.get("am")).toBe("450.00");
    expect(params.get("cu")).toBe("INR");
  });
});
