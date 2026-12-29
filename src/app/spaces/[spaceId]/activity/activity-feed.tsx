"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Calendar,
  Camera,
  Heart,
  Lightbulb,
  MessageCircle,
  Search,
  Sparkles,
} from "lucide-react";

import type { CalendarTimeFormat } from "@/lib/calendar";
import type { ActivityType } from "@/lib/activity";
import type { CreatorVisualMap } from "@/lib/creator-colors";
import LocalTime, { formatRelativeDayLabel } from "@/components/time/LocalTime";
import EmptyState from "@/components/ui/EmptyState";

type ActivityEntry = {
  id: string;
  type: ActivityType;
  createdAt: string;
  actorId: string;
  actor: {
    id: string;
    name: string | null;
    email: string;
  };
  target: {
    kind: "event" | "idea" | "memory";
    id: string;
    title: string;
    href: string;
  } | null;
  body: string | null;
  memory: {
    rating: number;
    note: string | null;
    photoCount: number;
    heroPhotoUrl: string | null;
  } | null;
  photos: { url: string; alt?: string | null }[] | null;
  relatedIdea: { id: string; title: string } | null;
};

type ActivityFeedProps = {
  entries: ActivityEntry[];
  timeFormat?: CalendarTimeFormat;
  spaceId: string;
  currentUserId: string;
  memberVisuals: CreatorVisualMap;
  totalCount: number;
  initialQuery?: string;
};

type FilterKey = "all" | "plans" | "ideas" | "memories" | "photos" | "notes";

const ACTIVITY_PRESENTATION: Record<ActivityType, { verb: string; icon: typeof Calendar }> = {
  event_created: { verb: "planned", icon: Calendar },
  event_updated: { verb: "updated", icon: Calendar },
  idea_saved: { verb: "saved an idea", icon: Lightbulb },
  idea_promoted: { verb: "turned an idea into a plan", icon: Sparkles },
  comment_added: { verb: "commented on", icon: MessageCircle },
  memory_completed: { verb: "remembered", icon: Heart },
  photo_added: { verb: "added photos to", icon: Camera },
};

const FILTERS: { key: FilterKey; label: string; matches: (type: ActivityType) => boolean }[] = [
  { key: "all", label: "All", matches: () => true },
  {
    key: "plans",
    label: "Plans",
    matches: (type) => type === "event_created" || type === "event_updated",
  },
  { key: "ideas", label: "Ideas", matches: (type) => type === "idea_saved" },
  {
    key: "memories",
    label: "Memories",
    matches: (type) => type === "memory_completed" || type === "idea_promoted",
  },
  { key: "photos", label: "Photos", matches: (type) => type === "photo_added" },
  { key: "notes", label: "Notes", matches: (type) => type === "comment_added" },
];

const LAST_SEEN_STORAGE_PREFIX = "cm_activity_last_seen_v1:";

function subscribe() {
  return () => {};
}

function subscribeToStorage(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function readLastSeen(storageKey: string) {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(storageKey);
}

function toLocalDayKey(iso: string, hasHydrated: boolean) {
  return hasHydrated ? new Date(iso).toLocaleDateString("en-CA") : iso.slice(0, 10);
}

function groupByDay(entries: ActivityEntry[], hasHydrated: boolean) {
  const map = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const key = toLocalDayKey(entry.createdAt, hasHydrated);
    const list = map.get(key) ?? [];
    list.push(entry);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, items]) => ({
      key,
      items: items
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    }));
}

function HeartRatingDots({ value }: { value: number }) {
  const filled = Math.max(0, Math.min(5, value));
  return (
    <span
      aria-label={`Rated ${filled} out of 5`}
      className="inline-flex items-center gap-0.5"
      role="img"
    >
      {Array.from({ length: 5 }).map((_, index) => (
        <Heart
          key={index}
          aria-hidden="true"
          className={`h-3 w-3 ${
            index < filled ? "fill-rose-500 text-rose-500" : "text-[var(--text-tertiary)]"
          }`}
        />
      ))}
    </span>
  );
}

function DayHeader({ entries }: { entries: ActivityEntry[] }) {
  const first = entries[0];
  if (!first) return null;
  return (
    <h2 className="duet-section-title" suppressHydrationWarning>
      {formatRelativeDayLabel(first.createdAt)}
    </h2>
  );
}

type ActivityRowProps = {
  entry: ActivityEntry;
  spaceId: string;
  memberVisuals: CreatorVisualMap;
  timeFormat: CalendarTimeFormat;
  currentUserId: string;
  isUnseen: boolean;
  hasConnectorBelow: boolean;
};

