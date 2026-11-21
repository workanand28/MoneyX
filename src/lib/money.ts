export type Paise = bigint;

const rupeeFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function parseRupees(input: string): Paise {
  const normalized = input.trim().replace(/^₹\s*/, "");
  const match =
    /^(?<rupees>\d+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.(?<paise>\d{1,2}))?$/.exec(
      normalized,
    );

  const rupeeDigits = match?.groups?.rupees;
  if (!rupeeDigits) {
    throw new Error("Enter a valid non-negative rupee amount");
  }

  const rupees = BigInt(rupeeDigits.replace(/,/g, ""));
  const paise = BigInt((match.groups?.paise ?? "").padEnd(2, "0"));
  return rupees * 100n + paise;
}

export function formatRupees(paise: Paise): string {
  const isNegative = paise < 0n;
  const absolutePaise = isNegative ? -paise : paise;
  const rupees = absolutePaise / 100n;
  const fraction = (absolutePaise % 100n).toString().padStart(2, "0");
  const formattedRupees = rupeeFormatter.format(rupees);
  const sign = isNegative ? "-" : "";

  return `${sign}${formattedRupees}${fraction === "00" ? "" : `.${fraction}`}`;
}

export function add(...amounts: Paise[]): Paise {
  return amounts.reduce((total, amount) => total + amount, 0n);
}

export function allocate(amount: Paise, parts: number): Paise[] {
  if (!Number.isSafeInteger(parts) || parts < 1) {
    throw new Error("Parts must be a positive safe integer");
  }
  if (amount < 0n) {
    throw new Error("Amount cannot be negative");
  }

  const divisor = BigInt(parts);
  const base = amount / divisor;
  let remainder = amount % divisor;
  return Array.from({ length: parts }, () => {
    const extra = remainder > 0n ? 1n : 0n;
    if (remainder > 0n) remainder -= 1n;
    return base + extra;
  });
}
