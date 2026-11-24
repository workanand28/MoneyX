import { describe, expect, it } from "vitest";
import {
  parseBillLines,
  type BillDraft,
  type BillDraftCharge,
  type BillDraftItem,
} from "./parse";

function item(
  name: string,
  amountPaise: bigint,
  qty = 1,
  unitPricePaise = amountPaise,
): BillDraftItem {
  return { name, qty, unitPricePaise, amountPaise };
}

function charge(
  kind: BillDraftCharge["kind"],
  amountPaise: bigint,
): BillDraftCharge {
  return { kind, amountPaise };
}

function fixture(
  name: string,
  lines: string[],
  merchant: string,
  billDate: string,
  items: BillDraftItem[],
  charges: BillDraftCharge[],
  totalPaise: bigint,
) {
  return {
    name,
    lines,
    expected: {
      merchant,
      billDate,
      items,
      charges,
      totalPaise,
      gstin: null,
      gstinValid: null,
    } satisfies BillDraft,
  };
}

const receiptFixtures = [
  fixture(
    "restaurant: cafe with GST",
    [
      "Cafe Mocha",
      "Date: 28/11/2026",
      "Cold Coffee 2 x 180.00 360.00",
      "CGST 9.00",
      "SGST 9.00",
      "Grand Total 378.00",
    ],
    "Cafe Mocha",
    "2026-11-28",
    [item("Cold Coffee", 36000n, 2, 18000n)],
    [charge("cgst", 900n), charge("sgst", 900n)],
    37800n,
  ),
  fixture(
    "restaurant: service charge",
    [
      "Spice House",
      "Date: 28-Nov-26",
      "Paneer Tikka 240.00",
      "Service Charge 24.00",
      "Net Amount 264.00",
    ],
    "Spice House",
    "2026-11-28",
    [item("Paneer Tikka", 24000n)],
    [charge("service_charge", 2400n)],
    26400n,
  ),
  fixture(
    "restaurant: round-off",
    [
      "Dosa Corner",
      "Date: 2026-11-29",
      "Masala Dosa 2 x 80.00 160.00",
      "Round-off -0.50",
      "Total 159.50",
    ],
    "Dosa Corner",
    "2026-11-29",
    [item("Masala Dosa", 16000n, 2, 8000n)],
    [charge("round_off", -50n)],
    15950n,
  ),
  fixture(
    "restaurant: discount",
    [
      "Little Italy",
      "Date: 30.11.2026",
      "Pasta 320",
      "Discount 20.00",
      "Grand Total 300.00",
    ],
    "Little Italy",
    "2026-11-30",
    [item("Pasta", 32000n)],
    [charge("discount", -2000n)],
    30000n,
  ),
  fixture(
    "restaurant: decimal GST",
    [
      "Green Table",
      "Date: 01/12/2026",
      "Salad 150.00",
      "CGST 7.50",
      "SGST 7.50",
      "Grand Total 165.00",
    ],
    "Green Table",
    "2026-12-01",
    [item("Salad", 15000n)],
    [charge("cgst", 750n), charge("sgst", 750n)],
    16500n,
  ),
  fixture(
    "kirana: two line items",
    [
      "Fresh Mart",
      "Date: 02/12/2026",
      "Apples 2 x 50.00 100.00",
      "Milk 38.00",
      "Total 138.00",
    ],
    "Fresh Mart",
    "2026-12-02",
    [item("Apples", 10000n, 2, 5000n), item("Milk", 3800n)],
    [],
    13800n,
  ),
  fixture(
    "kirana: quantity and named month",
    [
      "Daily Needs",
      "Date: 03-Dec-26",
      "Rice 5 x 60.00 300.00",
      "Grand Total 300.00",
    ],
    "Daily Needs",
    "2026-12-03",
    [item("Rice", 30000n, 5, 6000n)],
    [],
    30000n,
  ),
  fixture(
    "kirana: signed discount",
    [
      "Corner Store",
      "Date: 2026-12-04",
      "Bread 45.00",
      "Discount -5.00",
      "Total 40.00",
    ],
    "Corner Store",
    "2026-12-04",
    [item("Bread", 4500n)],
    [charge("discount", -500n)],
    4000n,
  ),
  fixture(
    "kirana: paise precision",
    [
      "Green Basket",
      "Date: 5/12/2026",
      "Tomatoes 32.50",
      "Potatoes 48.25",
      "Total 80.75",
    ],
    "Green Basket",
    "2026-12-05",
    [item("Tomatoes", 3250n), item("Potatoes", 4825n)],
    [],
    8075n,
  ),
  fixture(
    "kirana: multiple quantities",
    [
      "Value Mart",
      "Date: 06.12.2026",
      "Soap 2 x 25.00 50.00",
      "Shampoo 99.00",
      "Total 149.00",
    ],
    "Value Mart",
    "2026-12-06",
    [item("Soap", 5000n, 2, 2500n), item("Shampoo", 9900n)],
    [],
    14900n,
  ),
  fixture(
    "pharmacy: quantity",
    [
      "Health Plus",
      "Date: 07/12/2026",
      "Paracetamol 2 x 20.00 40.00",
      "Grand Total 40.00",
    ],
    "Health Plus",
    "2026-12-07",
    [item("Paracetamol", 4000n, 2, 2000n)],
    [],
    4000n,
  ),
  fixture(
    "pharmacy: GST charges",
    [
      "Wellness Pharmacy",
      "Date: 08-Dec-26",
      "Vitamin C 150.00",
      "CGST 7.50",
      "SGST 7.50",
      "Net Amount 165.00",
    ],
    "Wellness Pharmacy",
    "2026-12-08",
    [item("Vitamin C", 15000n)],
    [charge("cgst", 750n), charge("sgst", 750n)],
    16500n,
  ),
  fixture(
    "pharmacy: discount",
    [
      "MediCare",
      "Date: 2026-12-09",
      "Cough Syrup 120.00",
      "Discount 10.00",
      "Grand Total 110.00",
    ],
    "MediCare",
    "2026-12-09",
    [item("Cough Syrup", 12000n)],
    [charge("discount", -1000n)],
    11000n,
  ),
  fixture(
    "pharmacy: round-off",
    [
      "City Chemist",
      "Date: 10.12.2026",
      "Bandage 45.00",
      "Round Off 0.50",
      "Total 45.50",
    ],
    "City Chemist",
    "2026-12-10",
    [item("Bandage", 4500n)],
    [charge("round_off", 50n)],
    4550n,
  ),
  fixture(
    "pharmacy: simple item",
    ["Life Pharmacy", "Date: 11/12/2026", "Antacid 90.00", "Total 90.00"],
    "Life Pharmacy",
    "2026-12-11",
    [item("Antacid", 9000n)],
    [],
    9000n,
  ),
  fixture(
    "fuel: petrol litres",
    [
      "Fuel Point",
      "Date: 12/12/2026",
      "Petrol 10 x 100.00 1000.00",
      "Grand Total 1000.00",
    ],
    "Fuel Point",
    "2026-12-12",
    [item("Petrol", 100000n, 10, 10000n)],
    [],
    100000n,
  ),
  fixture(
    "fuel: diesel litres",
    [
      "Highway Fuel",
      "Date: 13-Dec-26",
      "Diesel 15 x 90.00 1350.00",
      "Total 1350.00",
    ],
    "Highway Fuel",
    "2026-12-13",
    [item("Diesel", 135000n, 15, 9000n)],
    [],
    135000n,
  ),
  fixture(
    "fuel: negative round-off",
    [
      "Metro Petrol",
      "Date: 2026-12-14",
      "Petrol 8 x 101.00 808.00",
      "Round-off -0.25",
      "Total 807.75",
    ],
    "Metro Petrol",
    "2026-12-14",
    [item("Petrol", 80800n, 8, 10100n)],
    [charge("round_off", -25n)],
    80775n,
  ),
  fixture(
    "fuel: service charge",
    [
      "Station 24",
      "Date: 15.12.2026",
      "CNG 600.00",
      "Service Charge 15.00",
      "Grand Total 615.00",
    ],
    "Station 24",
    "2026-12-15",
    [item("CNG", 60000n)],
    [charge("service_charge", 1500n)],
    61500n,
  ),
  fixture(
    "fuel: discount",
    [
      "Roadside Fuel",
      "Date: 16/12/2026",
      "Petrol 500.00",
      "Discount 5.00",
      "Total 495.00",
    ],
    "Roadside Fuel",
    "2026-12-16",
    [item("Petrol", 50000n)],
    [charge("discount", -500n)],
    49500n,
  ),
  fixture(
    "food delivery: service charge",
    [
      "QuickBite",
      "Date: 17/12/2026",
      "Biryani 250.00",
      "Service Charge 20.00",
      "Grand Total 270.00",
    ],
    "QuickBite",
    "2026-12-17",
    [item("Biryani", 25000n)],
    [charge("service_charge", 2000n)],
    27000n,
  ),
  fixture(
    "food delivery: discount",
    [
      "Meal Dash",
      "Date: 18-Dec-26",
      "Pizza 2 x 100.00 200.00",
      "Discount 25.00",
      "Net Amount 175.00",
    ],
    "Meal Dash",
    "2026-12-18",
    [item("Pizza", 20000n, 2, 10000n)],
    [charge("discount", -2500n)],
    17500n,
  ),
  fixture(
    "food delivery: tax and round-off",
    [
      "Tasty Box",
      "Date: 2026-12-19",
      "Burger 150.00",
      "Service Charge 15.00",
      "Round-off 0.05",
      "Total 165.05",
    ],
    "Tasty Box",
    "2026-12-19",
    [item("Burger", 15000n)],
    [charge("service_charge", 1500n), charge("round_off", 5n)],
    16505n,
  ),
  fixture(
    "food delivery: GST",
    [
      "Lunch Lane",
      "Date: 20.12.2026",
      "Thali 120.00",
      "CGST 6.00",
      "SGST 6.00",
      "Grand Total 132.00",
    ],
    "Lunch Lane",
    "2026-12-20",
    [item("Thali", 12000n)],
    [charge("cgst", 600n), charge("sgst", 600n)],
    13200n,
  ),
  fixture(
    "food delivery: IGST",
    [
      "Noodle Now",
      "Date: 21/12/2026",
      "Noodles 180.00",
      "IGST 9.00",
      "Grand Total 189.00",
    ],
    "Noodle Now",
    "2026-12-21",
    [item("Noodles", 18000n)],
    [charge("igst", 900n)],
    18900n,
  ),
];

