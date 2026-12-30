import { dateKeyInTimeZone, shiftDateKey } from "./calendar";

export type Schedule = {
  dateTimeStart: Date;
  dateTimeEnd: Date | null;
  timeIsSet: boolean;
  timeZone: string;
};

type ICalEvent = Schedule & {
  id: string;
  icsSequence: number;
  title: string;
  description: string | null;
  placeName: string | null;
  placeAddress: string | null;
};

export function utcStamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function allDayDates(schedule: Schedule) {
  const start = dateKeyInTimeZone(schedule.dateTimeStart, schedule.timeZone);
  const last = dateKeyInTimeZone(schedule.dateTimeEnd ?? schedule.dateTimeStart, schedule.timeZone);
  // Duet includes the last day. Calendar consumers expect the first excluded day.
  return { start, end: shiftDateKey(last, 1) };
}

export function endInstant(schedule: Schedule) {
  return schedule.dateTimeEnd && schedule.dateTimeEnd > schedule.dateTimeStart
    ? schedule.dateTimeEnd : new Date(schedule.dateTimeStart.getTime() + 2 * 3600_000);
}

export function scheduleLines(schedule: Schedule) {
  if (!schedule.timeIsSet) {
    const dates = allDayDates(schedule);
    return ["DTSTART;VALUE=DATE:" + dates.start.replaceAll("-", ""),
      "DTEND;VALUE=DATE:" + dates.end.replaceAll("-", "")];
  }
  // One-off events have precise instants, including the repeated hour at DST fall-back.
  return ["DTSTART:" + utcStamp(schedule.dateTimeStart), "DTEND:" + utcStamp(endInstant(schedule))];
}

export function escapeICalText(text: string) {
  return text.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,")
    .replace(/\r\n?|\n/g, "\\n");
}

// RFC 5545 counts UTF-8 octets, including the leading continuation space.
export function foldLine(line: string) {
  let result = "";
  let bytes = 0;
  for (const point of line) {
    const size = Buffer.byteLength(point);
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += point;
    bytes += size;
  }
  return result;
}

export function calendarFile(lines: string[]) {
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function generateICalendar(events: ICalEvent[], calendarName: string): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Duet//EN",
    "X-WR-CALNAME:" + escapeICalText(calendarName), "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
  ];
  const stamp = utcStamp(new Date());
  for (const event of events) {
    const location = [event.placeName, event.placeAddress].filter(Boolean).join(", ");
    lines.push("BEGIN:VEVENT", "UID:" + event.id + "@duet.app", "DTSTAMP:" + stamp,
      "SEQUENCE:" + event.icsSequence, ...scheduleLines(event), "SUMMARY:" + escapeICalText(event.title));
    if (event.description) lines.push("DESCRIPTION:" + escapeICalText(event.description));
    if (location) lines.push("LOCATION:" + escapeICalText(location));
    lines.push("END:VEVENT");
  }
  return calendarFile([...lines, "END:VCALENDAR"]);
}
