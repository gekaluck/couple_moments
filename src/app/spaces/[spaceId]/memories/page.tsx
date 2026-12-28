import { redirect } from "next/navigation";

import { getCoupleSpaceForUser } from "@/lib/couple-spaces";
import { requireUserId } from "@/lib/current-user";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { dateKeyInTimeZone, resolveCalendarTimeZone } from "@/lib/calendar";
import CalendarTimeZoneSync from "@/components/calendar/CalendarTimeZoneSync";
import { listSpaceMembers } from "@/lib/couple-spaces";
import { prisma } from "@/lib/prisma";
import { toggleEventReaction, listEventsForSpace } from "@/lib/events";
import { parseTags } from "@/lib/tags";
import MemoriesClient from "./memories-client";

type PageProps = {
  params: Promise<{ spaceId: string }>;
};

function getFirstPlacePhotoUrl(value: unknown): string | null {
  if (!value) {
    return null;
  }

  try {
    const raw = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(raw)) {
      return null;
    }

    const firstUrl = raw
      .map((item) => `${item}`.trim())
      .find((item) => /^https?:\/\//i.test(item));

    return firstUrl ?? null;
  } catch {
    return null;
  }
}

export default async function MemoriesPage({ params }: PageProps) {
  const userId = await requireUserId();
  const { spaceId } = await params;
  const space = await getCoupleSpaceForUser(spaceId, userId);
  if (!space) {
    redirect("/spaces/onboarding");
  }

  const memories = await listEventsForSpace({
    spaceId: space.id,
    timeframe: "past",
    includePhotos: true,
  });
  const zone = resolveCalendarTimeZone((await cookies()).get("cm_time_zone")?.value);
  const today = dateKeyInTimeZone(new Date(), zone);
  const favorites = await prisma.reaction.findMany({
    where: { targetType: "EVENT", targetId: { in: memories.map(m => m.id) }, userId, emoji: "❤️" },
    select: { targetId: true },
  });
  const liked = new Set(favorites.map(item => item.targetId));
  const memoriesForClient = memories.map((event) => {
    const attachedPhoto = event.photos?.[0]?.storageUrl ?? null;
    const placePhoto = getFirstPlacePhotoUrl(event.placePhotoUrls);
    return {
      id: event.id,
      title: event.title,
      day: dateKeyInTimeZone(event.dateTimeStart, zone),
      count: event.photos?.length ?? 0,
      favorite: liked.has(event.id),
      description: event.description,
      dateTimeStart: event.dateTimeStart.toISOString(),
      tags: parseTags(event.tags),
      placeId: event.placeId,
      placeName: event.placeName,
      coverUrl: attachedPhoto,
      fallbackCoverUrl: placePhoto,
    };
  });

  // Prefer an exact anniversary. Otherwise resurface the most recent date.
  const newest = [...memoriesForClient].reverse();
  const anniversary = newest.find(item => item.day.slice(4) === today.slice(4) && item.day !== today);
  const feature = anniversary ?? newest[0];
  const featureId = feature?.id;
  const years = anniversary ? Number(today.slice(0, 4)) - Number(anniversary.day.slice(0, 4)) : 0;
  const [note, members] = feature ? await Promise.all([
    prisma.note.findFirst({
      where: { coupleSpaceId: space.id, parentType: "EVENT", parentId: feature.id, kind: "EVENT_COMMENT",
        createdAt: { gte: new Date(feature.dateTimeStart) } },
      orderBy: { createdAt: "desc" },
      select: { body: true, authorUserId: true },
    }),
    listSpaceMembers(space.id),
  ]) : [null, []];
  const author = members.find(member => member.userId === note?.authorUserId);

  async function toggleFavorite() {
    "use server";
    if (!featureId) throw new Error("Memory unavailable");
    const result = await toggleEventReaction(featureId, await requireUserId(), "❤️");
    revalidatePath(`/spaces/${spaceId}/memories`);
    return !result.removed;
  }

  return (
    <>
      <CalendarTimeZoneSync serverTimeZone={zone} />
      <MemoriesClient memories={memoriesForClient} spaceId={space.id} onFavorite={toggleFavorite}
        highlight={feature ? {
          event: feature,
          label: years === 0 ? "Most recent" : years === 1 ? "One year ago" : `${years} years ago`,
          quote: note?.body,
          name: (author?.alias || author?.user.name || "Partner").split(" ")[0],
          mine: note?.authorUserId === userId,
        } : null} />
    </>
  );
}