function ActivityRow({
  entry,
  spaceId,
  memberVisuals,
  timeFormat,
  currentUserId,
  isUnseen,
  hasConnectorBelow,
}: ActivityRowProps) {
  const presentation = ACTIVITY_PRESENTATION[entry.type];
  const Icon = presentation.icon;
  const visual = memberVisuals[entry.actorId];
  const mine = entry.actorId === currentUserId;
  const name = visual?.displayName ?? entry.actor.name ?? entry.actor.email;
  const actorLabel = mine ? "You" : name;
  const title = entry.target?.title ?? "";
  const href = entry.target?.href
    ? `${entry.target.href}${entry.target.href.includes("?") ? "&" : "?"}from=activity&spaceId=${encodeURIComponent(spaceId)}`
    : null;

  const content = (
    <article className="flex gap-3 px-3.5 py-4 transition-colors hover:bg-[#fffaf6] md:px-5">
      <div className={`relative grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-bold ${
        mine ? "bg-[#fbd1bf] text-[#84301c]" : "bg-[#bfe1db] text-[#175450]"
      }`}>
        <span aria-hidden="true">{visual?.initials || name[0]?.toUpperCase()}</span>
        <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-white shadow-sm">
          <Icon size={13} aria-hidden="true" />
        </span>
      </div>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div className="flex items-baseline justify-between gap-2 text-[13px] text-[#715b51]">
          <p>
            {isUnseen && <span role="img" aria-label="New since your last visit" className="mr-1 inline-block size-2 rounded-full bg-[#ba354b]" />}
            <strong className="text-[#332822]">{actorLabel}</strong> {presentation.verb}
          </p>
          <LocalTime className="shrink-0 text-xs tabular-nums"
            options={{ hour: "numeric", minute: "2-digit" }} timeFormat={timeFormat} value={entry.createdAt} />
        </div>
        {title && <h3 className="mt-0.5 text-base font-bold leading-snug tracking-tight">{title}</h3>}
        {entry.type === "idea_promoted" && entry.relatedIdea && entry.relatedIdea.title !== title && (
          <p className="mt-1 text-xs text-[#715b51]">From “{entry.relatedIdea.title}”</p>
        )}
        {entry.body && <p className="mt-2 whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-[#faf3ec] px-3 py-2 text-sm">{entry.body}</p>}

        {entry.memory ? (
          <div className="mt-2.5 flex items-start gap-2.5 rounded-2xl bg-[#faf3ec] p-2">
            {entry.memory.heroPhotoUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                alt=""
                className="h-14 w-14 flex-shrink-0 rounded-md object-cover"
                src={entry.memory.heroPhotoUrl}
              />
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <HeartRatingDots value={entry.memory.rating} />
              {entry.memory.note ? (
                <p className="text-[12px] italic leading-[1.35] text-[var(--text-secondary)]">
                  &ldquo;{entry.memory.note}&rdquo;
                </p>
              ) : null}
              {entry.memory.photoCount > 0 ? (
                <p className="text-xs text-[#715b51]">
                  {entry.memory.photoCount}{" "}
                  {entry.memory.photoCount === 1 ? "photo" : "photos"}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {entry.photos && entry.photos.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {entry.photos.slice(0, 3).map((photo, index) => (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                alt={photo.alt ?? ""}
                className="h-16 w-16 flex-shrink-0 rounded-md object-cover"
                key={`${entry.id}-photo-${index}`}
                src={photo.url}
              />
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );

  return (
    <div className="relative">
      {href ? (
        <Link className="block" href={href}>
          {content}
        </Link>
      ) : (
        content
      )}
      {hasConnectorBelow ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-4 left-[33px] z-10 h-8 w-0.5 bg-[#eddfd5] md:left-[39px]"
        />
      ) : null}
    </div>
  );
}

function ActivityEmptyState({ spaceId }: { spaceId: string }) {
  return (
    <div className="duet-card flex flex-col items-center gap-5 p-8 text-center">
      <div className="relative h-28 w-40" aria-hidden="true">
        <span className="absolute left-2 top-6 block h-20 w-28 rotate-[-6deg] rounded-2xl bg-rose-100" />
        <span className="absolute left-6 top-3 block h-20 w-28 rotate-[4deg] rounded-2xl bg-amber-100" />
        <span className="absolute left-4 top-1 flex h-20 w-28 -rotate-[1deg] items-center justify-center rounded-2xl border border-[var(--panel-border)] bg-white shadow-sm">
          <Heart className="h-8 w-8 fill-rose-500 text-rose-500" />
        </span>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-600">
          Nothing yet
        </p>
        <h3 className="mt-1.5 text-xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Your story starts here.
        </h3>
        <p className="mx-auto mt-2 max-w-[280px] text-sm text-[var(--text-muted)]">
          Plan a date, save an idea, or upload a memory — we&apos;ll keep it
          all here for the two of you.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Link
          className="duet-action min-w-28"
          href={`/spaces/${spaceId}/calendar`}
        >
          Plan a date
        </Link>
        <Link
          className="duet-action secondary min-w-28"
          href={`/spaces/${spaceId}/calendar?action=idea`}
        >
          Save an idea
        </Link>
      </div>
    </div>
  );
}

export default function ActivityFeed({
  entries,
  timeFormat = "24h",
  spaceId,
  currentUserId,
  memberVisuals,
  totalCount,
  initialQuery = "",
}: ActivityFeedProps) {
  const hasHydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState(initialQuery);
  const storageKey = `${LAST_SEEN_STORAGE_PREFIX}${spaceId}:${currentUserId}`;
  // useSyncExternalStore only re-snapshots on subscribe events; same-tab writes
  // don't fire `storage`, so the dot stays visible for the whole session.
  const lastSeenIso = useSyncExternalStore(
    subscribeToStorage,
    () => readLastSeen(storageKey),
    () => null,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const newest = entries[0]?.createdAt;
    if (!newest || newest === lastSeenIso) return;
    const timer = window.setTimeout(() => {
      window.localStorage.setItem(storageKey, newest);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [entries, lastSeenIso, storageKey]);

  const filterMatcher = useMemo(
    () => FILTERS.find((filter) => filter.key === activeFilter) ?? FILTERS[0],
    [activeFilter],
  );
  const normalizedQuery = query.trim().toLowerCase();

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (!filterMatcher.matches(entry.type)) {
        return false;
      }
      if (normalizedQuery.length === 0) {
        return true;
      }
      const haystack = `${entry.target?.title ?? ""} ${entry.body ?? ""} ${entry.relatedIdea?.title ?? ""}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [entries, filterMatcher, normalizedQuery]);

  const grouped = useMemo(
    () => groupByDay(filteredEntries, hasHydrated),
    [filteredEntries, hasHydrated],
  );

  return (
    <>
      <h1 className="duet-serif duet-title mb-3">Activity</h1>
      <section className="mb-4 flex flex-col gap-2.5">
        <div
          aria-label="Activity type filter"
          className="grid grid-cols-3 gap-1 min-[360px]:flex min-[360px]:flex-wrap sm:gap-1.5"
          role="group"
        >
          {FILTERS.map((filter) => {
            const active = filter.key === activeFilter;
            return (
              <button
                aria-pressed={active}
                className={`min-h-11 min-w-11 flex-auto rounded-full border px-1.5 py-1.5 text-xs font-semibold transition sm:flex-none sm:px-3 sm:text-[13px] ${
                  active
                    ? "border-[#ba354b] bg-[#ba354b] text-white"
                    : "border-[var(--panel-border)] bg-white text-[var(--text-secondary)] hover:border-rose-300 hover:text-[var(--text-primary)]"
                }`}
                key={filter.key}
                onClick={() => setActiveFilter(filter.key)}
                type="button"
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <form
          action={`/spaces/${spaceId}/activity`}
          className="relative order-first flex items-center"
          method="get"
        >
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-tertiary)]"
          />
          <input
            aria-label="Search activity"
            name="q"
            className="min-h-11 w-full rounded-2xl border border-[#eddfd5] bg-white py-2 pl-10 pr-4 text-base text-[var(--text-primary)] outline-none transition focus:border-rose-400"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search activity"
            type="search"
            value={query}
          />
        </form>
      </section>

      {totalCount === 0 ? (
        <ActivityEmptyState spaceId={spaceId} />
      ) : filteredEntries.length === 0 ? (
        <div className="duet-card p-6">
          <EmptyState
            variant="activity"
            title="Nothing matches that filter"
            description={
              normalizedQuery
                ? "Try a different search or clear the filter."
                : "Try another filter to see more activity."
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.map((group) => (
            <div className="flex flex-col gap-2" key={group.key}>
              <DayHeader entries={group.items} />
              <div className="duet-card divide-y divide-[#f1e7df]">
                {group.items.map((entry, idx) => {
                  const isUnseen =
                    Boolean(lastSeenIso) &&
                    entry.createdAt > (lastSeenIso ?? "") &&
                    entry.actorId !== currentUserId;
                  const next = group.items[idx + 1];
                  const hasConnectorBelow =
                    entry.type === "idea_promoted" &&
                    Boolean(entry.relatedIdea?.id) &&
                    next?.type === "idea_saved" &&
                    next?.target?.id === entry.relatedIdea?.id;
                  return (
                    <ActivityRow
                      currentUserId={currentUserId}
                      entry={entry}
                      hasConnectorBelow={hasConnectorBelow}
                      isUnseen={isUnseen}
                      key={entry.id}
                      memberVisuals={memberVisuals}
                      spaceId={spaceId}
                      timeFormat={timeFormat}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

    </>
  );
}
