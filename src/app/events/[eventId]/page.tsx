import Link from "next/link";
import type { GoogleSyncStatus } from "@/lib/google-sync";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import {
  createEventComment,
  listEventReactions,
  toggleEventReaction,
  createEventPhotoFromFile,
  deleteEvent,
  deleteEventPhoto,
  moveMemoryToIdeas,
  setEventPhotoAsCover,
  updateEvent,
  updateEventRating,
} from "@/lib/events";
import {
  cancelGoogleCalendarEvent,
  getGoogleEventDeleteContext,
  updateGoogleCalendarEvent,
} from "@/lib/integrations/google/events";
import { deleteNote } from "@/lib/notes";
import { requireUserId } from "@/lib/current-user";
import { parseTags } from "@/lib/tags";
import { sanitizeHttpUrl } from "@/lib/parsers";
import { CREATOR_ACCENTS, getAvatarGradient } from "@/lib/creator-colors";
import { getInitials } from "@/lib/formatters";
import { resolveCalendarTimeFormat } from "@/lib/calendar";
import { parseEventFormData } from "@/lib/event-form";

import { loadEventBaseData, loadEventDetailData } from "./page-data";
import EventComments from "./event-comments";
import EventEditModal from "./event-edit-modal";
import EventRating from "./event-rating";
import HeartRating from "@/components/ui/HeartRating";
import ConfirmForm from "@/components/ConfirmForm";
import EventPhotoGallery from "@/components/events/EventPhotoGallery";
import { isDemoUser } from "@/lib/demo/guard";
import PlacePhotoStrip from "@/components/events/PlacePhotoStrip";
import LocalTime from "@/components/time/LocalTime";
import { ArrowLeft, Ellipsis, MapPin, MessageCirclePlus } from "lucide-react";
import ReactionButton from "@/components/mobile/ReactionButton";
import StoryCover from "@/components/mobile/StoryCover";
import { Initial } from "@/components/mobile/StoryMeta";
import ResponsiveContent from "@/components/mobile/ResponsiveContent";
import BottomTabBar from "@/components/mobile/BottomTabBar";

