import { cancellationFor, isUpcoming } from "./ics-invite";
import { notifyPartner } from "./notifications/notify";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { createChangeLogEntry } from "./change-log";
import { createNoteForSpace } from "./notes";
import { serializeTags } from "./tags";
import { getCoupleSpaceForUser } from "./couple-spaces";
import { sanitizeHttpUrl } from "./parsers";
import {
  isCloudinaryAssetUrl,
  isSupportedImageFile,
  isSupportedImagePath,
  MAX_EVENT_PHOTOS,
  MAX_EVENT_PHOTO_FILE_SIZE_BYTES,
} from "./event-photos";

const PHOTO_VALIDATION_TIMEOUT_MS = 5000;
const PHOTO_UPLOAD_TIMEOUT_MS = 30000;

type EventInput = {
  title: string;
  description?: string | null;
  dateTimeStart: Date;
  dateTimeEnd?: Date | null;
  timeIsSet?: boolean;
  expectedTimeZone?: string;
  addToGoogleCalendar?: boolean;
  tags: string[];
  linkedIdeaId?: string | null;
  placeId?: string | null;
  placeName?: string | null;
  placeAddress?: string | null;
  placeLat?: number | null;
  placeLng?: number | null;
  placeUrl?: string | null;
  placeWebsite?: string | null;
  placeOpeningHours?: string[] | null;
  placePhotoUrls?: string[] | null;
};

export async function listEventsForSpace(params: {
  spaceId: string;
  from?: Date | null;
  to?: Date | null;
  timeframe?: "past" | "upcoming" | "all" | null;
  referenceDate?: Date;
  includePhotos?: boolean;
}) {
  const { spaceId, from, to, timeframe, referenceDate, includePhotos } = params;
  const now = referenceDate ?? new Date();
  const filters: Record<string, unknown>[] = [{ coupleSpaceId: spaceId }];

  if (to) {
    filters.push({
      dateTimeStart: {
        lte: to,
      },
    });
  }

  if (from) {
    filters.push({
      OR: [
        { dateTimeEnd: { gte: from } },
        { dateTimeEnd: null, dateTimeStart: { gte: from } },
      ],
    });
  }

  if (timeframe === "past" || timeframe === "upcoming") {
    // The UTC day can differ from the event's local calendar day. Narrow
    // candidates in SQL, then check the date-only boundary in its saved zone.
    const upcoming = timeframe === "upcoming";
    const edge = new Date(now.getTime() + (upcoming ? -2 : 2) * 86400000);
    const instantRange = upcoming ? { gte: now } : { lt: now };
    const dayRange = upcoming ? { gte: edge } : { lt: edge };
    filters.push({
      OR: [true, false].map(timeIsSet => {
        const range = timeIsSet ? instantRange : dayRange;
        return { timeIsSet, OR: [{ dateTimeEnd: range }, { dateTimeEnd: null, dateTimeStart: range }] };
      }),
    });
  }

  const rows = await prisma.event.findMany({
    where: {
      AND: filters,
    },
    include: {
      createdBy: true,
      ...(includePhotos
        ? {
            photos: {
              orderBy: [
                { isCover: "desc" },
                { createdAt: "asc" },
              ],
            },
          }
        : {}),
    },
    orderBy: {
      dateTimeStart: "asc",
    },
  });
  if (timeframe === "past" || timeframe === "upcoming") {
    return rows.filter(event => isUpcoming(event, now) === (timeframe === "upcoming"));
  }
  return rows;
}

export async function getEventForUser(eventId: string, userId: string) {
  return prisma.event.findFirst({
    include: { coupleSpace: { select: { timeZone: true } } },
    where: {
      id: eventId,
      coupleSpace: {
        memberships: {
          some: { userId },
        },
      },
    },
  });
}

