"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireUserId } from "./current-user";
import { createEventComment, getEventForUser, toggleEventReaction } from "./events";
import { dateKeyInTimeZone, formatEventTime, resolveCalendarTimeFormat, resolveCalendarTimeZone, utcDateKey } from "./calendar";

async function getInvitation(id: string) {
  const author = await requireUserId();
  const plan = await getEventForUser(id, author);
  if (!plan || plan.createdByUserId === author) throw new Error("No invitation");
  return { author, spaceId: plan.coupleSpaceId };
}

function refresh(planId: string, spaceId: string) {
  revalidatePath(`/events/${planId}`);
  revalidatePath(`/spaces/${spaceId}/calendar`);
}

export async function confirmPlan(planId: string) {
  const { author, spaceId } = await getInvitation(planId);
  const result = await toggleEventReaction(planId, author, "✅");
  refresh(planId, spaceId);
  return !result.removed;
}

export async function suggestTime(planId: string, date: string, time: string) {
  const { author, spaceId } = await getInvitation(planId);
  const prefs = await cookies();
  const calendarTimeZone = resolveCalendarTimeZone(prefs.get("cm_time_zone")?.value);
  const calendarTimeFormat = resolveCalendarTimeFormat(prefs.get("cm_calendar_time_format")?.value);
  if (!planId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
      || date < dateKeyInTimeZone(new Date(), calendarTimeZone)) {
    throw new Error("Invalid suggestion");
  }
  // This is a proposed wall time in the sender's zone, not a reschedule.
  const proposed = new Date(date + "T" + time + ":00Z");
  if (utcDateKey(proposed) !== date) throw new Error("Invalid day");
  const day = proposed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const label = formatEventTime(proposed, calendarTimeFormat, "UTC");
  const body = `How about ${day} at ${label} (${calendarTimeZone})?`;
  const saved = await createEventComment(planId, author, body, { timeSuggestion: true });
  if (!saved) throw new Error("Could not post suggestion");
  refresh(planId, spaceId);
  return body;
}
