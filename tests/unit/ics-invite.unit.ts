import { parsePlanDate, planInstant, validSpaceZone } from "../../src/lib/space-time";
import { googleSchedule, buildGoogleEventPatch } from "../../src/lib/integrations/google/event-diff";
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateICalendar, scheduleLines } from "../../src/lib/ical";
import { calendarAttachment, cancellationFor, isUpcoming, readCancellation, whenLabel } from "../../src/lib/ics-invite";

const plan = {
  icsSequence: 0, timeZone: "America/Chicago", timeIsSet: true,
  dateTimeStart: new Date("2027-03-14T07:30:00Z"),
  dateTimeEnd: new Date("2027-03-14T08:30:00Z"),
};
const invite = {
  plan, id: "plan123", sender: "Duet <plans@duet.invalid>", recipient: "partner+date@example.invalid",
  stamp: new Date("2027-02-18T10:33:23.125Z"),
  method: "REQUEST" as const, title: "Cafe, meet; here", location: "Downtown, Chicago",
  url: "https://duet.invalid/open?to=%2Fevents%2Fplan123",
};
function decode(file: ReturnType<typeof calendarAttachment>) {
  return Buffer.from(file.content, "base64").toString("utf8");
}

test("timed invites and calendar exports use the same UID and instants through DST", () => {
  const file = calendarAttachment(invite);
  assert.match(file.content_type, /text\/calendar;.*method=REQUEST/);
  const text = decode(file);
  assert.equal(text, decode(calendarAttachment(invite)));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.ok(text.includes("DTSTAMP:20270218T103323Z"));
  assert.ok(text.includes("METHOD:REQUEST"));
  assert.ok(text.includes("STATUS:CONFIRMED"));
  assert.ok(text.includes("ORGANIZER;CN=Duet:mailto:plans@duet.invalid"));
  assert.ok(text.replaceAll("\r\n ", "").includes("ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:" + invite.recipient));
  assert.ok(text.includes("SUMMARY:Cafe\\, meet\\; here"));
  assert.ok(text.includes("LOCATION:Downtown\\, Chicago"));
  const exported = generateICalendar([{ ...plan, id: invite.id, title: invite.title,
    description: null, placeName: null, placeAddress: null }], "Our plans");
  for (const line of ["UID:plan123@duet.app", "DTSTART:20270314T073000Z", "DTEND:20270314T083000Z", "SEQUENCE:0"]) {
    assert.ok(text.includes(line));
    assert.ok(exported.includes(line));
  }
  assert.match(whenLabel(plan), /1:30/);
  assert.match(whenLabel(plan), /3:30/);
  assert.deepEqual(scheduleLines({ ...plan, dateTimeEnd: null }), ["DTSTART:20270314T073000Z", "DTEND:20270314T093000Z"]);
});

test("all-day boundaries follow the original local date, including leap days and a multi-day DST change", () => {
  const single = { ...plan, timeIsSet: false, timeZone: "Pacific/Kiritimati",
    dateTimeStart: new Date("2028-02-28T22:00Z"), dateTimeEnd: null };
  assert.deepEqual(scheduleLines(single), ["DTSTART;VALUE=DATE:20280229", "DTEND;VALUE=DATE:20280301"]);
  assert.match(whenLabel(single), /Feb 29, 2028 · All day/);
  assert.ok(isUpcoming(single, new Date("2028-02-29T09:59Z")));
  assert.ok(!isUpcoming(single, new Date("2028-02-29T10:00Z")));
  const multi = { ...plan, timeIsSet: false, dateTimeStart: new Date("2027-03-13T18:00Z"),
    dateTimeEnd: new Date("2027-03-15T17:00Z") };
  assert.deepEqual(scheduleLines(multi), ["DTSTART;VALUE=DATE:20270313", "DTEND;VALUE=DATE:20270316"]);
});

test("folding counts UTF-8 bytes, escapes text and rejects injected mailboxes", () => {
  const title = "🍕".repeat(60) + "\r\nATTENDEE:mailto:other@example.invalid\rEND:VEVENT";
  const body = decode(calendarAttachment({ ...invite, title }));
  for (const line of body.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(!body.includes("�"));
  assert.ok(body.replaceAll("\r\n ", "").includes("🍕".repeat(60) + "\\nATTENDEE:"));
  assert.equal(body.match(/\r\nATTENDEE/g)?.length, 1);
  assert.equal(body.match(/\r\nEND:VEVENT/g)?.length, 1);
  assert.throws(() => calendarAttachment({ ...invite, recipient: "one@example.invalid\r\nX:bad" }));
});

test("a cancellation preserves schedule and identity without keeping private event content", () => {
  const snapshot = cancellationFor({ ...plan, icsSequence: 7 });
  const cancelled = readCancellation(snapshot)!;
  assert.equal(cancelled.icsSequence, 8);
  assert.equal(readCancellation(null), null);
  assert.equal(readCancellation({ start: "not a date" }), null);
  const file = calendarAttachment({ ...invite, method: "CANCEL", plan: cancelled });
  assert.match(file.content_type, /method=CANCEL/);
  const text = decode(file);
  for (const line of ["UID:plan123@duet.app", "SEQUENCE:8", "METHOD:CANCEL", "STATUS:CANCELLED",
    "DTSTART:20270314T073000Z", "ATTENDEE:mailto:" + invite.recipient]) assert.ok(text.includes(line));
  assert.doesNotMatch(text, /Cafe|Downtown|URL:/);
});

test("Google and iCalendar agree on shared wall time across clock changes and all-day boundaries", () => {
  assert.equal(validSpaceZone("Invalid/City"), false);
  assert.equal(validSpaceZone("America/Chicago"), true);
  const zone = plan.timeZone;
  assert.equal(planInstant("2027-03-14", "01:30", zone).toISOString(), plan.dateTimeStart.toISOString());
  assert.throws(() => planInstant("2027-03-14", "02:30", zone), /skipped/);
  assert.equal(parsePlanDate("2027-03-14T03:30", zone)?.toISOString(), plan.dateTimeEnd.toISOString());
  assert.equal(parsePlanDate("2027-03-14T01:30:00-06:00", zone)?.toISOString(), plan.dateTimeStart.toISOString());
  const repeated = new Date("2027-11-07T07:30:00Z");
  assert.equal(planInstant("2027-11-07", "01:30", zone, repeated), repeated);
  const google = googleSchedule(plan);
  assert.deepEqual(google, {
    start: { dateTime: plan.dateTimeStart.toISOString(), timeZone: zone },
    end: { dateTime: plan.dateTimeEnd.toISOString(), timeZone: zone },
  });
  const rezone = googleSchedule({ ...plan, timeZone: "Asia/Tokyo" });
  assert.deepEqual(buildGoogleEventPatch(google, rezone), { changed: false, notifyGuests: false, requestBody: {} });
  const day = { ...plan, timeZone: "Pacific/Auckland", timeIsSet: false,
    dateTimeStart: planInstant("2027-02-12", "12:00", "Pacific/Auckland"), dateTimeEnd: null };
  assert.deepEqual(googleSchedule(day), { start: { date: "2027-02-12" }, end: { date: "2027-02-13" } });
  assert.deepEqual(scheduleLines(day), ["DTSTART;VALUE=DATE:20270212", "DTEND;VALUE=DATE:20270213"]);
});