export async function createEventForSpace(
  spaceId: string,
  userId: string,
  input: EventInput,
) {
  const space = await getCoupleSpaceForUser(spaceId, userId);
  if (!space) throw new Error("Not authorized");
  if (input.dateTimeEnd && input.dateTimeEnd < input.dateTimeStart) {
    throw new Error("End date cannot be before the start date.");
  }

  const timeZone = space.timeZone;
  if (input.expectedTimeZone && input.expectedTimeZone !== timeZone) {
    throw new Error("The space time zone changed. Refresh and try again.");
  }
  const schedule = {
    dateTimeStart: input.dateTimeStart, dateTimeEnd: input.dateTimeEnd ?? null,
    timeIsSet: input.timeIsSet ?? true, timeZone,
  };
  const event = await prisma.event.create({
    data: {
      coupleSpaceId: spaceId,
      createdByUserId: userId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      type: isUpcoming(schedule) ? "PLANNED" : "MEMORY",
      ...schedule,
      googleInvitation: input.addToGoogleCalendar ?? false,
      tags: serializeTags(input.tags),
      originIdeaId: input.linkedIdeaId ?? null,
      placeId: input.placeId ?? null,
      placeName: input.placeName ?? null,
      placeAddress: input.placeAddress ?? null,
      placeLat: input.placeLat ?? null,
      placeLng: input.placeLng ?? null,
      placeUrl: sanitizeHttpUrl(input.placeUrl),
      placeWebsite: sanitizeHttpUrl(input.placeWebsite),
      placeOpeningHours: input.placeOpeningHours ?? Prisma.JsonNull,
      placePhotoUrls: input.placePhotoUrls ?? Prisma.JsonNull,
    },
  });

  if (input.linkedIdeaId) {
    const idea = await prisma.idea.findFirst({
      where: {
        id: input.linkedIdeaId,
        coupleSpaceId: spaceId,
      },
    });

    if (idea) {
      await prisma.idea.update({
        where: { id: input.linkedIdeaId },
        data: {
          status: "PLANNED",
          convertedToEventId: event.id,
        },
      });

      await prisma.note.updateMany({
        where: {
          parentType: "IDEA",
          parentId: idea.id,
        },
        data: {
          parentType: "EVENT",
          parentId: event.id,
          kind: "EVENT_COMMENT",
        },
      });

      await createChangeLogEntry({
        coupleSpaceId: spaceId,
        entityType: "IDEA",
        entityId: input.linkedIdeaId,
        userId,
        changeType: "UPDATE",
        summary: "Idea scheduled as an event.",
      });
    }
  }

  await createChangeLogEntry({
    coupleSpaceId: spaceId,
    entityType: "EVENT",
    entityId: event.id,
    userId,
    changeType: "CREATE",
    summary: "Event created.",
  });

  return event;
}

