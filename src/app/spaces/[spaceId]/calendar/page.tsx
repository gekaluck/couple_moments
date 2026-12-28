import Link from "next/link";
import type { GoogleSyncStatus } from "@/lib/google-sync";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { getCoupleSpaceForUser } from "@/lib/couple-spaces";
import { requireUserId } from "@/lib/current-user";
import {
  dateKey,
  dateKeyInTimeZone,
  formatMonthTitle,
  formatEventTime,
  getMonthGrid,
  resolveCalendarTimeFormat,
  resolveCalendarTimeZone,
  shiftDateKey,
  utcDateKey,
} from "@/lib/calendar";
import {
  createAvailabilityBlock,
  deleteAvailabilityBlock,
  updateAvailabilityBlock,
} from "@/lib/availability";
import {
  createEventForSpace,
  createEventComment,
  listEventReactions,
  toggleEventReaction,
  deleteEvent,
} from "@/lib/events";
import {
  createIdeaComment,
  createIdeaForSpace,
  deleteIdea,
  getIdeaForUser,
  updateIdea,
} from "@/lib/ideas";
import { normalizeTags, parseTags } from "@/lib/tags";
import {
  cancelGoogleCalendarEvent,
  createGoogleCalendarEvent,
  getGoogleEventDeleteContext,
} from "@/lib/integrations/google/events";
import { parseLocalDateTime, parseOffsetMinutes } from "@/lib/date-time";
import { parseEventFormData, parsePlaceFields } from "@/lib/event-form";
import CalendarAddControls from "./add-controls";
import {
  buildBlocksByDay,
  buildEventCommentCounts,
  buildEventsByDay,
  buildIdeaCommentAggregates,
  loadCalendarPageData,
} from "./page-data";
import PlanningSection from "@/components/planning/PlanningSection";
import IdeasColumn from "@/components/planning/IdeasColumn";
import UpcomingPlansColumn from "@/components/planning/UpcomingPlansColumn";
import AvailabilityBlockModal from "./availability-block-modal";
import OnboardingTour from "@/components/onboarding/OnboardingTour";
import { CalendarEmptyState } from "@/components/calendar/CalendarEmptyState";
import CalendarTimeZoneSync from "@/components/calendar/CalendarTimeZoneSync";
import GoogleCalendarAutoSync from "@/components/calendar/GoogleCalendarAutoSync";
import DayCell from "./day-cell";
import MobileHome from "./mobile-home";
import ResponsiveContent from "@/components/mobile/ResponsiveContent";
import MobileAgendaView from "@/components/calendar/MobileAgendaView";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

type PageProps = {
  params: Promise<{ spaceId: string }>;
  searchParams?: Promise<{
    month?: string;
    new?: string;
    editBlock?: string;
    repeat?: string;
    action?: string;
    density?: string;
    tour?: string;
    tourStep?: string;
  }>;
};

type CalendarActionResult = {
  googleSync?: GoogleSyncStatus;
};