describe("OCR bill parser", () => {
  it.each(receiptFixtures)(
    "$name parses to the expected draft",
    ({ lines, expected }) => {
      expect(parseBillLines(lines)).toEqual(expected);
    },
  );

  it("extracts merchant, Indian dates, and item amounts", () => {
    const lines = Object.freeze([
      "  Cafe Mocha, FC Road ",
      "Date: 28/11/2026",
      "Cold Coffee 2 x ₹180.00 ₹360.00",
      "Veg Sandwich ₹150",
      "Grand Total ₹535.50",
    ]);

    expect(parseBillLines(lines)).toEqual({
      merchant: "Cafe Mocha, FC Road",
      billDate: "2026-11-28",
      items: [
        {
          name: "Cold Coffee",
          qty: 2,
          unitPricePaise: 18000n,
          amountPaise: 36000n,
        },
        {
          name: "Veg Sandwich",
          qty: 1,
          unitPricePaise: 15000n,
          amountPaise: 15000n,
        },
      ],
      charges: [],
      totalPaise: 53550n,
      gstin: null,
      gstinValid: null,
    });
  });

  it.each([
    ["28-Nov-26", "2026-11-28"],
    ["Date 28.11.2026", "2026-11-28"],
    ["Date 31-Feb-2026", null],
  ])("parses date line %s", (line, expected) => {
    expect(parseBillLines([line, "Fresh Mart"]).billDate).toBe(expected);
  });

  it("parses charge kinds, makes discounts negative, and prefers the final total", () => {
    const draft = parseBillLines([
      "Fresh Mart",
      "Sub Total ₹90.00",
      "CGST 2.5% ₹1O.00",
      "SGST ₹10.00",
      "IGST ₹20.00",
      "Service Charge ₹5.00",
      "Discount ₹3.00",
      "Round-Off -₹0.50",
      "Total ₹100.00",
      "Net Amount ₹101.00",
      "Grand Total ₹102.00",
    ]);

    expect(draft.charges).toEqual([
      { kind: "cgst", amountPaise: 1000n },
      { kind: "sgst", amountPaise: 1000n },
      { kind: "igst", amountPaise: 2000n },
      { kind: "service_charge", amountPaise: 500n },
      { kind: "discount", amountPaise: -300n },
      { kind: "round_off", amountPaise: -50n },
    ]);
    expect(draft.items).toEqual([]);
    expect(draft.totalPaise).toBe(10200n);
  });

  it("checks GSTIN format without correcting look-alikes outside amounts", () => {
    const valid = parseBillLines([
      "C0FFEE SHOP",
      "GSTIN: 27ABCDE1234F1Z5",
      "S0DA 1O0.00",
    ]);
    const malformed = parseBillLines([
      "Fresh Mart",
      "GSTIN: 27ABC0E1234F1Z5",
      "Item Rs. l00.5O",
    ]);

    expect(valid.merchant).toBe("C0FFEE SHOP");
    expect(valid.gstin).toBe("27ABCDE1234F1Z5");
    expect(valid.gstinValid).toBe(true);
    expect(valid.items).toEqual([
      {
        name: "S0DA",
        qty: 1,
        unitPricePaise: 10000n,
        amountPaise: 10000n,
      },
    ]);
    expect(malformed.gstin).toBe("27ABC0E1234F1Z5");
    expect(malformed.gstinValid).toBe(false);
    expect(malformed.items[0]?.amountPaise).toBe(10050n);
  });

  it("keeps an absent total and unrecognized lines explicit", () => {
    expect(
      parseBillLines(["TAX INVOICE", "28/11/2026", "₹1,23,456.78"]),
    ).toEqual({
      merchant: null,
      billDate: "2026-11-28",
      items: [],
      charges: [],
      totalPaise: null,
      gstin: null,
      gstinValid: null,
    });
  });
});

describe("total lines that are not the amount payable", () => {
  it("ignores item counts and savings printed after the total", () => {
    const draft = parseBillLines([
      "Sharma Kirana",
      "Atta 5kg 250.00",
      "Doodh 60.00",
      "Total 310.00",
      "Total Qty 2",
      "Total No. of Items: 2",
      "Total Savings 40.00",
    ]);

    expect(draft.totalPaise).toBe(31_000n);
    expect(draft.items).toHaveLength(2);
  });
});