export async function updateEvent(
  eventId: string,
  userId: string,
  updates: Partial<{
    expectedTimeZone: string;
    title: string;
    description: string | null;
    dateTimeStart: Date;
    dateTimeEnd: Date | null;
    timeIsSet: boolean;
    tags: string[];
    placeId: string | null;
    placeName: string | null;
    placeAddress: string | null;
    placeLat: number | null;
    placeLng: number | null;
    placeUrl: string | null;
    placeWebsite: string | null;
    placeOpeningHours: string[] | null;
    placePhotoUrls: string[] | null;
  }>,
) {
  const existing = await prisma.event.findFirst({
    include: { coupleSpace: { select: { timeZone: true } } },
    where: {
      id: eventId,
      coupleSpace: { memberships: { some: { userId } } },
    },
  });
  if (!existing) throw new Error("Event not found");

  const spaceZone = existing.coupleSpace.timeZone;
  if (updates.expectedTimeZone && updates.expectedTimeZone !== spaceZone) {
    throw new Error("The space time zone changed. Refresh and try again.");
  }
  const resolvedStart = updates.dateTimeStart ?? existing.dateTimeStart;
  const resolvedEnd =
    updates.dateTimeEnd === undefined ? existing.dateTimeEnd : updates.dateTimeEnd;

  if (resolvedEnd && resolvedEnd < resolvedStart) {
    throw new Error("End date cannot be before the start date.");
  }

  const data: Record<string, unknown> = {};
  if (updates.title !== undefined) {
    data.title = updates.title.trim();
  }
  if (updates.description !== undefined) {
    data.description = updates.description?.trim() || null;
  }
  if (updates.dateTimeStart !== undefined) {
    data.dateTimeStart = updates.dateTimeStart;
  }
  if (updates.dateTimeEnd !== undefined) {
    data.dateTimeEnd = updates.dateTimeEnd;
  }
  if (updates.timeIsSet !== undefined) {
    data.timeIsSet = updates.timeIsSet;
  }
  if (
    updates.dateTimeStart !== undefined ||
    updates.dateTimeEnd !== undefined || updates.timeIsSet !== undefined
  ) {
    data.timeZone = spaceZone;
    data.type = isUpcoming({
      dateTimeStart: resolvedStart, dateTimeEnd: resolvedEnd,
      timeZone: spaceZone, timeIsSet: updates.timeIsSet ?? existing.timeIsSet,
    }) ? "PLANNED" : "MEMORY";
  }
  if (updates.tags !== undefined) {
    data.tags = serializeTags(updates.tags);
  }
  if (updates.placeId !== undefined) {
    data.placeId = updates.placeId ?? null;
  }
  if (updates.placeName !== undefined) {
    data.placeName = updates.placeName ?? null;
  }
  if (updates.placeAddress !== undefined) {
    data.placeAddress = updates.placeAddress ?? null;
  }
  if (updates.placeLat !== undefined) {
    data.placeLat = updates.placeLat ?? null;
  }
  if (updates.placeLng !== undefined) {
    data.placeLng = updates.placeLng ?? null;
  }
  if (updates.placeUrl !== undefined) {
    data.placeUrl = sanitizeHttpUrl(updates.placeUrl);
  }
  if (updates.placeWebsite !== undefined) {
    data.placeWebsite = sanitizeHttpUrl(updates.placeWebsite);
  }
  if (updates.placeOpeningHours !== undefined) {
    data.placeOpeningHours = updates.placeOpeningHours ?? null;
  }
  if (updates.placePhotoUrls !== undefined) {
    data.placePhotoUrls = updates.placePhotoUrls ?? null;
  }

  const calendarChanged = resolvedStart.getTime() !== existing.dateTimeStart.getTime() ||
    resolvedEnd?.getTime() !== existing.dateTimeEnd?.getTime() ||
    (["title", "timeIsSet", "placeId", "placeName", "placeAddress"] as const)
      .some(key => key in data && data[key] !== existing[key]);
  const changed = calendarChanged || ("description" in data && data.description !== existing.description);
  if (calendarChanged) data.icsSequence = { increment: 1 };

  const event = await prisma.event.update({
    where: { id: eventId },
    data,
    include: { externalEventLink: { select: { id: true } } },
  });

  await createChangeLogEntry({
    coupleSpaceId: event.coupleSpaceId,
    entityType: "EVENT",
    entityId: event.id,
    userId,
    changeType: "UPDATE",
    summary: "Event updated.",
  });

  const { externalEventLink, ...saved } = event;
  if (changed && !externalEventLink && !saved.googleInvitation && saved.type === "PLANNED" && isUpcoming(saved)) {
    // Description-only changes keep the existing email without resending a calendar request.
    const revision = calendarChanged ? "ics:" + saved.icsSequence : saved.updatedAt.toISOString();
    await notifyPartner("PLAN_UPDATED", saved.coupleSpaceId, userId, saved.id, revision);
  }
  return saved;
}

