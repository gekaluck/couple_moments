import type { Event } from "@prisma/client";
import { createGoogleCalendarEvent } from "../integrations/google/events";
import { notifyPlanCreated } from "./notify";

export async function announcePlan(event: Event, addToGoogleCalendar: boolean) {
  const result = addToGoogleCalendar
    ? await createGoogleCalendarEvent(event.createdByUserId, event)
    : undefined;
  await notifyPlanCreated(event, result);
  return result;
}
