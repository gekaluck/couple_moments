import { z } from "zod";
import { calendarFile, escapeICalText, scheduleLines, utcStamp, type Schedule } from "./ical";
import { dateKeyInTimeZone, resolveCalendarTimeZone } from "./calendar";

export type CalendarPlan = Schedule & { icsSequence: number };

export function cancellationFor(event: CalendarPlan) {
  return {
    icsSequence: event.icsSequence + 1,
    start: event.dateTimeStart.toISOString(),
    end: event.dateTimeEnd?.toISOString() ?? null,
    timeIsSet: event.timeIsSet,
    timeZone: event.timeZone,
  };
}

const cancellationSchema = z.object({
  icsSequence: z.number().int().positive(),
  start: z.string().datetime(),
  end: z.string().datetime().nullable(),
  timeIsSet: z.boolean(),
  timeZone: z.string(),
});

export function readCancellation(raw: unknown): CalendarPlan | null {
  const result = cancellationSchema.safeParse(raw);
  if (!result.success) return null;
  const { start, end, timeZone, ...rest } = result.data;
  return { ...rest, timeZone: resolveCalendarTimeZone(timeZone),
    dateTimeStart: new Date(start), dateTimeEnd: end ? new Date(end) : null };
}

export function isUpcoming(schedule: Schedule, now = new Date()) {
  const end = schedule.dateTimeEnd ?? schedule.dateTimeStart;
  return schedule.timeIsSet ? end >= now :
    dateKeyInTimeZone(end, schedule.timeZone) >= dateKeyInTimeZone(now, schedule.timeZone);
}

export function whenLabel(plan: Schedule) {
  const { timeZone, timeIsSet, dateTimeStart, dateTimeEnd } = plan;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", year: "numeric",
    ...(timeIsSet && { hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
  });
  const label = dateTimeEnd && dateTimeEnd > dateTimeStart
    ? formatter.formatRange(dateTimeStart, dateTimeEnd) : formatter.format(dateTimeStart);
  return timeIsSet ? label : label + " · All day";
}

// Use the verified Duet mailbox as the scheduling agent throughout the event's
// lifetime, even if the other partner makes the edit. Replies happen in Duet.
function mailbox(value: string) {
  const address = value.trim().match(/^(?:[^<>\r\n]*<([^<>]+)>|([^<>]+))$/);
  const email = address?.[1] ?? address?.[2];
  if (!email || !/^[^\s<>?,;:]+@[^\s<>?,;:]+$/.test(email)) throw new Error("Invalid calendar mailbox");
  return "mailto:" + email;
}

type Invitation = {
  id: string;
  stamp: Date;
  sender: string;
  recipient: string;
  plan: CalendarPlan;
} & (
  | { method: "REQUEST"; title: string; location: string; url: string }
  | { method: "CANCEL" }
);

export function calendarAttachment(invite: Invitation) {
  const { id, stamp, method, plan, sender, recipient } = invite;
  const lines = [
    "BEGIN:VCALENDAR", "PRODID:-//Duet//Partner plans//EN", "VERSION:2.0",
    "CALSCALE:GREGORIAN", "METHOD:" + method, "BEGIN:VEVENT",
    "UID:" + id + "@duet.app", "DTSTAMP:" + utcStamp(stamp), "SEQUENCE:" + plan.icsSequence,
    "ORGANIZER;CN=Duet:" + mailbox(sender),
    (method === "REQUEST" ? "ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:" : "ATTENDEE:") + mailbox(recipient),
    ...scheduleLines(plan), "CLASS:PRIVATE",
  ];
  if (invite.method === "REQUEST") {
    lines.push("STATUS:CONFIRMED", "SUMMARY:" + escapeICalText(invite.title));
    if (invite.location) lines.push("LOCATION:" + escapeICalText(invite.location));
    lines.push("URL:" + invite.url, "DESCRIPTION:Confirm or suggest a time in Duet\\n" + invite.url);
  } else {
    lines.push("STATUS:CANCELLED", "SUMMARY:Cancelled Duet plan");
  }
  const ics = calendarFile([...lines, "END:VEVENT", "END:VCALENDAR"]);
  return {
    filename: method === "REQUEST" ? "duet-plan.ics" : "duet-cancellation.ics",
    content_type: "text/calendar; charset=UTF-8; method=" + method,
    content: Buffer.from(ics).toString("base64"),
  };
}