export async function deleteEvent(eventId: string, userId: string) {
  const existing = await prisma.event.findFirst({
    where: {
      id: eventId,
      coupleSpace: { memberships: { some: { userId } } },
    },
    select: {
      id: true,
      originIdeaId: true,
      externalEventLink: { select: { id: true } },
      coupleSpaceId: true,
    },
  });
  if (!existing) throw new Error("Event not found");

  // Delete associated comments first
  await prisma.note.deleteMany({
    where: {
      parentType: "EVENT",
      parentId: eventId,
    },
  });

  // If this event was created from an idea, revert the idea to NEW status
  if (existing.originIdeaId) {
    try {
      const idea = await prisma.idea.findUnique({
        where: { id: existing.originIdeaId },
      });

      if (idea) {
        await prisma.idea.update({
          where: { id: existing.originIdeaId },
          data: {
            convertedToEventId: null,
            status: "NEW",
          },
        });

        await createChangeLogEntry({
          coupleSpaceId: existing.coupleSpaceId,
          entityType: "IDEA",
          entityId: existing.originIdeaId,
          userId,
          changeType: "UPDATE",
          summary: "Idea restored (event deleted).",
        });
      }
    } catch (error) {
      // If idea doesn't exist or update fails, continue with event deletion
      console.error("Failed to revert idea:", error);
    }
  }

  const event = await prisma.event.delete({
    where: { id: eventId },
  });

  const deletion = await createChangeLogEntry({
    coupleSpaceId: event.coupleSpaceId,
    entityType: "EVENT",
    entityId: event.id,
    userId,
    changeType: "DELETE",
    summary: "Event deleted.",
  });
  if (!existing.externalEventLink && !event.googleInvitation && event.type === "PLANNED" && isUpcoming(event)) {
    await notifyPartner("PLAN_CANCELLED", event.coupleSpaceId, userId, event.id, deletion.id, cancellationFor(event));
  }

  return event;
}

export async function moveMemoryToIdeas(eventId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.findFirst({
      where: {
        id: eventId,
        coupleSpace: { memberships: { some: { userId } } },
      },
    });
    if (!event) {
      throw new Error("Memory not found.");
    }

    const eventEnd = event.dateTimeEnd ?? event.dateTimeStart;
    if (eventEnd >= new Date()) {
      throw new Error("Only memories can be moved back to ideas.");
    }

    const ideaFields = {
      title: event.title,
      description: event.description,
      tags: event.tags,
      placeId: event.placeId,
      placeName: event.placeName,
      placeAddress: event.placeAddress,
      placeLat: event.placeLat,
      placeLng: event.placeLng,
      placeUrl: event.placeUrl,
      placeWebsite: event.placeWebsite,
      placeOpeningHours: event.placeOpeningHours ?? Prisma.JsonNull,
      placePhotoUrls: event.placePhotoUrls ?? Prisma.JsonNull,
      status: "NEW" as const,
      convertedToEventId: null,
    };

    const idea = event.originIdeaId
      ? await tx.idea.update({
          where: { id: event.originIdeaId },
          data: ideaFields,
        })
      : await tx.idea.create({
          data: {
            coupleSpaceId: event.coupleSpaceId,
            createdByUserId: event.createdByUserId,
            ...ideaFields,
          },
        });

    await tx.note.updateMany({
      where: {
        parentType: "EVENT",
        parentId: event.id,
      },
      data: {
        parentType: "IDEA",
        parentId: idea.id,
        kind: "IDEA_COMMENT",
      },
    });

    await Promise.all([
      tx.photo.deleteMany({ where: { eventId: event.id } }),
      tx.rating.deleteMany({ where: { eventId: event.id } }),
      tx.notification.deleteMany({ where: { eventId: event.id } }),
      tx.reaction.deleteMany({
        where: {
          targetType: "EVENT",
          targetId: event.id,
        },
      }),
    ]);

    await tx.event.delete({ where: { id: event.id } });

    await tx.changeLogEntry.createMany({
      data: [
        {
          coupleSpaceId: event.coupleSpaceId,
          entityType: "IDEA",
          entityId: idea.id,
          userId,
          changeType: event.originIdeaId ? "UPDATE" : "CREATE",
          summary: "Memory moved back to ideas.",
        },
        {
          coupleSpaceId: event.coupleSpaceId,
          entityType: "EVENT",
          entityId: event.id,
          userId,
          changeType: "DELETE",
          summary: "Memory moved back to ideas.",
        },
      ],
    });

    return {
      ideaId: idea.id,
      coupleSpaceId: event.coupleSpaceId,
    };
  });
}

