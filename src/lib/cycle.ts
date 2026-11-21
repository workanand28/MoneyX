const DAY_MS = 24 * 60 * 60 * 1000;

export type BillCycleRange = {
  key: string;
  label: string;
};

export type BillCycleBounds = {
  start: Date;
  end: Date;
};

function assertCycleDay(cycleDay: number) {
  if (!Number.isInteger(cycleDay) || cycleDay < 1 || cycleDay > 31) {
    throw new RangeError("Cycle day must be between 1 and 31");
  }
}

function cycleDate(year: number, month: number, cycleDay: number): Date {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(
    Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      firstDay.getUTCFullYear(),
      firstDay.getUTCMonth(),
      Math.min(cycleDay, lastDay),
    ),
  );
}

export function getKolkataCycleBoundary(
  year: number,
  month: number,
  cycleDay: number,
): Date {
  assertCycleDay(cycleDay);
  return new Date(
    cycleDate(year, month, cycleDay).getTime() - (5 * 60 + 30) * 60 * 1000,
  );
}

function datePartsInKolkata(date: Date) {
  const [year, month, day] = getKolkataDate(date).split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return { year, month: month - 1, day };
}

const kolkataDateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Kolkata",
});

/** The YYYY-MM-DD calendar date in India at an instant. */
export function getKolkataDate(instant: Date): string {
  if (!Number.isFinite(instant.getTime())) {
    throw new RangeError("Cycle date must be valid");
  }
  const parts = kolkataDateFormatter.formatToParts(instant);
  const part = (name: string) =>
    parts.find(({ type }) => type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Whether a calendar date falls in a half-open cycle. */
export function isDateInCycle(date: string, bounds: BillCycleBounds): boolean {
  const time = new Date(`${date}T00:00:00.000Z`).getTime();
  return time >= bounds.start.getTime() && time < bounds.end.getTime();
}

/** The YYYY-MM month a cycle starts in, which identifies it. */
export function getCycleKey(bounds: BillCycleBounds): string {
  return getBillMonthKey(bounds.start);
}

/** The key of the cycle `offset` cycles away; negative is earlier. */
export function shiftCycleKey(key: string, offset: number): string {
  const [year, month] = key.split("-").map(Number) as [number, number];
  return getBillMonthKey(new Date(Date.UTC(year, month - 1 + offset, 1)));
}

export function getBillMonthKey(date: Date): string {
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError("Bill date must be valid");
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The half-open [start, end) date range of a cycle starting in a month. */
export function getCycleBounds(
  month: string,
  cycleDay: number,
): BillCycleBounds {
  assertCycleDay(cycleDay);
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  if (
    !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) ||
    !Number.isInteger(year) ||
    !Number.isInteger(monthNumber)
  ) {
    throw new RangeError("Cycle month must be a YYYY-MM calendar month");
  }
  const start = cycleDate(year, monthNumber - 1, cycleDay);
  return {
    start,
    end: cycleDate(year, monthNumber, cycleDay),
  };
}

export function getCurrentBillCycleBounds(
  cycleDay: number,
  now = new Date(),
): BillCycleBounds {
  assertCycleDay(cycleDay);
  const { year, month, day } = datePartsInKolkata(now);
  const effectiveStartDay = cycleDate(year, month, cycleDay).getUTCDate();
  const start =
    day >= effectiveStartDay
      ? cycleDate(year, month, cycleDay)
      : cycleDate(year, month - 1, cycleDay);
  const end = cycleDate(
    start.getUTCFullYear(),
    start.getUTCMonth() + 1,
    cycleDay,
  );
  return { start, end };
}

export function getKolkataCycleInstantBounds(
  bounds: BillCycleBounds,
  cycleDay: number,
): BillCycleBounds {
  assertCycleDay(cycleDay);
  return {
    start: getKolkataCycleBoundary(
      bounds.start.getUTCFullYear(),
      bounds.start.getUTCMonth(),
      cycleDay,
    ),
    end: getKolkataCycleBoundary(
      bounds.end.getUTCFullYear(),
      bounds.end.getUTCMonth(),
      cycleDay,
    ),
  };
}

const cycleDateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatCycleDates(first: Date, last: Date) {
  return `${cycleDateFormatter.format(first)} – ${cycleDateFormatter.format(last)}`;
}

/** "1 Nov 2026 – 30 Nov 2026", both days inclusive. */
export function formatCycleBounds({ start, end }: BillCycleBounds): string {
  return formatCycleDates(start, new Date(end.getTime() - DAY_MS));
}

export function getBillCycleRange(
  billDate: string,
  cycleDay: number,
): BillCycleRange {
  assertCycleDay(cycleDay);

  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(billDate);
  if (!dateMatch)
    throw new RangeError("Bill date must be an ISO calendar date");

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError("Bill date must be a valid calendar date");
  }

  const effectiveStartDay = cycleDate(year, month - 1, cycleDay).getUTCDate();
  const startDate =
    day >= effectiveStartDay
      ? cycleDate(year, month - 1, cycleDay)
      : cycleDate(year, month - 2, cycleDay);
  const endDate = new Date(
    cycleDate(
      startDate.getUTCFullYear(),
      startDate.getUTCMonth() + 1,
      cycleDay,
    ).getTime() - DAY_MS,
  );

  return {
    key: startDate.toISOString().slice(0, 10),
    label: formatCycleDates(startDate, endDate),
  };
}
