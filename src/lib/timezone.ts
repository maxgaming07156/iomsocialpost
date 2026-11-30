/**
 * timezone.ts
 * Accurate Europe/Isle_of_Man (GMT/BST) <-> UTC ISO conversion utilities.
 * Never relies on the browser's or server's local timezone.
 */

export const IOM_TIMEZONE = "Europe/Isle_of_Man";

function getOffsetMsForTimeZone(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    hour,
    map.minute,
    map.second
  );
  return asUtc - utcMs;
}

/**
 * Converts a `datetime-local` string ("YYYY-MM-DDTHH:mm") representing
 * Europe/Isle_of_Man wall-clock time into a UTC ISO string ("...Z").
 * If the input already has a timezone offset ("Z" or "+/-HH:MM"), parses directly.
 */
export function isleOfManLocalToUtcIso(input: string): string {
  const trimmed = String(input || "").trim();
  if (!trimmed) return "";

  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString();
  }

  const m = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/
  );
  if (!m) {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString();
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6] || "0");

  // Initial UTC guess, then subtract the Europe/Isle_of_Man offset at that instant
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = getOffsetMsForTimeZone(guessUtc, IOM_TIMEZONE);
  const candidateUtc = guessUtc - offset1;
  // Second pass handles DST transition boundaries accurately
  const offset2 = getOffsetMsForTimeZone(candidateUtc, IOM_TIMEZONE);
  return new Date(guessUtc - offset2).toISOString();
}

/**
 * Formats a UTC ISO timestamp into "YYYY-MM-DDTHH:mm" in Europe/Isle_of_Man
 * for <input type="datetime-local" />.
 */
export function utcIsoToIsleOfManLocal(isoOrStr: string): string {
  const trimmed = String(isoOrStr || "").trim();
  if (!trimmed) return "";
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed.slice(0, 16);

  const dtf = new Intl.DateTimeFormat("en-GB", {
    timeZone: IOM_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

/**
 * Returns default "now + offsetHours" formatted as "YYYY-MM-DDTHH:mm" in Europe/Isle_of_Man.
 */
export function defaultIsleOfManScheduleInput(offsetHours = 2): string {
  const target = new Date(Date.now() + offsetHours * 3600 * 1000);
  target.setUTCMinutes(0, 0, 0);
  return utcIsoToIsleOfManLocal(target.toISOString());
}