export async function createEventPhoto(
  eventId: string,
  userId: string,
  storageUrl: string,
) {
  const event = await getEventForPhotoMutation(eventId, userId);
  const normalizedUrl = await validateEventPhotoUrl(storageUrl);
  const existingPhotoCount = await ensureEventPhotoCapacity(eventId);
  return persistEventPhoto({
    event,
    userId,
    storageUrl: normalizedUrl,
    existingPhotoCount,
  });
}

export async function createEventPhotoFromFile(
  eventId: string,
  userId: string,
  file: File,
) {
  const event = await getEventForPhotoMutation(eventId, userId);
  validateEventPhotoFile(file);
  const existingPhotoCount = await ensureEventPhotoCapacity(eventId);
  const storageUrl = await uploadEventPhotoFile(file);
  const normalizedUrl = await validateEventPhotoUrl(storageUrl);

  return persistEventPhoto({
    event,
    userId,
    storageUrl: normalizedUrl,
    existingPhotoCount,
  });
}

async function getEventForPhotoMutation(eventId: string, userId: string) {
  const event = await prisma.event.findFirst({
    where: {
      id: eventId,
      coupleSpace: {
        memberships: {
          some: { userId },
        },
      },
    },
  });
  if (!event) {
    throw new Error("Event not found");
  }
  return event;
}

async function ensureEventPhotoCapacity(eventId: string) {
  const existingPhotoCount = await prisma.photo.count({
    where: { eventId },
  });
  if (existingPhotoCount >= MAX_EVENT_PHOTOS) {
    throw new Error(`You can add up to ${MAX_EVENT_PHOTOS} photos to one memory.`);
  }
  return existingPhotoCount;
}

async function persistEventPhoto(params: {
  event: Awaited<ReturnType<typeof getEventForPhotoMutation>>;
  userId: string;
  storageUrl: string;
  existingPhotoCount: number;
}) {
  const { event, userId, storageUrl, existingPhotoCount } = params;
  const photo = await prisma.photo.create({
    data: {
      eventId: event.id,
      uploadedByUserId: userId,
      storageUrl,
      isCover: existingPhotoCount === 0,
    },
  });

  await createChangeLogEntry({
    coupleSpaceId: event.coupleSpaceId,
    entityType: "EVENT",
    entityId: event.id,
    userId,
    changeType: "UPDATE",
    summary: "Photo added to memory.",
  });

  return photo;
}

function validateEventPhotoFile(file: File) {
  if (!file || file.size === 0) {
    throw new Error("Select an image first.");
  }
  if (file.size > MAX_EVENT_PHOTO_FILE_SIZE_BYTES) {
    throw new Error("Image is too large. Use a file under 10 MB.");
  }
  if (!isSupportedImageFile(file)) {
    throw new Error("Photo must be a JPG, PNG, WebP, GIF, AVIF, or HEIC image.");
  }
}

async function uploadEventPhotoFile(file: File) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET?.trim();
  if (!cloudName || !uploadPreset) {
    throw new Error("Photo uploads are not configured.");
  }

  const body = new FormData();
  body.set("file", file);
  body.set("upload_preset", uploadPreset);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PHOTO_UPLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
      {
        method: "POST",
        body,
        signal: controller.signal,
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      secure_url?: string;
      error?: { message?: string };
    } | null;

    if (response.ok && payload?.secure_url) {
      return payload.secure_url;
    }

    throw new Error(payload?.error?.message || "Cloudinary upload failed.");
  } catch (error) {
    if (error instanceof Error) {
      if (error.name === "AbortError") {
        throw new Error("Upload timed out. Please try again.");
      }
      throw error;
    }
    throw new Error("Cloudinary upload failed.");
  } finally {
    clearTimeout(timeout);
  }
}

