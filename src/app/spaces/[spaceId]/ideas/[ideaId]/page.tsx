import { DetailCover, PlaceDetails, StoryDescription } from "@/components/mobile/DetailStory";
import { Initial } from "@/components/mobile/StoryMeta";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { getCoupleSpaceForUser, listSpaceMembers } from "@/lib/couple-spaces";
import { requireUserId } from "@/lib/current-user";
import { createEventForSpace } from "@/lib/events";
import {
  createIdeaComment,
  deleteIdea,
  getIdeaForUser,
  listIdeaComments,
  updateIdea,
} from "@/lib/ideas";
import { deleteNote } from "@/lib/notes";
import { normalizeTags, parseTags } from "@/lib/tags";
import {
  createGoogleCalendarEvent,
  hasGoogleCalendarWithEventsScope,
} from "@/lib/integrations/google/events";
import { parseLocalDateTime, parseOffsetMinutes } from "@/lib/date-time";
import { parsePlaceFields } from "@/lib/event-form";
import { buildCreatorVisuals } from "@/lib/creator-colors";
import { resolveCalendarTimeFormat } from "@/lib/calendar";
import { sanitizeHttpUrl } from "@/lib/parsers";
import LocalTime from "@/components/time/LocalTime";

import IdeaActions, { IdeaDto } from "./idea-actions";
import IdeaComments from "./idea-comments";

type PageProps = {
  params: Promise<{ spaceId: string; ideaId: string }>;
  searchParams?: Promise<{ schedule?: string; from?: string; spaceId?: string }>;
};