const PencilIcon = () => (
  <svg
    aria-hidden="true"
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
  >
    <path
      d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5Z"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 5l5 5" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const TrashIcon = () => (
  <svg
    aria-hidden="true"
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
  >
    <path d="M3 6h18" strokeWidth="1.5" strokeLinecap="round" />
    <path
      d="M8 6V4h8v2M6 6l1 14h10l1-14"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M10 11v6M14 11v6" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const RepeatIcon = () => (
  <svg
    aria-hidden="true"
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
  >
    <path
      d="M17 1l4 4-4 4"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M3 11V9a4 4 0 0 1 4-4h14"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M7 23l-4-4 4-4"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M21 13v2a4 4 0 0 1-4 4H3"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams?: Promise<{ note?: string; edit?: string; from?: string; spaceId?: string }>;
};

type EventActionResult = {
  googleSync?: GoogleSyncStatus;
};

function isSameCalendarDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function isEventInPast(event: { dateTimeStart: Date; dateTimeEnd: Date | null }) {
  const end = event.dateTimeEnd ?? event.dateTimeStart;
  return end < new Date();
}

export default async function EventPage({ params, searchParams }: PageProps) {
  const cookieStore = await cookies();
  const calendarTimeFormat = resolveCalendarTimeFormat(
    cookieStore.get("cm_calendar_time_format")?.value,
  );
  const userId = await requireUserId();
  const { eventId } = await params;
  const search = (await searchParams) ?? {};
  const isEditing = search.edit === "1";
  const [event, currentUser] = await loadEventBaseData(eventId, userId);

  if (!event) {
    notFound();
  }
  if (!currentUser) {
    redirect("/login");
  }
  const {
    currentUserRating,
    allRatings,
    comments,
    creator,
    googleSyncStatus,
    members,
    memberVisuals,
    photos,
  } =
    await loadEventDetailData({
      eventId,
      userId,
      coupleSpaceId: event.coupleSpaceId,
      createdByUserId: event.createdByUserId,
    });
  // Store event ID for use in server actions (avoids TypeScript narrowing issues)
  const eventIdForActions = event.id;
  const spaceIdForActions = event.coupleSpaceId;
  const isFromActivity = search.from === "activity";
  const isFromMemories = search.from === "memories";
  const backHref = isFromActivity
    ? `/spaces/${event.coupleSpaceId}/activity`
    : isFromMemories
      ? `/spaces/${event.coupleSpaceId}/memories`
      : `/spaces/${event.coupleSpaceId}/calendar`;
  const backLabel = isFromActivity
    ? "Back to activity"
    : isFromMemories
      ? "Back to memories"
      : "Back to calendar";

  async function handleUpdate(formData: FormData): Promise<EventActionResult | void> {
    "use server";
    const currentUserId = await requireUserId();
    const parsed = parseEventFormData(formData);

    const event = await updateEvent(eventIdForActions, currentUserId, {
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
    const googleSyncResult = await updateGoogleCalendarEvent(event.id, {
      id: event.id,
      title: event.title,
      description: event.description,
      dateTimeStart: event.dateTimeStart,
      dateTimeEnd: event.dateTimeEnd,
      timeIsSet: event.timeIsSet,
      placeName: event.placeName,
      placeAddress: event.placeAddress,
    });

    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
    if (googleSyncResult.code === "NOT_SYNCED") {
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
        success: googleSyncResult.success,
        message: googleSyncResult.success
          ? undefined
          : googleSyncResult.error ??
            "Updated in Duet, but failed to sync changes to Google Calendar.",
        info: googleSyncResult.recovered
          ? "Google event link was stale. The invite was recreated."
          : undefined,
      },
    };
  }

  async function runDeleteWithGoogleSync(): Promise<EventActionResult> {
    "use server";
    const googleDeleteContext = await getGoogleEventDeleteContext(eventIdForActions);
    const currentUserId = await requireUserId();
    await deleteEvent(eventIdForActions, currentUserId);
    const googleDeleteResult = await cancelGoogleCalendarEvent(googleDeleteContext);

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

  async function handleDeleteFromModal(): Promise<EventActionResult> {
    "use server";
    return runDeleteWithGoogleSync();
  }

  async function handleDeleteFromHeader(): Promise<void> {
    "use server";
    await runDeleteWithGoogleSync();
    redirect(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleMoveMemoryToIdeas(): Promise<void> {
    "use server";
    const googleDeleteContext = await getGoogleEventDeleteContext(eventIdForActions);
    const currentUserId = await requireUserId();
    const result = await moveMemoryToIdeas(eventIdForActions, currentUserId);
    await cancelGoogleCalendarEvent(googleDeleteContext);

    revalidatePath(`/spaces/${result.coupleSpaceId}/calendar`);
    revalidatePath(`/spaces/${result.coupleSpaceId}/memories`);
    revalidatePath(`/spaces/${result.coupleSpaceId}/activity`);
    revalidatePath(`/spaces/${result.coupleSpaceId}/ideas/${result.ideaId}`);
    redirect(`/spaces/${result.coupleSpaceId}/ideas/${result.ideaId}`);
  }

  async function handleComment(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const content = formData.get("content")?.toString().trim() ?? "";
    if (!content) {
      return;
    }
    await createEventComment(eventIdForActions, currentUserId, content);
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleDeleteComment(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const commentId = formData.get("commentId")?.toString();
    if (!commentId) {
      return;
    }
    await deleteNote(commentId, currentUserId);
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleRate(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const rating = Number(formData.get("rating"));
    if (!rating || rating < 1 || rating > 5) {
      return;
    }
    await updateEventRating(eventIdForActions, currentUserId, rating);
    revalidatePath(`/events/${eventIdForActions}`);
  }

  async function handleUploadPhoto(formData: FormData) {
    "use server";
    try {
      const currentUserId = await requireUserId();
      if (await isDemoUser(currentUserId)) {
        return {
          success: false as const,
          error: "Photo upload is disabled in the demo.",
        };
      }
      const file = formData.get("photo");
      if (!(file instanceof File)) {
        return { success: false as const, error: "Select an image first." };
      }
      const photo = await createEventPhotoFromFile(
        eventIdForActions,
        currentUserId,
        file,
      );
      revalidatePath(`/events/${eventIdForActions}`);
      revalidatePath(`/spaces/${spaceIdForActions}/memories`);

      return {
        success: true as const,
        data: {
          id: photo.id,
          storageUrl: photo.storageUrl,
          createdAtIso: photo.createdAt.toISOString(),
        },
      };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof Error ? error.message : "Failed to upload photo.",
      };
    }
  }

  async function handleDeletePhoto(input: { photoId: string }) {
    "use server";
    const currentUserId = await requireUserId();
    await deleteEventPhoto(input.photoId, currentUserId);
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
  }

  async function handleSetPhotoAsCover(input: { photoId: string }) {
    "use server";
    const currentUserId = await requireUserId();
    await setEventPhotoAsCover(input.photoId, currentUserId);
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
  }

  const tags = parseTags(event.tags);
  const tagsValue = tags.join(", ");
  const isPast = isEventInPast(event);
  const reactions = await listEventReactions(event.id);
  const confirmedBy = reactions.filter(r => r.emoji === "✅").map(r =>
    r.userId === userId ? "You" : memberVisuals[r.userId]?.displayName ?? "Partner");

  async function toggleFavorite() {
    "use server";
    const result = await toggleEventReaction(eventIdForActions, await requireUserId(), "❤️");
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
    return !result.removed;
  }
  const creatorVisual = memberVisuals[event.createdByUserId];
  const creatorName = creatorVisual?.displayName || creator?.name || creator?.email || "Unknown";
  const creatorInitials =
    creatorVisual?.initials || getInitials(creator?.name ?? null, creator?.email ?? creatorName);
  const ratingsByUserId = new Map(allRatings.map((rating) => [rating.userId, rating.value]));
  const partnerMembers = members.filter((member) => member.userId !== userId);
  const statusLabel = isPast ? "Past" : "Upcoming";
  const mapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const cloudinaryCloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const cloudinaryUploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  const isDemo = await isDemoUser(userId);
  const hasPlace = Boolean(event.placeName || event.placeAddress);
  const placeLink =
    sanitizeHttpUrl(event.placeUrl) ||
    (event.placeId
      ? `https://www.google.com/maps/place/?q=place_id:${event.placeId}`
      : null);
  const placeWebsite = sanitizeHttpUrl(event.placeWebsite);
  const placeOpeningHours = Array.isArray(event.placeOpeningHours)
    ? (event.placeOpeningHours as string[])
    : null;
  const placePhotoUrls = Array.isArray(event.placePhotoUrls)
    ? (event.placePhotoUrls as string[])
    : null;
  const todayName = new Date().toLocaleDateString("en-US", { weekday: "long" });
  const todayHours =
    placeOpeningHours?.find((line) =>
      line.toLowerCase().startsWith(todayName.toLowerCase()),
    ) ?? null;
  const spansMultipleDays = Boolean(
    event.dateTimeEnd && !isSameCalendarDay(event.dateTimeStart, event.dateTimeEnd),
  );
  const staticMapUrl =
    mapsKey && event.placeLat && event.placeLng
      ? `https://maps.googleapis.com/maps/api/staticmap?center=${event.placeLat},${event.placeLng}&zoom=14&size=700x320&markers=color:0xdb2777%7C${event.placeLat},${event.placeLng}&key=${mapsKey}`
      : null;
  const renderEventTime = () =>
    event.timeIsSet ? (
      <>
        <LocalTime
          options={{ hour: "numeric", minute: "2-digit" }}
          timeFormat={calendarTimeFormat}
          value={event.dateTimeStart}
        />
        {event.dateTimeEnd ? (
          <>
            <span> - </span>
            <LocalTime
              options={{ hour: "numeric", minute: "2-digit" }}
              timeFormat={calendarTimeFormat}
              value={event.dateTimeEnd}
            />
          </>
        ) : null}
      </>
    ) : (
      spansMultipleDays ? "All day" : "Anytime"
    );

  const renderEventDateSummary = () => {
    const compactOptions = {
      month: "short",
      day: "numeric",
      year: "numeric",
    } as const;
    const fullOptions = {
      weekday: "short",
      month: "long",
      day: "numeric",
      year: "numeric",
    } as const;

    if (spansMultipleDays && event.dateTimeEnd) {
      return (
        <>
          <span className="sm:hidden">
            <LocalTime options={compactOptions} value={event.dateTimeStart} />
            <span> – </span>
            <LocalTime options={compactOptions} value={event.dateTimeEnd} />
          </span>
          <span className="hidden sm:inline">
            <LocalTime options={fullOptions} value={event.dateTimeStart} />
            <span> – </span>
            <LocalTime options={fullOptions} value={event.dateTimeEnd} />
          </span>
        </>
      );
    }

    return (
      <>
        <LocalTime
          className="sm:hidden"
          options={compactOptions}
          value={event.dateTimeStart}
        />
        <LocalTime
          className="hidden sm:inline"
          options={fullOptions}
          value={event.dateTimeStart}
        />
      </>
    );
  };

  const eventActions = (
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:justify-end">
            {isPast ? (
              <ConfirmForm
                action={handleMoveMemoryToIdeas}
                title="Move memory to ideas?"
                message="This removes the memory from the calendar. Its comments will move with the idea, but photos and ratings will be removed."
                confirmLabel="Move to ideas"
                variant="warning"
              >
                <button
                  className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-4 text-sm font-medium text-amber-800 shadow-[var(--shadow-sm)] transition hover:border-amber-300 hover:bg-amber-100"
                  type="submit"
                >
                  Move to ideas
                </button>
              </ConfirmForm>
            ) : null}
            {isPast ? (
              <Link
                className="hidden md:inline-flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 bg-white/90 text-rose-600 shadow-[var(--shadow-sm)] transition hover:border-rose-300 hover:bg-rose-50"
                href={`/spaces/${event.coupleSpaceId}/calendar?repeat=${event.id}`}
                title="Do this again"
                aria-label="Do this again"
              >
                <RepeatIcon />
              </Link>
            ) : null}
            <Link
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--panel-border)] bg-white/90 text-[var(--text-primary)] shadow-[var(--shadow-sm)] transition hover:border-slate-300 hover:bg-white"
              href={`/events/${event.id}?edit=1`}
              title="Edit event"
              aria-label="Edit event"
            >
              <PencilIcon />
            </Link>
            <ConfirmForm action={handleDeleteFromHeader} message="Delete this event?">
              <button
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-red-200 bg-white/90 text-red-600 shadow-[var(--shadow-sm)] transition hover:border-red-300 hover:bg-red-50"
                type="submit"
                title="Delete event"
                aria-label="Delete event"
              >
                <TrashIcon />
              </button>
            </ConfirmForm>
          </div>
  );

  const note = comments.filter(comment => comment.createdAt >= event.dateTimeStart).at(-1);
  const narratorId = note?.authorUserId ?? event.createdByUserId;
  const narrator = memberVisuals[narratorId]?.displayName.split(" ")[0] ?? creatorName;
  return (
    <div className={`min-h-screen page-enter ${isPast ? "max-md:bg-[#fffcf8]" : ""}`}>
      {isPast && <ResponsiveContent>
        <header className="mx-auto max-w-lg text-[#332822]">
          <div className="relative">
            <StoryCover title={event.title} coverUrl={photos[0]?.storageUrl ?? null}
              placeId={event.placeId} fallbackCoverUrl={placePhotoUrls?.[0] ?? null}
              sizeClass="aspect-[1.13] min-h-72">
              <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                <h1 className="duet-serif line-clamp-3 text-[34px] leading-[1.07] [overflow-wrap:anywhere]">{event.title}</h1>
                {event.placeName && <div className="mt-2 flex items-center gap-1 text-sm font-semibold">
                  <MapPin size={15} /><span className="truncate">{event.placeName}</span>
                </div>}
              </div>
            </StoryCover>
            <div className="absolute inset-x-4 top-[max(16px,env(safe-area-inset-top))] flex items-start justify-between">
              <Link href={backHref} aria-label={backLabel} className="grid size-11 place-items-center rounded-full bg-black/45 text-white">
                <ArrowLeft size={20} />
              </Link>
              <div className="relative ml-auto mr-2 size-11 [&_button]:inset-0">
                <ReactionButton favorite active={reactions.some(r => r.userId === userId && r.emoji === "❤️")} onToggle={toggleFavorite} />
              </div>
              <details>
                <summary aria-label="Memory options" className="grid size-11 cursor-pointer list-none place-items-center rounded-full bg-black/45 text-white">
                  <Ellipsis size={22} />
                </summary>
                <div className="absolute right-0 top-12 max-w-full rounded-2xl bg-white p-2 shadow-lg">
                  {eventActions}
                </div>
              </details>
            </div>
          </div>
          <div className="mx-4 border-b border-[#eddfd5] pt-5">
            <div className="mb-3 flex items-center gap-2 text-[13px]">
              <Initial name={narrator} mine={narratorId === userId} />
              <strong className="max-w-[42%] truncate">{narratorId === userId ? "You" : narrator}</strong> ·
              <LocalTime value={event.dateTimeStart.toISOString()} options={{ month: "short", day: "numeric", year: "numeric" }} />
            </div>
            <p className="duet-serif line-clamp-5 text-[23px] leading-tight [overflow-wrap:anywhere]">
              {note ? "“" + note.body + "”" : event.description || "What do you remember most?"}
            </p>
            <Link href={`/events/${event.id}?from=${isFromActivity ? "activity" : isFromMemories ? "memories" : "calendar"}&note=1#event-comments`}
              className="mb-2 mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#ab2840]">
              <MessageCirclePlus size={17} />Add your side
            </Link>
          </div>
        </header>
      </ResponsiveContent>}
      <header className={`${isPast ? "hidden md:block" : ""} border-b border-rose-200/50 bg-[linear-gradient(175deg,rgba(255,255,255,0.92),rgba(255,236,244,0.75))] backdrop-blur-xl`}>
        <div className="mx-auto grid w-full max-w-[1180px] gap-4 px-4 py-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:px-6 md:py-7">
          <div className="max-w-4xl">
            <Link
              href={backHref}
              className="inline-flex min-h-8 items-center text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)] transition hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
            >
              <span aria-hidden="true" className="mr-1.5 text-base leading-none">←</span>
              {backLabel}
            </Link>
            <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-[var(--text-primary)] font-[var(--font-display)] md:text-3xl break-words">
              {event.title}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {renderEventDateSummary()}
              <span> · </span>
              {renderEventTime()}
            </p>
          </div>
          {eventActions}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-4 py-4 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-6 md:py-8 md:pb-8">
        <section className="event-details-card rounded-2xl p-6 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-[var(--text-primary)] font-[var(--font-display)]">
              Details
            </h3>
            {googleSyncStatus?.synced ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Google synced
              </span>
            ) : null}
          </div>

          <div className="mt-4 flex flex-col gap-1.5">
            <div className="event-details-row">
              <span className="event-details-label">Status</span>
              <span
                className={`event-details-value !flex-none self-start inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  isPast
                    ? "border border-slate-200 bg-slate-100 text-slate-600"
                    : "border border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isPast ? "bg-slate-400" : "bg-rose-500"}`} />
                {statusLabel}
              </span>
            </div>

            <div className="event-details-row">
              <span className="event-details-label">Date</span>
              <span className="event-details-value">{renderEventDateSummary()}</span>
            </div>

            <div className="event-details-row">
              <span className="event-details-label">Time</span>
              <span className="event-details-value">{renderEventTime()}</span>
            </div>

            {!isPast && confirmedBy.length > 0 && <div className="event-details-row">
              <span className="event-details-label">Going</span>
              <span className="event-details-value">{confirmedBy.join(", ")}</span>
            </div>}
            <div className="event-details-row">
              <span className="event-details-label">Created by</span>
              <span className="event-details-value inline-flex items-center gap-2">
                <span
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                  style={{
                    backgroundImage: creatorVisual
                      ? getAvatarGradient(creatorVisual.accent)
                      : getAvatarGradient(CREATOR_ACCENTS.rose),
                  }}
                >
                  {creatorInitials}
                </span>
                {creatorName}
              </span>
            </div>

            {tags.length > 0 ? (
              <div className="event-details-row">
                <span className="event-details-label">Tags</span>
                <span className="event-details-value flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex rounded-full border border-rose-200/70 bg-white/85 px-2.5 py-0.5 text-xs font-medium text-rose-700"
                    >
                      {tag}
                    </span>
                  ))}
                </span>
              </div>
            ) : null}

            {isPast ? (
              <div className="event-details-row">
                <span className="event-details-label">Rating</span>
                <span className="event-details-value">
                  <EventRating
                    eventId={event.id}
                    currentRating={currentUserRating?.value ?? null}
                    onRate={handleRate}
                    compact
                  />
                </span>
              </div>
            ) : null}
          </div>

          {event.description ? (
            <div className="mt-4 rounded-xl border border-rose-100/80 bg-white/70 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                Description
              </p>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-primary)]">
                {event.description}
              </p>
            </div>
          ) : null}

          {isPast && partnerMembers.length > 0 ? (
            <div className="mt-3 rounded-xl border border-rose-100/80 bg-white/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                Partner ratings
              </p>
              <div className="mt-2 space-y-2">
                {partnerMembers.map((partnerMember) => {
                  const partnerVisual = memberVisuals[partnerMember.userId];
                  const partnerName =
                    partnerVisual?.displayName ||
                    partnerMember.user.name ||
                    partnerMember.user.email;
                  const partnerRating = ratingsByUserId.get(partnerMember.userId) ?? null;

                  return (
                    <div
                      key={partnerMember.userId}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="text-[var(--text-muted)]">{partnerName}</span>
                      {partnerRating ? (
                        <HeartRating value={partnerRating} readonly size="sm" showScore />
                      ) : (
                        <span className="text-[var(--text-tertiary)]">Not rated yet</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>

        {hasPlace ? (
          <section className="rounded-2xl border border-rose-200/60 bg-[linear-gradient(150deg,rgba(255,255,255,0.96),rgba(255,240,246,0.72))] p-6 shadow-[var(--shadow-sm)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-[var(--text-primary)] font-[var(--font-display)]">
                Location
              </h3>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1.15fr]">
              <div className="rounded-xl border border-rose-100/80 bg-white/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[var(--text-primary)]">
                      {event.placeName || "Selected place"}
                    </p>
                    {event.placeAddress ? (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">
                        {event.placeAddress}
                      </p>
                    ) : null}
                  </div>
                  {placeLink ? (
                    <a
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                      href={placeLink}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Maps
                    </a>
                  ) : null}
                </div>
                {placeWebsite ? (
                  <a
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 transition hover:text-rose-700 hover:underline"
                    href={placeWebsite}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <circle cx="12" cy="12" r="10" />
                      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
                    </svg>
                    Visit website
                  </a>
                ) : null}

                {placeOpeningHours && placeOpeningHours.length > 0 ? (
                  <details className="mt-4 rounded-lg border border-rose-100 bg-rose-50/50 p-3">
                    <summary className="cursor-pointer text-xs font-semibold text-rose-700">
                      {todayHours ? `Today: ${todayHours.split(": ")[1] || todayHours}` : "View hours"}
                    </summary>
                    <ul className="mt-2 space-y-1 text-xs text-[var(--text-muted)]">
                      {placeOpeningHours.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>

              <div className="space-y-3">
                {staticMapUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    alt={event.placeName || "Event location"}
                    className="h-[200px] w-full rounded-xl border border-rose-100/80 object-cover shadow-sm"
                    src={staticMapUrl}
                  />
                ) : null}

                {event.placeId || (placePhotoUrls && placePhotoUrls.length > 0) ? (
                  <PlacePhotoStrip
                    photoUrls={placePhotoUrls?.slice(0, 3) ?? []}
                    placeId={event.placeId}
                    alt={event.placeName || "Place photo"}
                  />
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {isPast ? (
          <EventPhotoGallery
            repeatHref={`/spaces/${spaceIdForActions}/calendar?repeat=${event.id}`}
            canUploadDirectly={Boolean(cloudinaryCloudName && cloudinaryUploadPreset)}
            uploadDisabledReason={
              isDemo
                ? "Photo uploads are off in this demo."
                : null
            }
            currentUser={{
              name: currentUser.name,
              email: currentUser.email,
            }}
            initialPhotos={photos.map((photo) => ({
              id: photo.id,
              storageUrl: photo.storageUrl,
              createdAtIso: photo.createdAt.toISOString(),
              isCover: photo.isCover,
              uploadedBy: {
                name: photo.uploadedBy.name,
                email: photo.uploadedBy.email,
              },
            }))}
            onUploadPhoto={handleUploadPhoto}
            onDeletePhoto={handleDeletePhoto}
            onSetPhotoAsCover={handleSetPhotoAsCover}
          />
        ) : null}

        <EventComments
          key={search.note ?? "default"}
          initiallyOpen={search.note === "1"}
          eventId={event.id}
          initialComments={comments.map((comment) => ({
            id: comment.id,
            body: comment.body,
            createdAt: comment.createdAt.toISOString(),
            author: {
              id: comment.author.id,
              name: comment.author.name,
              email: comment.author.email,
            },
          }))}
          currentUserId={userId}
          currentUser={{
            name: currentUser.name,
            email: currentUser.email,
          }}
          memberVisuals={memberVisuals}
          timeFormat={calendarTimeFormat}
          onSubmit={handleComment}
          onDelete={handleDeleteComment}
        />
      </main>
      <EventEditModal
        isOpen={isEditing}
        onCloseHref={`/events/${event.id}`}
        onSubmit={handleUpdate}
        onDelete={handleDeleteFromModal}
        mapsApiKey={mapsKey}
        title={event.title}
        dateTimeStartIso={event.dateTimeStart.toISOString()}
        dateTimeEndIso={event.dateTimeEnd?.toISOString() ?? null}
        timeIsSet={event.timeIsSet}
        tagsValue={tagsValue}
        descriptionValue={event.description ?? ""}
        placeId={event.placeId}
        placeName={event.placeName}
        placeAddress={event.placeAddress}
        placeLat={event.placeLat}
        placeLng={event.placeLng}
        placeUrl={event.placeUrl}
        placeWebsite={event.placeWebsite}
        placeOpeningHours={
          Array.isArray(event.placeOpeningHours)
            ? (event.placeOpeningHours as string[])
            : null
        }
        placePhotoUrls={
          Array.isArray(event.placePhotoUrls)
            ? (event.placePhotoUrls as string[])
            : null
        }
      />
      {/* Restore the mobile bottom nav on this route (it lives outside the space
          layout), so global navigation persists on the most-tapped screen.
          The create FAB is intentionally omitted on detail pages. */}
      <BottomTabBar spaceId={spaceIdForActions} />
    </div>
  );
}