export async function deleteEventPhoto(photoId: string, userId: string) {
  const photo = await prisma.photo.findFirst({
    where: {
      id: photoId,
      event: {
        coupleSpace: {
          memberships: {
            some: { userId },
          },
        },
      },
    },
    include: {
      event: {
        select: {
          id: true,
          coupleSpaceId: true,
        },
      },
    },
  });
  if (!photo) {
    throw new Error("Photo not found.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.photo.delete({
      where: { id: photoId },
    });

    if (photo.isCover) {
      const nextCover = await tx.photo.findFirst({
        where: {
          eventId: photo.event.id,
        },
        orderBy: {
          createdAt: "asc",
        },
      });

      if (nextCover) {
        await tx.photo.update({
          where: { id: nextCover.id },
          data: { isCover: true },
        });
      }
    }
  });

  await createChangeLogEntry({
    coupleSpaceId: photo.event.coupleSpaceId,
    entityType: "EVENT",
    entityId: photo.event.id,
    userId,
    changeType: "UPDATE",
    summary: "Photo removed from memory.",
  });

  return photo;
}

export async function setEventPhotoAsCover(photoId: string, userId: string) {
  const photo = await prisma.photo.findFirst({
    where: {
      id: photoId,
      event: {
        coupleSpace: {
          memberships: {
            some: { userId },
          },
        },
      },
    },
    include: {
      event: {
        select: {
          id: true,
          coupleSpaceId: true,
        },
      },
    },
  });
  if (!photo) {
    throw new Error("Photo not found.");
  }

  await prisma.$transaction([
    prisma.photo.updateMany({
      where: {
        eventId: photo.event.id,
        isCover: true,
      },
      data: {
        isCover: false,
      },
    }),
    prisma.photo.update({
      where: { id: photo.id },
      data: {
        isCover: true,
      },
    }),
  ]);

  await createChangeLogEntry({
    coupleSpaceId: photo.event.coupleSpaceId,
    entityType: "EVENT",
    entityId: photo.event.id,
    userId,
    changeType: "UPDATE",
    summary: "Memory thumbnail updated.",
  });

  return photo;
}

function ipv4IsPrivate(ip: string) {
  const parts = ip.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGN 100.64.0.0/10
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function ipv6IsPrivate(ip: string) {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  const mapped = normalized.match(/^::ffff:([0-9.]+)$/);
  if (mapped && isIP(mapped[1]) === 4) {
    return ipv4IsPrivate(mapped[1]);
  }
  if (/^f[cd]/.test(normalized)) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(normalized)) return true; // link-local fe80::/10
  return false;
}

function ipIsPrivate(ip: string, family: number) {
  return family === 6 ? ipv6IsPrivate(ip) : ipv4IsPrivate(ip);
}

async function ensureHostnameIsPublic(hostname: string) {
  if (!hostname) {
    throw new Error("Photo URL must include a host.");
  }
  const literalFamily = isIP(hostname);
  if (literalFamily !== 0) {
    if (ipIsPrivate(hostname, literalFamily)) {
      throw new Error("Photo URL must point to a public host.");
    }
    return;
  }
  let addresses: LookupAddress[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new Error("Photo URL host could not be resolved.");
  }
  if (addresses.length === 0) {
    throw new Error("Photo URL host could not be resolved.");
  }
  for (const { address, family } of addresses) {
    if (ipIsPrivate(address, family)) {
      throw new Error("Photo URL must point to a public host.");
    }
  }
}

