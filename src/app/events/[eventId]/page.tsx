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
import { DetailCover, PlaceDetails, StoryDescription } from "@/components/mobile/DetailStory";
import PlanReplies from "@/components/mobile/PlanReplies";
import { dateKeyInTimeZone, resolveCalendarTimeZone, resolveCalendarTimeFormat } from "@/lib/calendar";
import { parseEventFormData } from "@/lib/event-form";

import { loadEventBaseData, loadEventDetailData } from "./page-data";
import EventComments from "./event-comments";
import EventEditModal from "./event-edit-modal";
import EventRating from "./event-rating";
import HeartRating from "@/components/ui/HeartRating";
import ConfirmForm from "@/components/ConfirmForm";
import EventPhotoGallery from "@/components/events/EventPhotoGallery";
import { isDemoUser } from "@/lib/demo/guard";
import LocalTime from "@/components/time/LocalTime";
import { CalendarDays, ArrowLeft, Ellipsis, MapPin, MessageCirclePlus } from "lucide-react";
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
  const organizer = event.createdByUserId === userId;
  const timeZone = resolveCalendarTimeZone(cookieStore.get("cm_time_zone")?.value);
  const confirmations = reactions.filter(r => r.emoji === "✅" && r.userId !== event.createdByUserId);
  const confirmedBy = confirmations.map(r => memberVisuals[r.userId]?.displayName ?? "Partner");

  async function toggleFavorite() {
    "use server";
    const result = await toggleEventReaction(eventIdForActions, await requireUserId(), "❤️");
    revalidatePath(`/events/${eventIdForActions}`);
    revalidatePath(`/spaces/${spaceIdForActions}/memories`);
    return !result.removed;
  }
  const creatorVisual = memberVisuals[event.createdByUserId];
  const creatorName = creatorVisual?.displayName || creator?.name || creator?.email || "Unknown";
  const ratingsByUserId = new Map(allRatings.map((rating) => [rating.userId, rating.value]));
  const partnerMembers = members.filter((member) => member.userId !== userId);
  const mapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const cloudinaryCloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const cloudinaryUploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  const isDemo = await isDemoUser(userId);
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
    <div className="flex flex-wrap items-center gap-2">
      {isPast ? (
        <ConfirmForm
          action={handleMoveMemoryToIdeas}
          title="Move memory to ideas?"
          message="This removes the memory from the calendar. Its comments will move with the idea, but photos and ratings will be removed."
          confirmLabel="Move to ideas"
          variant="warning"
        >
          <button
            className="duet-action secondary min-w-32"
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
        className={isPast ? "duet-action secondary w-11" : "duet-action flex-1 px-5 md:flex-none"}
        href={`/events/${event.id}?edit=1`}
        title="Edit event"
        aria-label={isPast ? "Edit memory" : undefined}
      >
        <PencilIcon />{!isPast && (event.timeIsSet ? "Edit plan" : "Set time")}
      </Link>
      <ConfirmForm action={handleDeleteFromHeader} message="Delete this event?">
        <button
          className="grid size-11 place-items-center rounded-full text-[#896d61] hover:bg-rose-50 hover:text-rose-700"
          type="submit"
          title="Delete event"
          aria-label="Delete event"
        >
          <TrashIcon />
        </button>
      </ConfirmForm>
    </div>
  );

  const cover = (
    <DetailCover kind={isPast ? "Memory" : "Plan"} story={event}
      coverUrl={photos[0]?.storageUrl ?? null} fallbackCoverUrl={placePhotoUrls?.[0] ?? null}
      backHref={backHref} backLabel={backLabel} />
  );
  const note = comments.filter(comment => comment.createdAt >= event.dateTimeStart).at(-1);
  const narratorId = note?.authorUserId ?? event.createdByUserId;
  const narrator = memberVisuals[narratorId]?.displayName.split(" ")[0] ?? creatorName;
  return (
    <div className="min-h-screen page-enter bg-[#fffcf8] text-[#332822]">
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
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
              <Initial name={narrator} mine={narratorId === userId} />
              <strong className="max-w-[42%] truncate">{narratorId === userId ? "You" : narrator}</strong> ·
              <span>{renderEventDateSummary()} · {renderEventTime()}</span>
            </div>
            <p className="duet-serif text-[23px] leading-tight [overflow-wrap:anywhere]">
              {note ? "“" + note.body + "”" : event.description || "What do you remember most?"}
            </p>
            <Link href={`/events/${event.id}?from=${isFromActivity ? "activity" : isFromMemories ? "memories" : "calendar"}&note=1#event-comments`}
              className="mb-2 mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#ab2840]">
              <MessageCirclePlus size={17} />Add your side
            </Link>
          </div>
        </header>
      </ResponsiveContent>}
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-4 pb-[calc(96px+env(safe-area-inset-bottom))] md:py-8">
        <section className="duet-card">
          {isPast ? <ResponsiveContent desktop={cover} /> : cover}
          <div className="space-y-4 p-4 md:p-6">
            <div className={`items-center gap-3 ${isPast ? "hidden md:flex" : "flex"}`}>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#faebe8] text-[#ab2840]">
                <CalendarDays size={21} />
              </span>
              <div className="min-w-0">
                <div className="font-bold">{renderEventDateSummary()}</div>
                <div className="text-sm text-[#715b51]">{renderEventTime()}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#715b51]">
              <Initial name={creatorName} mine={organizer} />
              <span className="min-w-0 truncate">Planned by <strong className="text-[#332822]">{organizer ? "you" : creatorName}</strong></span>
              {!isPast && organizer && confirmedBy.length > 0 &&
                <strong className="truncate text-[#246b62]">· {confirmedBy.join(", ")} is in</strong>}
              {googleSyncStatus?.synced && <span className="font-semibold text-[#246b62]">✓ Google synced</span>}
            </div>
            <StoryDescription description={event.description} tags={tags} hideMobileDescription={isPast && !note} />
            {!isPast && !organizer && (
              <PlanReplies
                today={dateKeyInTimeZone(new Date(), timeZone)}
                confirmed={confirmations.some(r => r.userId === userId)}
                plan={{
                  id: event.id,
                  date: dateKeyInTimeZone(event.dateTimeStart, timeZone),
                  label: event.dateTimeStart.toLocaleString("en-US", {
                    timeZone, month: "short", day: "numeric",
                    ...(event.timeIsSet ? { hour: "numeric", minute: "2-digit", hour12: calendarTimeFormat === "12h" } : {}),
                  }),
                  timeIsSet: event.timeIsSet,
                }}
              />
            )}
            {isPast && (
              <div className="space-y-3 border-t border-[#efe1d9] pt-3">
                <h2 className="duet-section-title">Our ratings</h2>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <strong>You</strong>
                  <EventRating eventId={event.id} currentRating={currentUserRating?.value ?? null} onRate={handleRate} compact />
                </div>
                {partnerMembers.map(({ userId: id, user }) => {
                  const rating = ratingsByUserId.get(id);
                  return (
                    <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <strong className="truncate">{memberVisuals[id]?.displayName || user.name || user.email}</strong>
                      {rating ? <HeartRating value={rating} readonly size="sm" showScore />
                        : <span className="text-[#715b51]">Not rated yet</span>}
                    </div>
                  );
                })}
              </div>
            )}
            {!isPast && !organizer ? (
              <details>
                <summary className="cursor-pointer py-2 text-sm font-semibold text-[#715b51]">Manage plan</summary>
                {eventActions}
              </details>
            ) : <div className={isPast ? "hidden md:block" : undefined}>{eventActions}</div>}
          </div>
        </section>
        <PlaceDetails place={event} placeLink={placeLink} placeWebsite={placeWebsite}
          placePhotoUrls={placePhotoUrls?.slice(0, 3) ?? null} placeOpeningHours={placeOpeningHours} staticMapUrl={staticMapUrl} />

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




