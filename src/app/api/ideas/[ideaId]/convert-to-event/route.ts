import { announcePlan } from "@/lib/notifications/announce-plan";
import { isDateOnly, parsePlanDate } from "@/lib/space-time";
import { NextResponse } from "next/server";
import { z } from "zod";

import { badRequest, notFound, parseOrBadRequest, requireApiUserId } from "@/lib/api-utils";
import { getIdeaForUser } from "@/lib/ideas";
import { createEventForSpace } from "@/lib/events";
import { parseJsonOrForm } from "@/lib/request";
import { normalizeTags, parseTags } from "@/lib/tags";

type PageProps = {
  params: Promise<{ ideaId: string }>;
};

export async function POST(request: Request, { params }: PageProps) {
  const auth = await requireApiUserId();
  if (!auth.ok) {
    return auth.response;
  }
  const userId = auth.userId;

  const { ideaId } = await params;
  const idea = await getIdeaForUser(ideaId, userId);
  if (!idea) {
    return notFound();
  }

  const body = await parseJsonOrForm<Record<string, unknown>>(request);
  const schema = z.object({
    dateTimeStart: z.string().trim().min(1),
    dateTimeEnd: z.string().trim().optional().nullable(),
    addToGoogleCalendar: z.union([z.boolean(), z.string()]).optional(),
  });
  const parsed = parseOrBadRequest(schema, body, "dateTimeStart is required.");
  if (!parsed.data) {
    return parsed.response;
  }

  const dateTimeStart = parsePlanDate(parsed.data.dateTimeStart, idea.coupleSpace.timeZone);
  const dateTimeEnd =
    parsed.data.dateTimeEnd !== undefined
      ? parsePlanDate(parsed.data.dateTimeEnd, idea.coupleSpace.timeZone)
      : null;
  if (!dateTimeStart) {
    return badRequest("dateTimeStart must be a valid ISO date.");
  }

  if (parsed.data.dateTimeEnd !== undefined && !dateTimeEnd) {
    return badRequest("dateTimeEnd must be a valid ISO date.");
  }

  const event = await createEventForSpace(idea.coupleSpaceId, userId, {
    expectedTimeZone: idea.coupleSpace.timeZone,
    timeIsSet: !isDateOnly(parsed.data.dateTimeStart),
    addToGoogleCalendar: parsed.data.addToGoogleCalendar === true || parsed.data.addToGoogleCalendar === "true",
    title: idea.title,
    description: idea.description,
    dateTimeStart,
    dateTimeEnd,
    tags: normalizeTags(parseTags(idea.tags)),
    linkedIdeaId: idea.id,
  });

  const sync = await announcePlan(event);
  return NextResponse.json({ event, googleCalendarSynced: sync?.success ?? false,
    googleSync: sync ? { attempted: true, success: sync.success, code: sync.code }
      : { attempted: false, success: true } });
}
