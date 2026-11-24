import { parseRupees } from "../money";

export type BillDraftItem = {
  name: string;
  qty: number;
  unitPricePaise: bigint;
  amountPaise: bigint;
};

export type BillChargeKind =
  | "cgst"
  | "sgst"
  | "igst"
  | "tax"
  | "service_charge"
  | "other"
  | "discount"
  | "round_off";

export type BillDraftCharge = {
  kind: BillChargeKind;
  amountPaise: bigint;
};

export type BillDraft = {
  merchant: string | null;
  billDate: string | null;
  items: BillDraftItem[];
  charges: BillDraftCharge[];
  totalPaise: bigint | null;
  gstin: string | null;
  gstinValid: boolean | null;
};

type AmountToken = {
  start: number;
  end: number;
  amountPaise: bigint;
};

const amountTokenPattern =
  /(^|[^A-Za-z0-9])((?:[+-]\s*(?:₹\s*|Rs\.?\s*)?|(?:₹\s*|Rs\.?\s*)?[+-]?\s*)[0-9OoIlSs](?:[0-9OoIlSs,]*[0-9OoIlSs])?(?:\.[0-9OoIlSs]{1,2})?)(?=$|[^A-Za-z0-9])/gi;

const numericAmountPattern = /^(?:\d+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/;
const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const nonPayableTotalPattern =
  /\btotal\s+(?:no\.?\s*(?:of\s+)?)?(?:qty|quantity|items?|pcs|savings?|saved)\b/i;
// What the tax was worked out on, or tax already inside the prices.
const informationalTaxPattern =
  /\btaxable\b|^(?:GST|tax(?:es)?|VAT)\b.*\bincl(?:usive|uded|\.)?(?=\W|$)|^incl(?:usive|uding|\.)?\s.*\b(?:GST|tax(?:es)?|VAT)\b/i;
// A whole-bill tax line, which may only repeat CGST + SGST or IGST.
const taxSummaryPattern =
  /^(?:add\s+)?(?:total\s+)?(?:GST|(?:sales\s+)?tax(?:es)?)\b(?!\s*(?:invoice|in\b|no\b|number\b))/i;
const columnHeaderPattern =
  /\b(?:qty|quantity|rate|price|amount|amt|description|particulars|hsn|mrp)\b/i;
// What may follow an amount without changing it: "/-", a currency, one tax-code
// letter, or a stray mark. Not "-", "Cr" or "%", which do change it.
const amountSuffixPattern =
  /^\s*(?:\/[-=])?\s*(?:INR|Rs\.?|₹)?\s*[A-Z]?\s*[|_~'"`.,:;*)\]}]*\s*$/i;
const gstinLabelPattern = /\bGSTIN(?:\s*\/\s*UIN)?\b\s*[:#-]?\s*/i;

const monthNumbers = new Map([
  ["jan", 1],
  ["feb", 2],
  ["mar", 3],
  ["apr", 4],
  ["may", 5],
  ["jun", 6],
  ["jul", 7],
  ["aug", 8],
  ["sep", 9],
  ["oct", 10],
  ["nov", 11],
  ["dec", 12],
]);

const chargeLabels: { kind: BillChargeKind; pattern: RegExp }[] = [
  { kind: "cgst", pattern: /\bCGST\b/i },
  { kind: "sgst", pattern: /\bSGST\b/i },
  { kind: "igst", pattern: /\bIGST\b/i },
  { kind: "service_charge", pattern: /\bservice[\s-]+charges?\b/i },
  { kind: "discount", pattern: /\bdiscount\b/i },
  { kind: "round_off", pattern: /\bround(?:ed|ing)?[\s-]*off\b/i },
  {
    kind: "tax",
    pattern: /^(?:add\s+)?(?:total\s+)?(?:UTGST|VAT|cess|service\s+tax)\b/i,
  },
  { kind: "tax", pattern: taxSummaryPattern },
  {
    kind: "other",
    pattern:
      /^(?:delivery|packing|packaging|container|convenience|handling|platform|shipping|freight)\s+(?:(?:&|and)\s+[a-z]+\s+)?(?:fees?|charges?)\b/i,
  },
];

function parseAmountToken(token: string): bigint | null {
  let normalized = token.trim();
  let negative = false;

  if (/^[+-]/.test(normalized)) {
    negative = normalized[0] === "-";
    normalized = normalized.slice(1).trim();
  }
  normalized = normalized.replace(/^(?:₹|Rs\.?)\s*/i, "");
  if (/^[+-]/.test(normalized)) {
    negative = normalized[0] === "-";
    normalized = normalized.slice(1).trim();
  }

  const corrected = normalized
    .replace(/[Oo]/g, "0")
    .replace(/l/g, "1")
    .replace(/[Ss]/g, "5");
  // A look-alike letter alone, such as a tax code or size, is not a number.
  if (!/\d/.test(normalized)) return null;
  if (!numericAmountPattern.test(corrected)) return null;

  const amountPaise = parseRupees(corrected);
  return negative ? -amountPaise : amountPaise;
}

function findAmountTokens(line: string): AmountToken[] {
  const tokens: AmountToken[] = [];
  for (const match of line.matchAll(amountTokenPattern)) {
    const raw = match[2];
    if (!raw) continue;

    const amountPaise = parseAmountToken(raw);
    if (amountPaise === null) continue;

    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    tokens.push({ start, end: start + raw.length, amountPaise });
  }
  return tokens;
}

function trailingAmount(line: string): AmountToken | null {
  const token = findAmountTokens(line).at(-1);
  if (!token || !amountSuffixPattern.test(line.slice(token.end))) return null;
  return token;
}

function normalizeYear(year: string): number {
  const value = Number(year);
  if (year.length !== 2) return value;
  return value <= 69 ? 2000 + value : 1900 + value;
}

function asIsoDate(dayText: string, month: number, yearText: string) {
  const day = Number(dayText);
  const year = normalizeYear(yearText);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function parseDateFromLine(line: string): string | null {
  const isoDate =
    /(^|[^A-Za-z0-9])(\d{4})-(\d{1,2})-(\d{1,2})(?=$|[^A-Za-z0-9])/.exec(line);
  if (isoDate) {
    return asIsoDate(isoDate[4]!, Number(isoDate[3]), isoDate[2]!);
  }

  const numericDate =
    /(^|[^A-Za-z0-9])(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?=$|[^A-Za-z0-9])/.exec(
      line,
    );
  if (numericDate) {
    return asIsoDate(numericDate[2]!, Number(numericDate[3]), numericDate[4]!);
  }

  const namedMonthDate =
    /(^|[^A-Za-z0-9])(\d{1,2})[\s./-]+([A-Za-z]{3,9})[\s./-]+(\d{2}|\d{4})(?=$|[^A-Za-z0-9])/i.exec(
      line,
    );
  if (!namedMonthDate) return null;

  const month = monthNumbers.get(namedMonthDate[3]!.slice(0, 3).toLowerCase());
  return month
    ? asIsoDate(namedMonthDate[2]!, month, namedMonthDate[4]!)
    : null;
}

function parseGstin(lines: string[]) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const label = gstinLabelPattern.exec(line);
    if (!label) continue;

    const afterLabel = line.slice(label.index + label[0].length);
    const inlineValue = /^\s*([A-Za-z0-9]{1,20})\b/.exec(afterLabel)?.[1];
    const nextLineValue = /^\s*([A-Za-z0-9]{10,20})\s*$/.exec(
      lines[index + 1] ?? "",
    )?.[1];
    const value = (inlineValue ?? nextLineValue)?.toUpperCase() ?? null;

    return {
      gstin: value,
      gstinValid: value === null ? false : gstinPattern.test(value),
    };
  }

  return { gstin: null, gstinValid: null };
}

function getChargeKind(line: string): BillChargeKind | null {
  return chargeLabels.find(({ pattern }) => pattern.test(line))?.kind ?? null;
}

function totalPriority(line: string): number {
  // "Total Qty 3" and "Total Savings 40" are not the amount payable.
  if (nonPayableTotalPattern.test(line)) return 0;
  if (/\bsub[\s-]*total\b/i.test(line)) return 0;
  if (/\bgrand\s+total\b/i.test(line)) return 3;
  if (/\bnet\s+amount\b/i.test(line)) return 2;
  return /\btotal\b/i.test(line) ? 1 : 0;
}

/** "Mobile Cover 933.00" is a product; "Mobile No 98765..." is a header field. */
function isProductNamedLikeMetadata(line: string): boolean {
  return (
    /^(?:phone|mobile|table)\s+(?!(?:no|number|id)\b)\p{L}/iu.test(line) &&
    trailingAmount(line) !== null
  );
}

function isMetadataLine(line: string): boolean {
  if (isProductNamedLikeMetadata(line)) return false;
  return (
    parseDateFromLine(line) !== null ||
    gstinLabelPattern.test(line) ||
    /^(?:tax\s+invoice|invoice|bill(?:\s*(?:no|number|#))?|receipt(?:\s*(?:no|number|#))?|date|time|phone|mobile|cashier|table(?:\s*(?:no|number|#))?|order(?:\s*(?:no|number|id|#)))\b/i.test(
      line,
    )
  );
}

function parseItemLine(line: string): BillDraftItem | null {
  const lineAmount = trailingAmount(line);
  if (!lineAmount) return null;

  const quantityMatch = /(?:^|\s)(\d+)\s*[x×]\s*/i.exec(line);
  if (!quantityMatch) {
    const name = line.slice(0, lineAmount.start).trim();
    if (!name) return null;
    return {
      name,
      qty: 1,
      unitPricePaise: lineAmount.amountPaise,
      amountPaise: lineAmount.amountPaise,
    };
  }

  const quantity = Number(quantityMatch[1]);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;

  const quantityEnd = quantityMatch.index + quantityMatch[0].length;
  const amountsAfterQuantity = findAmountTokens(line).filter(
    (token) => token.start >= quantityEnd && token.end <= lineAmount.end,
  );
  const unitPrice = amountsAfterQuantity[0];
  if (!unitPrice) return null;

  const name = [
    line.slice(0, quantityMatch.index).trim(),
    line.slice(quantityEnd, unitPrice.start).trim(),
  ]
    .filter(Boolean)
    .join(" ");
  if (!name) return null;

  const amount =
    amountsAfterQuantity.length > 1
      ? amountsAfterQuantity[amountsAfterQuantity.length - 1]!.amountPaise
      : unitPrice.amountPaise * BigInt(quantity);

  return {
    name,
    qty: quantity,
    unitPricePaise: unitPrice.amountPaise,
    amountPaise: amount,
  };
}

/** Numbers only, with at least one that is clearly money rather than a code. */
function isAmountOnlyLine(line: string): boolean {
  const rest = line.replace(/₹|\bRs\b\.?|\bINR\b|[x×]/gi, " ");
  return (
    !/\p{L}/u.test(rest) &&
    (/₹|\bRs\b/i.test(line) || /\d\.\d{2}(?!\d)/.test(line)) &&
    parseDateFromLine(line) === null &&
    trailingAmount(line) !== null
  );
}

/** A lone label such as "CGST @ 9%" or "Grand Total:", whose amount is below. */
function isBareLabel(line: string): boolean {
  const rest = line
    .replace(
      /\b(?:CGST|SGST|IGST|UTGST|GST|VAT|cess|tax|service|round(?:ed|ing)?|off|discount|delivery|packing|packaging|container|convenience|handling|platform|shipping|freight|fees?|charges?|grand|net|total|amount|payable|Rs|INR)\b/gi,
      "",
    )
    .replace(/[\s@\d.%():₹&-]/g, "");
  const taxes = line.match(/\b(?:CGST|SGST|IGST|UTGST|GST|VAT|cess)\b/gi) ?? [];
  return rest === "" && taxes.length <= 1;
}

/** Joins a name or label to the amount that OCR put on the line below it. */
function joinSplitLines(lines: readonly string[]): string[] {
  const joined: string[] = [];
  let merchantSeen = false;
  let totalSeen = false;
  // What the last line is, while it could still be waiting for its amount.
  let waiting: "item" | "label" | null = null;

  let inTaxTable = false;

  for (const line of lines) {
    const amount = trailingAmount(line);
    // A tax table repeats the charges; its rows are not more items.
    if (inTaxTable && !/[a-z]/i.test(line)) continue;
    inTaxTable = false;
    if (waiting && amount && isAmountOnlyLine(line)) {
      const previous = joined.pop() ?? "";
      const value =
        waiting === "item" && /\d\s*[x×]\s*/i.test(line)
          ? line
          : line.slice(amount.start, amount.end).trim();
      joined.push(`${previous} ${value}`);
      if (totalPriority(previous) > 0) totalSeen = true;
      waiting = null;
      continue;
    }

    joined.push(line);
    waiting = null;
    if (isMetadataLine(line)) continue;
    const isLabel =
      getChargeKind(line) !== null ||
      totalPriority(line) > 0 ||
      /\bsub[\s-]*total\b/i.test(line) ||
      nonPayableTotalPattern.test(line) ||
      informationalTaxPattern.test(line);
    if (amount) {
      if (totalPriority(line) > 0) totalSeen = true;
    } else if (isLabel) {
      waiting = isBareLabel(line) ? "label" : null;
      inTaxTable =
        waiting === null &&
        (informationalTaxPattern.test(line) || getChargeKind(line) !== null);
    } else if (
      merchantSeen &&
      !totalSeen &&
      /\p{L}/u.test(line) &&
      !columnHeaderPattern.test(line)
    ) {
      waiting = "item";
    }
    merchantSeen ||= !isLabel && /\p{L}/u.test(line);
  }
  return joined;
}

export function parseBillLines(lines: readonly string[]): BillDraft {
  const cleanedLines = joinSplitLines(
    lines.map((line) => line.trim()).filter(Boolean),
  );
  const gstin = parseGstin(cleanedLines);
  const items: BillDraftItem[] = [];
  const charges: BillDraftCharge[] = [];
  const taxSummaries: BillDraftCharge[] = [];
  let merchant: string | null = null;
  let billDate: string | null = null;
  let totalPaise: bigint | null = null;
  let bestTotalPriority = 0;

  for (const line of cleanedLines) {
    billDate ??= parseDateFromLine(line);
    if (isMetadataLine(line)) continue;

    if (informationalTaxPattern.test(line)) continue;

    const amount = trailingAmount(line);
    const chargeKind = getChargeKind(line);
    if (chargeKind) {
      if (amount) {
        const chargeAmount =
          chargeKind === "discount" && amount.amountPaise > 0n
            ? -amount.amountPaise
            : amount.amountPaise;
        const isSummary = chargeKind === "tax" && taxSummaryPattern.test(line);
        (isSummary ? taxSummaries : charges).push({
          kind: chargeKind,
          amountPaise: chargeAmount,
        });
      }
      continue;
    }

    if (/\bsub[\s-]*total\b/i.test(line) || nonPayableTotalPattern.test(line)) {
      continue;
    }

    const priority = totalPriority(line);
    if (priority > 0) {
      if (amount && priority >= bestTotalPriority) {
        totalPaise = amount.amountPaise;
        bestTotalPriority = priority;
      }
      continue;
    }

    if (merchant === null && /\p{L}/u.test(line)) {
      merchant = line;
      continue;
    }

    const item = parseItemLine(line);
    if (item) items.push(item);
  }

  const itemizesTax = charges.some(({ kind }) =>
    ["cgst", "sgst", "igst"].includes(kind),
  );
  return {
    merchant,
    billDate,
    items,
    charges: itemizesTax ? charges : [...charges, ...taxSummaries],
    totalPaise,
    ...gstin,
  };
}
