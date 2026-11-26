export function createUpiPaymentLink(input: {
  vpa: string;
  name: string;
  amountPaise: bigint;
}): string {
  if (input.amountPaise <= 0n) {
    throw new Error("UPI payment amount must be positive.");
  }
  const amount = `${input.amountPaise / 100n}.${(input.amountPaise % 100n)
    .toString()
    .padStart(2, "0")}`;
  const params = new URLSearchParams({
    pa: input.vpa,
    pn: input.name,
    am: amount,
    cu: "INR",
    tn: "MoneyX",
  });
  // UPI apps decode %20 but can show a form-encoded "+" in the payee name.
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}
