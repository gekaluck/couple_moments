import { Temporal } from "@js-temporal/polyfill";

export function validSpaceZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length > 100 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// Treat a form's date and time as wall time in the shared space. Resolve both
// ends separately, since a daylight-saving transition may fall between them.
export function planInstant(date: string, time: string, timeZone: string, original?: Date | null) {
  const wall = Temporal.PlainDateTime.from(date + "T" + time);
  if (original) {
    const current = Temporal.Instant.fromEpochMilliseconds(original.getTime()).toZonedDateTimeISO(timeZone);
    if (current.toPlainDateTime().round({ smallestUnit: "minute", roundingMode: "trunc" }).equals(wall)) return original;
  }
  const zoned = wall.toZonedDateTime(timeZone);
  if (!zoned.toPlainDateTime().equals(wall)) {
    throw new Error("That time is skipped by a clock change. Choose another time.");
  }
  return new Date(zoned.epochMilliseconds);
}

export function isDateOnly(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function parsePlanDate(value: string | null | undefined, zone: string) {
  if (!value) return null;
  try {
    if (isDateOnly(value)) return planInstant(value, "12:00", zone);
    if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(value)) {
      return new Date(Temporal.Instant.from(value).epochMilliseconds);
    }
    const [date, time, extra] = value.split("T");
    if (!time || extra !== undefined) return null;
    return planInstant(date, time, zone);
  } catch {
    return null;
  }
}