export default async function IdeaDetailPage({ params, searchParams }: PageProps) {
  const userId = await requireUserId();
  const { spaceId, ideaId } = await params;
  const search = (await searchParams) ?? {};
  const cookieStore = await cookies();
  const timeFormat = resolveCalendarTimeFormat(
    cookieStore.get("cm_calendar_time_format")?.value,
  );

  const space = await getCoupleSpaceForUser(spaceId, userId);
  if (!space) {
    redirect("/spaces/onboarding");
  }
  const spaceIdForActions = space.id;
  const calendarHref = `/spaces/${space.id}/calendar`;
  const isFromActivity = search.from === "activity";
  const backHref = isFromActivity
    ? `/spaces/${space.id}/activity`
    : calendarHref;
  const backLabel = isFromActivity ? "Back to activity" : "Back to calendar";
  const ideaPath = `/spaces/${space.id}/ideas/${ideaId}`;

  const idea = await getIdeaForUser(ideaId, userId);
  if (!idea || idea.coupleSpaceId !== space.id) {
    redirect(calendarHref);
  }
  if (idea.convertedToEventId) {
    redirect(
      isFromActivity
        ? `/events/${idea.convertedToEventId}?from=activity&spaceId=${encodeURIComponent(space.id)}`
        : `/events/${idea.convertedToEventId}`,
    );
  }

  const [comments, members, hasGoogleCalendar] = await Promise.all([
    listIdeaComments(ideaId),
    listSpaceMembers(space.id),
    hasGoogleCalendarWithEventsScope(userId),
  ]);
  const memberVisuals = buildCreatorVisuals(
    members.map((member) => ({
      id: member.userId,
      name: member.user.name,
      email: member.user.email,
      alias: member.alias,
      initials: member.initials,
      color: member.color,
    })),
  );
  const currentMember = members.find((member) => member.userId === userId);
  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  const tags = parseTags(idea.tags);
  const placeOpeningHours = Array.isArray(idea.placeOpeningHours)
    ? idea.placeOpeningHours.map((item) => `${item}`)
    : null;
  const placePhotoUrls = Array.isArray(idea.placePhotoUrls)
    ? idea.placePhotoUrls.map((item) => `${item}`)
    : null;
  const placeLink =
    sanitizeHttpUrl(idea.placeUrl) ?? null;
  const placeWebsite = sanitizeHttpUrl(idea.placeWebsite) ?? null;

  const creatorVisual = memberVisuals[idea.createdByUserId];
  const creatorName =
    creatorVisual?.displayName || idea.createdBy.name || idea.createdBy.email;

  const ideaDto: IdeaDto = {
    id: idea.id,
    title: idea.title,
    description: idea.description,
    tags,
    placeId: idea.placeId,
    placeName: idea.placeName,
    placeAddress: idea.placeAddress,
    placeLat: idea.placeLat,
    placeLng: idea.placeLng,
    placeUrl: idea.placeUrl,
    placeWebsite: idea.placeWebsite ?? null,
    placeOpeningHours,
    placePhotoUrls,
  };

  async function handleSchedule(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const targetIdeaId = formData.get("ideaId")?.toString();
    const date = formData.get("date")?.toString();
    const rawTime = formData.get("time")?.toString() || "";
    const timeIsSet = rawTime.length > 0;
    const time = timeIsSet ? rawTime : "12:00";
    const addToGoogleCalendar = formData.get("addToGoogleCalendar") === "true";

    if (!targetIdeaId || !date) {
      throw new Error("Missing date.");
    }

    const targetIdea = await getIdeaForUser(targetIdeaId, currentUserId);
    if (!targetIdea) {
      throw new Error("Idea not found.");
    }

    const offsetMinutes = parseOffsetMinutes(formData.get("timeZoneOffsetStart"));
    const dateTimeStart =
      parseLocalDateTime({ date, time, offsetMinutes }) ??
      new Date(`${date}T${time}`);
    if (Number.isNaN(dateTimeStart.getTime())) {
      throw new Error("Invalid date.");
    }

    const event = await createEventForSpace(spaceIdForActions, currentUserId, {
      title: targetIdea.title,
      description: targetIdea.description,
      dateTimeStart,
      dateTimeEnd: null,
      timeIsSet,
      tags: normalizeTags(parseTags(targetIdea.tags)),
      linkedIdeaId: targetIdea.id,
      placeId: targetIdea.placeId,
      placeName: targetIdea.placeName,
      placeAddress: targetIdea.placeAddress,
      placeWebsite: targetIdea.placeWebsite ?? null,
      placeOpeningHours: Array.isArray(targetIdea.placeOpeningHours)
        ? targetIdea.placeOpeningHours.map((item) => `${item}`)
        : null,
      placePhotoUrls: Array.isArray(targetIdea.placePhotoUrls)
        ? targetIdea.placePhotoUrls.map((item) => `${item}`)
        : null,
      placeLat: targetIdea.placeLat,
      placeLng: targetIdea.placeLng,
      placeUrl: targetIdea.placeUrl,
    });

    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);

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
        eventId: event.id,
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
      eventId: event.id,
      googleSync: {
        attempted: false,
        success: true,
      },
    };
  }

  async function handleEdit(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const targetIdeaId = formData.get("ideaId")?.toString();
    const title = formData.get("title")?.toString().trim() ?? "";
    const description = formData.get("description")?.toString().trim() ?? "";
    const formTags = normalizeTags(formData.get("tags"));
    const place = parsePlaceFields(formData);

    if (!targetIdeaId || !title) {
      return;
    }

    await updateIdea(targetIdeaId, currentUserId, {
      title,
      description: description || null,
      tags: formTags,
      ...place,
    });

    revalidatePath(ideaPath);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleDelete(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const targetIdeaId = formData.get("ideaId")?.toString();
    if (!targetIdeaId) {
      return;
    }
    await deleteIdea(targetIdeaId, currentUserId);
    revalidatePath(`/spaces/${spaceIdForActions}/calendar`);
  }

  async function handleAddComment(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const targetIdeaId = formData.get("ideaId")?.toString();
    const content = formData.get("content")?.toString().trim() ?? "";
    if (!targetIdeaId || !content) {
      return;
    }
    await createIdeaComment(targetIdeaId, currentUserId, content);
    revalidatePath(ideaPath);
  }

  async function handleDeleteComment(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const commentId = formData.get("commentId")?.toString();
    if (!commentId) {
      return;
    }
    await deleteNote(commentId, currentUserId);
    revalidatePath(ideaPath);
  }

  const mine = idea.createdByUserId === userId;
  return (
    <div className="page-enter mx-auto flex w-full max-w-3xl flex-col gap-5 text-[#332822]">
      <header className="duet-card">
        <DetailCover kind="Idea" story={idea} fallbackCoverUrl={placePhotoUrls?.[0] ?? null}
          backHref={backHref} backLabel={backLabel} />
        <div className="space-y-3.5 p-4 md:p-6">
          <div className="flex items-center gap-2 text-[13px] text-[#715b51]">
            <Initial name={creatorName} mine={mine} />
            <span className="truncate"><strong className="text-[#332822]">{mine ? "You" : creatorName}</strong> saved this</span>
            <span>·</span>
            <LocalTime className="shrink-0" options={{ month: "short", day: "numeric", year: "numeric" }} value={idea.createdAt} />
          </div>
          <StoryDescription description={idea.description} tags={tags} />
          <div className="flex items-center gap-2">
            <IdeaActions
              idea={ideaDto}
              calendarHref={calendarHref}
              mapsApiKey={mapsApiKey}
              hasGoogleCalendar={hasGoogleCalendar}
              autoSchedule={search.schedule === "1"}
              onSchedule={handleSchedule}
              onEdit={handleEdit}
              onDelete={handleDelete}
            />
          </div>
        </div>
      </header>
      <PlaceDetails place={idea} placeLink={placeLink} placeWebsite={placeWebsite}
        placePhotoUrls={placePhotoUrls} placeOpeningHours={placeOpeningHours} />
      <IdeaComments
        ideaId={idea.id}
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
          name: currentMember?.user.name ?? null,
          email: currentMember?.user.email ?? "",
        }}
        memberVisuals={memberVisuals}
        timeFormat={timeFormat}
        onSubmit={handleAddComment}
        onDelete={handleDeleteComment}
      />
    </div>
  );
}