async function validateEventPhotoUrl(storageUrl: string) {
  const trimmed = storageUrl.trim();
  if (!trimmed) {
    throw new Error("Photo URL is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Photo URL must be a valid HTTPS image link.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Photo URL must use HTTPS.");
  }

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim() || undefined;
  if (isCloudinaryAssetUrl(parsed, cloudName) || isSupportedImagePath(parsed.pathname)) {
    return parsed.toString();
  }

  await ensureHostnameIsPublic(parsed.hostname);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PHOTO_VALIDATION_TIMEOUT_MS);
  try {
    const response = await fetch(parsed, {
      method: "HEAD",
      redirect: "error",
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (response.ok && contentType.startsWith("image/")) {
      return parsed.toString();
    }
  } catch {
    // Fall through to a consistent validation error.
  } finally {
    clearTimeout(timeout);
  }

  throw new Error("Photo URL must point to an image.");
}

export async function listEventComments(eventId: string) {
  return prisma.note.findMany({
    where: {
      parentType: "EVENT",
      parentId: eventId,
      kind: "EVENT_COMMENT",
    },
    include: { author: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function listEventCommentsForEvents(eventIds: string[]) {
  if (eventIds.length === 0) {
    return [];
  }
  return prisma.note.findMany({
    where: {
      parentType: "EVENT",
      parentId: { in: eventIds },
      kind: "EVENT_COMMENT",
    },
    include: { author: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function createEventComment(
  eventId: string,
  userId: string,
  content: string,
  options?: { timeSuggestion: boolean },
) {
  const event = await prisma.event.findFirst({
    where: {
      id: eventId,
      coupleSpace: { memberships: { some: { userId } } },
    },
  });
  if (!event) {
    return null;
  }

  await createNoteForSpace({
    spaceId: event.coupleSpaceId,
    userId,
    body: content,
    timeSuggestion: options?.timeSuggestion,
    kind: "EVENT_COMMENT",
    parentType: "EVENT",
    parentId: eventId,
  });

  await createChangeLogEntry({
    coupleSpaceId: event.coupleSpaceId,
    entityType: "EVENT",
    entityId: eventId,
    userId,
    changeType: "UPDATE",
    summary: "Comment added to event.",
  });

  return true;
}

export async function listEventReactions(eventId: string) {
  return prisma.reaction.findMany({
    where: {
      targetType: "EVENT",
      targetId: eventId,
    },
  });
}

export async function toggleEventReaction(
  eventId: string,
  userId: string,
  emoji: string,
) {
  const event = await prisma.event.findFirst({
    where: {
      id: eventId,
      coupleSpace: { memberships: { some: { userId } } },
    },
  });
  if (!event) throw new Error("Event not found");

  const existing = await prisma.reaction.findFirst({
    where: {
      targetType: "EVENT",
      targetId: eventId,
      userId,
      emoji,
    },
  });

  if (existing) {
    await prisma.reaction.delete({
      where: { id: existing.id },
    });
    return { removed: true };
  }

  const reaction = await prisma.reaction.create({
    data: {
      targetType: "EVENT",
      targetId: eventId,
      userId,
      emoji,
    },
  });

  if (emoji === "✅" && userId !== event.createdByUserId && event.dateTimeStart >= new Date()) {
    await notifyPartner("PLAN_RESPONSE", event.coupleSpaceId, userId, event.id, reaction.id);
  }
  return { removed: false };
}

export async function updateEventRating(
  eventId: string,
  userId: string,
  rating: number,
) {
  if (rating < 1 || rating > 5) {
    throw new Error("Rating must be between 1 and 5");
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      coupleSpace: {
        include: { memberships: true },
      },
    },
  });

  if (!event) {
    throw new Error("Event not found");
  }

  const isMember = event.coupleSpace.memberships.some(
    (m) => m.userId === userId,
  );
  if (!isMember) {
    throw new Error("Not authorized");
  }

  await prisma.rating.upsert({
    where: {
      userId_eventId: {
        userId,
        eventId,
      },
    },
    create: {
      userId,
      eventId,
      value: rating,
    },
    update: {
      value: rating,
    },
  });

  await createChangeLogEntry({
    coupleSpaceId: event.coupleSpaceId,
    entityType: "EVENT",
    entityId: eventId,
    userId,
    changeType: "UPDATE",
    summary: `Rated memory ${rating}/5 hearts.`,
  });
}