export default async function CalendarPage({ params, searchParams }: PageProps) {
  const cookieStore = await cookies();
  const calendarWeekStart =
    cookieStore.get("cm_calendar_week_start")?.value === "monday"
      ? "monday"
      : "sunday";
  const calendarTimeFormat = resolveCalendarTimeFormat(
    cookieStore.get("cm_calendar_time_format")?.value,
  );
  const calendarTimeZone = resolveCalendarTimeZone(
    cookieStore.get("cm_time_zone")?.value,
  );
  const weekStartsOn: 0 | 1 = calendarWeekStart === "monday" ? 1 : 0;
  const userId = await requireUserId();
  const { spaceId } = await params;
  const search = (await searchParams) ?? {};
  const actualToday = new Date();
  const localTodayKey = dateKeyInTimeZone(actualToday, calendarTimeZone);
  const selectedMonth = search.month
    ? new Date(`${search.month}-01T00:00:00`)
    : new Date(`${localTodayKey}T00:00:00`);
  const now = Number.isNaN(selectedMonth.getTime()) ? new Date() : selectedMonth;
  const density = search.density === "compact" ? "compact" : "comfortable";
  const isCompact = density === "compact";
  const initialEventDate =
    search.new && /^\d{4}-\d{2}-\d{2}$/.test(search.new) ? search.new : null;
  const editBlockId = search.editBlock ?? null;
  const repeatEventId = search.repeat ?? null;
  const openAction = search.action ?? "";
  const autoOpenIdea = openAction === "idea";
  const autoOpenBlock = openAction === "block";
  const forceTourOpen = search.tour === "1";
  const forcedTourStepRaw = Number.parseInt(search.tourStep ?? "", 10);
  const forcedTourStep = Number.isFinite(forcedTourStepRaw) ? forcedTourStepRaw : 0;
  const space = await getCoupleSpaceForUser(spaceId, userId);
  if (!space) {
    redirect("/spaces/onboarding");
  }
  // Store space ID for use in server actions (avoids TypeScript narrowing issues)
  const spaceIdForActions = space.id;

  // Include the leading and trailing weeks of the month sheet, plus the
  // UTC offset at either edge of the viewer's time zone.
  const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), -7));
  const monthEnd = new Date(
    Date.UTC(now.getFullYear(), now.getMonth() + 1, 8, 23, 59, 59, 999),
  );
  const {
    events,
    blocks,
    ideas,
    upcomingEvents,
    ideaComments,
    eventComments,
    hasGoogleCalendar,
    googleAvailabilitySync,
    memberVisuals,
    prefillData,
  } = await loadCalendarPageData({
    spaceId: space.id,
    userId,
    monthStart,
    monthEnd,
    repeatEventId,
    actualToday,
  });

  const eventsByDay = buildEventsByDay(events, calendarTimeZone);

  async function handleCreate(formData: FormData): Promise<CalendarActionResult | void> {
    "use server";
    const currentUserId = await requireUserId();
    const parsed = parseEventFormData(formData);

    const event = await createEventForSpace(spaceIdForActions, currentUserId, {
      title: parsed.title,
      description: parsed.description,
      dateTimeStart: parsed.dateTimeStart,
      dateTimeEnd: parsed.dateTimeEnd,
      timeIsSet: parsed.timeIsSet,
      tags: parsed.tags,
      placeId: parsed.placeId,
      placeName: parsed.placeName,
      placeAddress: parsed.placeAddress,
      placeWebsite: parsed.placeWebsite,
      placeOpeningHours: parsed.placeOpeningHours,
      placePhotoUrls: parsed.placePhotoUrls,
      placeLat: parsed.placeLat,
      placeLng: parsed.placeLng,
      placeUrl: parsed.placeUrl,
    });
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);

    // Sync to Google Calendar if requested
    if (parsed.addToGoogleCalendar) {
      const syncResult = await createGoogleCalendarEvent(currentUserId, {
        id: event.id,
        title: event.title,
        description: event.description,
        dateTimeStart: event.dateTimeStart,
        dateTimeEnd: event.dateTimeEnd,
        timeIsSet: event.timeIsSet,
        placeName: event.placeName,
        placeAddress: event.placeAddress,
      });
      return {
        googleSync: {
          attempted: true,
          success: syncResult.success,
          message: syncResult.success
            ? undefined
            : syncResult.error ??
              "Event saved in Duet, but Google Calendar sync failed.",
        },
      };
    }

    return {
      googleSync: {
        attempted: false,
        success: true,
      },
    };
  }

  async function handleCreateBlock(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const title = formData.get("title")?.toString().trim() ?? "";
    const start = formData.get("start")?.toString();
    const end = formData.get("end")?.toString();
    const note = formData.get("note")?.toString().trim() ?? "";

    if (!title || !start || !end) {
      throw new Error("Title and start/end dates are required.");
    }

    const startAt = new Date(`${start}T00:00:00.000Z`);
    const endAt = new Date(`${end}T23:59:59.999Z`);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new Error("Invalid date range. Please try again.");
    }

    await createAvailabilityBlock(spaceIdForActions, currentUserId, {
      title,
      note: note || null,
      startAt,
      endAt,
    });
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);

    return;
  }

  async function handleUpdateBlock(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const blockId = formData.get("blockId")?.toString();
    const title = formData.get("title")?.toString().trim() ?? "";
    const start = formData.get("start")?.toString();
    const end = formData.get("end")?.toString();
    const note = formData.get("note")?.toString().trim() ?? "";

    if (!blockId || !title || !start || !end) {
      throw new Error("Title and start/end dates are required.");
    }

    const startAt = new Date(`${start}T00:00:00.000Z`);
    const endAt = new Date(`${end}T23:59:59.999Z`);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new Error("Invalid date range. Please try again.");
    }

    await updateAvailabilityBlock(blockId, currentUserId, {
      title,
      note: note || null,
      startAt,
      endAt,
    });

    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleDeleteBlock(blockId: string) {
    "use server";
    const currentUserId = await requireUserId();

    if (!blockId) {
      throw new Error("Missing availability block.");
    }

    await deleteAvailabilityBlock(blockId, currentUserId);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleCreateIdea(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const title = formData.get("title")?.toString().trim() ?? "";
    const description = formData.get("description")?.toString().trim() ?? "";
    const tags = normalizeTags(formData.get("tags"));
    const place = parsePlaceFields(formData);

    if (!title) {
      redirect(`/spaces/${spaceIdForActions}/calendar`);
    }

    await createIdeaForSpace(spaceIdForActions, currentUserId, {
      title,
      description: description || null,
      tags,
      ...place,
    });
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleScheduleIdea(formData: FormData): Promise<CalendarActionResult | void> {
    "use server";
    const currentUserId = await requireUserId();
    const ideaId = formData.get("ideaId")?.toString();
    const date = formData.get("date")?.toString();
    const rawTime = formData.get("time")?.toString() || "";
    const timeIsSet = rawTime.length > 0;
    const time = timeIsSet ? rawTime : "12:00";
    const addToGoogleCalendar = formData.get("addToGoogleCalendar") === "true";

    if (!ideaId || !date) {
      redirect(`/spaces/${spaceIdForActions}/calendar`);
    }

    const idea = await getIdeaForUser(ideaId, currentUserId);
    if (!idea) {
      redirect(`/spaces/${spaceIdForActions}/calendar`);
    }

    const offsetMinutes = parseOffsetMinutes(formData.get("timeZoneOffsetStart"));
    const dateTimeStart =
      parseLocalDateTime({ date, time, offsetMinutes }) ??
      new Date(`${date}T${time}`);
    if (Number.isNaN(dateTimeStart.getTime())) {
      redirect(`/spaces/${spaceIdForActions}/calendar`);
    }

    const event = await createEventForSpace(spaceIdForActions, currentUserId, {
      title: idea.title,
      description: idea.description,
      dateTimeStart,
      dateTimeEnd: null,
      timeIsSet,
      tags: normalizeTags(parseTags(idea.tags)),
      linkedIdeaId: idea.id,
      placeId: idea.placeId,
      placeName: idea.placeName,
      placeAddress: idea.placeAddress,
      placeWebsite: idea.placeWebsite ?? null,
      placeOpeningHours: Array.isArray(idea.placeOpeningHours)
        ? idea.placeOpeningHours.map((item) => `${item}`)
        : null,
      placePhotoUrls: Array.isArray(idea.placePhotoUrls)
        ? idea.placePhotoUrls.map((item) => `${item}`)
        : null,
      placeLat: idea.placeLat,
      placeLng: idea.placeLng,
      placeUrl: idea.placeUrl,
    });

    // Sync to Google Calendar if requested
    if (addToGoogleCalendar) {
      const syncResult = await createGoogleCalendarEvent(currentUserId, {
        id: event.id,
        title: event.title,
        description: event.description,
        dateTimeStart: event.dateTimeStart,
        dateTimeEnd: event.dateTimeEnd,
        timeIsSet: event.timeIsSet,
        placeName: event.placeName,
        placeAddress: event.placeAddress,
      });
      return {
        googleSync: {
          attempted: true,
          success: syncResult.success,
          message: syncResult.success
            ? undefined
            : syncResult.error ??
              "Event created in Duet, but Google Calendar sync failed.",
        },
      };
    }

    return {
      googleSync: {
        attempted: false,
        success: true,
      },
    };
  }

  async function handleIdeaComment(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const ideaId = formData.get("ideaId")?.toString();
    const content = formData.get("content")?.toString().trim() ?? "";

    if (!ideaId || !content) {
      return;
    }

    await createIdeaComment(ideaId, currentUserId, content);
  }

  async function handleDeleteIdea(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const ideaId = formData.get("ideaId")?.toString();
    if (!ideaId) {
      return;
    }
    await deleteIdea(ideaId, currentUserId);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleUpdateIdea(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const ideaId = formData.get("ideaId")?.toString();
    const title = formData.get("title")?.toString().trim() ?? "";
    const description = formData.get("description")?.toString().trim() ?? "";
    const tags = normalizeTags(formData.get("tags"));
    const place = parsePlaceFields(formData);

    if (!ideaId || !title) {
      return;
    }

    await updateIdea(ideaId, currentUserId, {
      title,
      description: description || null,
      tags,
      ...place,
    });

    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleDeleteEvent(
    formData: FormData,
  ): Promise<CalendarActionResult | void> {
    "use server";
    const currentUserId = await requireUserId();
    const eventId = formData.get("eventId")?.toString();
    if (!eventId) {
      return;
    }

    const googleDeleteContext = await getGoogleEventDeleteContext(eventId);
    await deleteEvent(eventId, currentUserId);
    const googleDeleteResult = await cancelGoogleCalendarEvent(googleDeleteContext);

    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);

    if (googleDeleteResult.code === "NOT_SYNCED") {
      return {
        googleSync: {
          attempted: false,
          success: true,
        },
      };
    }

    return {
      googleSync: {
        attempted: true,
        success: googleDeleteResult.success,
        message: googleDeleteResult.success
          ? undefined
          : googleDeleteResult.error ??
            "Deleted in Duet, but failed to cancel Google Calendar event.",
        info: googleDeleteResult.recovered
          ? "Linked Google event was already missing. Local sync link was cleaned up."
          : undefined,
      },
    };
  }

  const monthDays = getMonthGrid(now, weekStartsOn);
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const agendaTodayKey = dateKeyInTimeZone(actualToday, calendarTimeZone);
  const today = new Date(`${agendaTodayKey}T00:00:00`);
  const dayLabels = calendarWeekStart === "monday"
    ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const monthParam = (date: Date) =>
    `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}`;
  const buildCalendarHref = (monthValue: string, extra?: Record<string, string>) => {
    const params = new URLSearchParams();
    params.set("month", monthValue);
    if (density === "compact") {
      params.set("density", "compact");
    }
    if (extra) {
      Object.entries(extra).forEach(([key, value]) => {
        params.set(key, value);
      });
    }
    return `/spaces/${space.id}/calendar?${params.toString()}`;
  };

  const blocksByDay = buildBlocksByDay(blocks, calendarTimeZone);
  const { ideaCommentCounts, ideaCommentsByIdea } = buildIdeaCommentAggregates(
    ideaComments,
  );
  const eventCommentCounts = buildEventCommentCounts(eventComments);
  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  const ideasForPlanning = ideas.map((idea) => ({
    id: idea.id,
    title: idea.title,
    description: idea.description,
    tags: parseTags(idea.tags),
    createdAt: idea.createdAt,
    createdBy: {
      name: idea.createdBy.name,
      email: idea.createdBy.email,
    },
    createdByUserId: idea.createdByUserId,
    placeId: idea.placeId,
    placeName: idea.placeName,
    placeAddress: idea.placeAddress,
    placeLat: idea.placeLat,
    placeLng: idea.placeLng,
    placeUrl: idea.placeUrl,
    placeWebsite: idea.placeWebsite ?? null,
    placeOpeningHours: Array.isArray(idea.placeOpeningHours)
      ? idea.placeOpeningHours.map((item) => `${item}`)
      : null,
    placePhotoUrls: Array.isArray(idea.placePhotoUrls)
      ? idea.placePhotoUrls.map((item) => `${item}`)
      : null,
  }));

  const editBlock = editBlockId
    ? blocks.manual.find((block) => block.id === editBlockId)
    : null;

  const formatDateInput = (date: Date) => utcDateKey(date);

  const firstPlan = upcomingEvents[0];
  const planId = firstPlan?.id;
  const reactions = planId ? await listEventReactions(planId) : [];
  const confirmations = reactions.filter(r => r.emoji === "✅");
  const partner = confirmations.find(r => r.userId !== userId);
  const firstName = (id: string) => memberVisuals[id]?.displayName.split(" ")[0] ?? "Partner";
  const latest = eventComments.filter(c => c.parentId === planId).at(-1);
  const placePhoto = (value: unknown) => Array.isArray(value)
    ? value.find((url): url is string => typeof url === "string" && /^https?:\/\//i.test(url)) ?? null
    : null;

  async function confirmPlan() {
    "use server";
    if (!planId) throw new Error("No upcoming plan");
    const result = await toggleEventReaction(planId, await requireUserId(), "✅");
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
    return !result.removed;
  }

  async function suggestTime(date: string, time: string) {
    "use server";
    const author = await requireUserId();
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
    const saved = await createEventComment(planId, author, body);
    if (!saved) throw new Error("Could not post suggestion");
    revalidatePath(`/events/${planId}`);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
    return body;
  }

  const plans = upcomingEvents.map(event => {
    const date = dateKeyInTimeZone(event.dateTimeStart, calendarTimeZone);
    const day = date === localTodayKey ? "Today" : date === shiftDateKey(localTodayKey, 1) ? "Tomorrow"
      : event.dateTimeStart.toLocaleDateString("en-US", { timeZone: calendarTimeZone, weekday: "short", month: "short", day: "numeric" });
    const comment = event.id === planId ? latest : undefined;
    const author = comment?.authorUserId ?? event.createdByUserId;
    return {
      id: event.id, title: event.title, placeId: event.placeId, placeName: event.placeName,
      coverUrl: event.photos?.[0]?.storageUrl ?? null,
      fallbackCoverUrl: placePhoto(event.placePhotoUrls),
      href: `/events/${event.id}`, name: firstName(author), mine: author === userId,
      note: comment?.body, date,
      label: event.timeIsSet ? day + " · " + formatEventTime(event.dateTimeStart, calendarTimeFormat, calendarTimeZone) : day,
    };
  });
  const suggestions = ideasForPlanning.map(idea => ({
    id: idea.id, title: idea.title, placeId: idea.placeId, placeName: idea.placeName,
    coverUrl: null, fallbackCoverUrl: placePhoto(idea.placePhotoUrls),
    href: `/spaces/${space.id}/ideas/${idea.id}`,
    name: firstName(idea.createdByUserId), mine: idea.createdByUserId === userId,
    note: idea.description,
  })).sort((a, b) => Number(a.mine) - Number(b.mine));

  // Build serialized agenda data for mobile view
  const todayStart = actualToday;
  const agendaDays = (() => {
    const dayMap = new Map<string, { events: typeof events; blocks: ReturnType<typeof blocksByDay.get> }>();

    for (const day of monthDays) {
      const key = dateKey(day.date);
      const dayEvents = eventsByDay.get(key) ?? [];
      const dayBlocks = blocksByDay.get(key) ?? [];
      if (dayEvents.length > 0 || dayBlocks.length > 0) {
        dayMap.set(key, { events: dayEvents, blocks: dayBlocks });
      }
    }

    return Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, data]) => ({
        dateKey: key,
        events: (data.events ?? []).map((event) => ({
          id: event.id,
          title: event.title,
          coverUrl: event.photos?.[0]?.storageUrl ?? null,
          fallbackCoverUrl: placePhoto(event.placePhotoUrls),
          placeId: event.placeId,
          dateTimeStartIso: event.dateTimeStart.toISOString(),
          dateTimeEndIso: event.dateTimeEnd?.toISOString() ?? null,
          timeIsSet: event.timeIsSet,
          placeName: event.placeName,
          isPast: (event.dateTimeEnd ?? event.dateTimeStart) < todayStart,
        })),
        blocks: (data.blocks ?? []).map((block) => {
          const createdByUserId = block.createdByUserId || "external";
          const visual = memberVisuals[createdByUserId];
          return {
            id: block.id,
            title: block.title,
            startAtIso: block.startAt.toISOString(),
            endAtIso: block.endAt.toISOString(),
            creatorName: visual?.displayName ?? block.createdBy.name ?? block.createdBy.email,
            source: block.source,
            editHref:
              block.source === "GOOGLE"
                ? null
                : buildCalendarHref(monthParam(now), { editBlock: block.id }),
            accentColor: visual?.accent.accent ?? "var(--color-secondary)",
            accentSoft: visual?.accent.accentSoft ?? "var(--color-secondary-soft)",
            accentText: visual?.accent.accentText ?? "var(--idea-new-text)",
          };
        }),
      }));
  })();
  const emptyMonth = !agendaDays.some(day => day.dateKey.startsWith(monthParam(now)));

  return (
    <>
      <CalendarTimeZoneSync serverTimeZone={calendarTimeZone} />
      <GoogleCalendarAutoSync
        {...googleAvailabilitySync}
        settingsHref={`/spaces/${space.id}/settings`}
      />
      <ResponsiveContent>
        <MobileHome spaceId={space.id} today={localTodayKey} plans={plans} ideas={suggestions}
          autoOpenIdea={autoOpenIdea} onCreateIdea={handleCreateIdea} mapsApiKey={mapsApiKey}
          confirmed={confirmations.some(r => r.userId === userId)}
          partnerIn={partner ? firstName(partner.userId) : undefined}
          onConfirm={confirmPlan} onSuggest={suggestTime}>
          <MobileAgendaView days={agendaDays} today={localTodayKey}
            title={formatMonthTitle(now)} month={monthParam(now)}
            grid={monthDays.map(day => dateKey(day.date))} labels={dayLabels}
            featuredDate={plans[0]?.date} timeFormat={calendarTimeFormat} timeZone={calendarTimeZone} />
        </MobileHome>
      </ResponsiveContent>
      <section className="surface hidden overflow-hidden md:block p-4 md:p-5 xl:p-6">
        {/* One-row header: create actions · month nav · view tools. The old
            version stacked kicker + helper + two mini-rows into a ~110px band. */}
        <div className="grid items-center gap-4 xl:grid-cols-[1fr_auto_1fr]">
          <CalendarAddControls
            key={`add-controls-${initialEventDate ?? "none"}-${repeatEventId ?? "none"}-${openAction || "none"}`}
            onCreateEvent={handleCreate}
            onCreateBlock={handleCreateBlock}
            initialEventDate={initialEventDate}
            prefillData={prefillData}
            autoOpenBlock={autoOpenBlock}
            hasGoogleCalendar={hasGoogleCalendar}
            mapsApiKey={mapsApiKey}
          />
          {/* On mobile the month nav lives inside the agenda's month strip. */}
          <div className="hidden items-center gap-1 md:flex xl:justify-self-center">
            <Link
              aria-label="Previous month"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-white hover:text-[var(--text-primary)] hover:shadow-[var(--shadow-sm)]"
              href={buildCalendarHref(monthParam(prevMonth))}
            >
              <ChevronLeft className="h-5 w-5" />
            </Link>
            <h2 className="min-w-[220px] whitespace-nowrap px-2 text-center text-2xl font-semibold tracking-[-0.02em] text-[var(--text-primary)] font-[var(--font-display)]">
              {formatMonthTitle(now)}
            </h2>
            <Link
              aria-label="Next month"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-white hover:text-[var(--text-primary)] hover:shadow-[var(--shadow-sm)]"
              href={buildCalendarHref(monthParam(nextMonth))}
            >
              <ChevronRight className="h-5 w-5" />
            </Link>
            <Link
              className="pill-button button-hover ml-2 px-3 py-1.5 text-xs"
              href={buildCalendarHref(monthParam(today))}
            >
              Today
            </Link>
          </div>
          <div className="hidden flex-wrap items-center gap-2 md:flex xl:justify-self-end">
            <div className="flex items-center gap-0.5 rounded-full border border-[var(--panel-border)] bg-white/80 p-0.5 text-xs font-medium">
              <Link
                className={`rounded-full px-3 py-1.5 transition ${isCompact ? "bg-[var(--action-primary)] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                href={buildCalendarHref(monthParam(now), { density: "compact" })}
              >
                Compact
              </Link>
              <Link
                className={`rounded-full px-3 py-1.5 transition ${!isCompact ? "bg-[var(--action-primary)] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                href={buildCalendarHref(monthParam(now), { density: "comfortable" })}
              >
                Comfortable
              </Link>
            </div>
            <a
              aria-label="Export to calendar app"
              className="pill-button button-hover flex h-9 w-9 items-center justify-center !p-0"
              href={`/api/spaces/${space.id}/calendar.ics`}
              download
              title="Export to calendar app"
            >
              <Download className="h-4 w-4" />
            </a>
          </div>
        </div>
        {/* Legend - desktop only */}
        <div
          className="mt-4 hidden flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-[var(--panel-border)] bg-white/55 px-3 py-2 text-xs text-[var(--text-secondary)] md:flex"
          aria-label="Calendar legend"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Your plans
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--calendar-memory-dot)]" />
            Memories
          </span>
          <span aria-hidden="true" className="h-4 w-px bg-[var(--panel-border)]" />
          <span className="font-semibold text-[var(--text-tertiary)]">
            Busy by
          </span>
          {Object.entries(memberVisuals).map(([memberId, visual]) => (
            <span key={memberId} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: visual.accent.accent }}
              />
              {visual.displayName}
            </span>
          ))}
          <span aria-hidden="true" className="h-4 w-px bg-[var(--panel-border)]" />
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3.5 w-6 rounded-md bg-[var(--surface-50)]" />
            Manual
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-3.5 w-6 rounded-md border border-dashed border-[var(--border-medium)] bg-[var(--surface-50)]"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(135deg, transparent 0, transparent 3px, rgba(255,255,255,0.9) 3px, rgba(255,255,255,0.9) 5px)",
              }}
            />
            Google
          </span>
        </div>

        {/* Desktop month grid */}
        <div className="mt-4 hidden grid-cols-7 gap-1.5 border-b border-[var(--panel-border)] pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] md:grid">
          {dayLabels.map((day) => (
            <div
              key={day}
              className="px-1 py-1 text-center"
            >
              <span className="sm:hidden">{day[0]}</span>
              <span className="hidden sm:inline">{day}</span>
            </div>
          ))}
        </div>
        <div className="mt-2 hidden grid-cols-7 gap-1.5 md:grid">
          {monthDays.map((day) => {
            const key = dateKey(day.date);
            const dayEvents = eventsByDay.get(key) ?? [];
            const dayBlocks = blocksByDay.get(key) ?? [];
            const todayKey = dateKey(today);
            const isToday = dateKey(day.date) === todayKey;
            const isPast =
              day.date <
              new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const isWeekend = day.date.getDay() === 0 || day.date.getDay() === 6;

            return (
              <DayCell
                key={key}
                date={day.date}
                isCurrentMonth={day.isCurrentMonth}
                isToday={isToday}
                isPast={isPast}
                isWeekend={isWeekend}
                isCompact={isCompact}
                isSixWeekMonth={monthDays.length === 42}
                events={dayEvents}
                blocks={dayBlocks}
                timeFormat={calendarTimeFormat}
                timeZone={calendarTimeZone}
                addEventHref={buildCalendarHref(monthParam(now), { new: key })}
                currentUserId={userId}
                memberVisuals={memberVisuals}
                referenceNow={today}
                buildBlockEditHref={(blockId) =>
                  buildCalendarHref(monthParam(now), { editBlock: blockId })
                }
              />
            );
          })}
        </div>
        {emptyMonth ? (
          <div className="mt-6 hidden md:block">
            <CalendarEmptyState
              actionHref={buildCalendarHref(monthParam(now), { new: dateKey(now) })}
            />
          </div>
        ) : null}
      </section>
      <ResponsiveContent desktop={
      <PlanningSection
        ideaCount={ideasForPlanning.length}
        planCount={upcomingEvents.length}
      >
          <div className="flex flex-col gap-8">
            <UpcomingPlansColumn
              plans={upcomingEvents.map((event) => ({
                id: event.id,
                title: event.title,
                description: event.description,
                dateTimeStart: event.dateTimeStart,
                dateTimeEnd: event.dateTimeEnd,
                timeIsSet: event.timeIsSet,
                createdBy: event.createdBy
                  ? {
                      name:
                        memberVisuals[event.createdByUserId]?.displayName ??
                        event.createdBy.name,
                      email: event.createdBy.email,
                    }
                  : undefined,
                placeName: event.placeName,
                placeId: event.placeId,
                coverUrl: event.photos?.[0]?.storageUrl ?? null,
                placePhotoUrl: Array.isArray(event.placePhotoUrls)
                  ? event.placePhotoUrls.find(
                      (item): item is string =>
                        typeof item === "string" && /^https?:\/\//i.test(item.trim()),
                    )
                  : null,
              }))}
              commentCounts={eventCommentCounts}
              newEventHref={buildCalendarHref(monthParam(today), { new: formatDateInput(today) })}
              timeFormat={calendarTimeFormat}
              mapsApiKey={mapsApiKey}
              onDeleteEvent={handleDeleteEvent}
            />
            <IdeasColumn
              key={autoOpenIdea ? "ideas-auto-open" : "ideas-default"}
              ideas={ideasForPlanning}
              spaceId={space.id}
              commentCounts={ideaCommentCounts}
              commentsByIdea={ideaCommentsByIdea}
              currentUserId={userId}
              memberVisuals={memberVisuals}
              mapsApiKey={mapsApiKey}
              hasGoogleCalendar={hasGoogleCalendar}
              onCreateIdea={handleCreateIdea}
              onScheduleIdea={handleScheduleIdea}
              onAddComment={handleIdeaComment}
              onDeleteIdea={handleDeleteIdea}
              onEditIdea={handleUpdateIdea}
              autoOpen={autoOpenIdea}
            />
          </div>
      </PlanningSection>
      } />
      <AvailabilityBlockModal
        isOpen={Boolean(editBlock)}
        onCloseHref={buildCalendarHref(monthParam(now))}
        onSubmit={handleUpdateBlock}
        onDelete={handleDeleteBlock}
        block={
          editBlock
            ? {
                id: editBlock.id,
                title: editBlock.title,
                note: editBlock.note,
                startDate: formatDateInput(editBlock.startAt),
                endDate: formatDateInput(editBlock.endAt),
                canEdit: editBlock.createdByUserId === userId,
                createdByName:
                  memberVisuals[editBlock.createdByUserId]?.displayName ??
                  editBlock.createdBy.name ??
                  editBlock.createdBy.email,
              }
            : null
        }
      />
      <OnboardingTour
        key={`onboarding-tour-${forceTourOpen ? "forced" : "auto"}-${forcedTourStep}`}
        spaceId={space.id}
        forceOpen={forceTourOpen}
        initialStep={forcedTourStep}
        autoOpen={events.length === 0 && ideas.length === 0}
      />
    </>
  );
}


