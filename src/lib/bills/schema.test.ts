import { describe, expect, it } from "vitest";
import { billSaveSchema } from "./schema";

const validBill = {
  clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
  merchant: "Fresh Mart",
  billDate: "2026-11-29",
  source: "photo" as const,
  totalPaise: "12900",
  ocrConfidence: 85,
  items: [
    {
      name: "Apples",
      qty: 2,
      unitPricePaise: "5000",
      amountPaise: "10000",
      categoryId: "category-groceries",
    },
    {
      name: "Milk",
      qty: 1,
      unitPricePaise: "2500",
      amountPaise: "2500",
      categoryId: null,
    },
  ],
  charges: [
    { kind: "cgst", amountPaise: "500" },
    { kind: "discount", amountPaise: "-100" },
  ],
};

describe("bill save schema", () => {
  it("accepts paise strings with a total difference of at most ₹1", () => {
    expect(billSaveSchema.safeParse(validBill).success).toBe(true);
    expect(
      billSaveSchema.safeParse({ ...validBill, totalPaise: "13000" }).success,
    ).toBe(true);
    expect(
      billSaveSchema.safeParse({ ...validBill, totalPaise: "13001" }).success,
    ).toBe(false);
  });

  it("rejects invalid calendar dates, negative totals, and unexpected photo data", () => {
    expect(
      billSaveSchema.safeParse({ ...validBill, billDate: "2026-02-30" })
        .success,
    ).toBe(false);
    expect(
      billSaveSchema.safeParse({ ...validBill, totalPaise: "-1" }).success,
    ).toBe(false);
    expect(
      billSaveSchema.safeParse({ ...validBill, photo: "not uploaded" }).success,
    ).toBe(false);
    expect(
      billSaveSchema.safeParse({ ...validBill, totalPaise: "₹129.00" }).success,
    ).toBe(false);
  });
});
