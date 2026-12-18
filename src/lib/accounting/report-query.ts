const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Inclusive calendar-day bounds in UTC (matches YYYY-MM-DD filter inputs). */
export function calendarDayBounds(value: string, field: string): { start: Date; end: Date } {
  const trimmed = value.trim();
  const match = DATE_ONLY.exec(trimmed);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) throw new Error(`Invalid ${field}`);
    return {
      start: new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0)),
      end: new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999)),
    };
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid ${field}`);
  return {
    start: new Date(
      Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 0, 0, 0, 0)
    ),
    end: new Date(
      Date.UTC(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth(),
        parsed.getUTCDate(),
        23,
        59,
        59,
        999
      )
    ),
  };
}

export function reportRangeStart(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0)
  );
}

export function reportRangeEnd(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999)
  );
}

/** Start of calendar day for range filters (`gte`). */
export function parseIsoDate(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  return calendarDayBounds(value, field).start;
}

/** End of calendar day for range filters (`lte`). */
export function parseIsoDateEnd(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  return calendarDayBounds(value, field).end;
}

export function parseReportDates(url: URL) {
  const asOfRaw = url.searchParams.get("asOfDate");
  const fromRaw = url.searchParams.get("fromDate");
  const toRaw = url.searchParams.get("toDate");
  const asOf = asOfRaw ? parseIsoDateEnd(asOfRaw, "asOfDate") : null;
  const fromDate = fromRaw ? parseIsoDate(fromRaw, "fromDate") : null;
  const toDate = toRaw ? parseIsoDateEnd(toRaw, "toDate") : null;
  const currency = url.searchParams.get("currency") ?? "INR";
  return { asOf, fromDate, toDate, currency };
}
