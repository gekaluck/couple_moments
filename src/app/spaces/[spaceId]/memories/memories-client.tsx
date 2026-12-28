"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MapPin, Search, Sparkles, Repeat2, Images, Heart, X } from "lucide-react";

import ReactionButton from "@/components/mobile/ReactionButton";
import ResponsiveContent from "@/components/mobile/ResponsiveContent";
import { Initial, photoCount } from "@/components/mobile/StoryMeta";
import EmptyState from "@/components/ui/EmptyState";
import MemoryCover from "@/components/mobile/StoryCover";
import LocalTime from "@/components/time/LocalTime";


const CalendarIcon = () => (
  <svg
    aria-hidden="true"
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
  >
    <rect x="3" y="5" width="18" height="16" rx="2" strokeWidth="1.5" />
    <path d="M8 3v4M16 3v4M3 10h18" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

type Memory = {
  id: string;
  title: string;
  description: string | null;
  dateTimeStart: string;
  day: string;
  count: number;
  favorite: boolean;
  tags: string[];
  placeId: string | null;
  placeName: string | null;
  coverUrl: string | null;
  fallbackCoverUrl: string | null;
};

type MemoriesClientProps = {
  memories: Memory[];
  highlight: { event: Memory; label: string; quote?: string; name: string; mine: boolean } | null;
  onFavorite: () => Promise<boolean>;
  spaceId: string;
};

function dateLabel(day: string, options: Intl.DateTimeFormatOptions) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

function memoryLink(event: Memory) {
  return `/events/${event.id}?from=memories`;
}

function MemoryHighlight({ highlight, spaceId, onFavorite }: Omit<MemoriesClientProps, "memories">) {
  if (!highlight) return null;
  const { event, label, quote, name, mine } = highlight;
  return (
    <article className="duet-card">
      <div className="relative">
        <Link href={memoryLink(event)} aria-label={`Open ${event.title}`}>
          <MemoryCover {...event} sizeClass="aspect-[1.8] min-h-44">
            <span className="duet-pill"><Sparkles size={15} color="#ba354b" />{label}</span>
            <div className="absolute inset-x-0 bottom-0 p-5 text-white">
              <h2 className="duet-serif line-clamp-2 text-[28px] leading-[1.08] [overflow-wrap:anywhere]">{event.title}</h2>
              <p className="mt-1.5 truncate text-xs font-semibold">
                {dateLabel(event.day, { month: "short", day: "numeric", year: "numeric" })}
                {event.placeName && " · " + event.placeName}
              </p>
            </div>
          </MemoryCover>
        </Link>
        <ReactionButton key={event.id} favorite active={event.favorite} onToggle={onFavorite} />
      </div>
      <div className="p-3.5">
        {quote ? (
          <>
            <blockquote className="duet-serif line-clamp-3 text-[19px] leading-tight [overflow-wrap:anywhere]">“{quote}”</blockquote>
            <div className="mb-2 mt-1 flex items-center gap-2 text-xs">
              <Initial name={name} mine={mine} /><strong>{mine ? "You" : name}</strong>
              {event.count > 0 && <span>· {photoCount(event.count)}</span>}
            </div>
          </>
        ) : <p className="duet-serif mb-3 text-lg">What do you remember most?</p>}
        <div className="duet-actions">
          <Link className="duet-action" href={`/spaces/${spaceId}/calendar?repeat=${event.id}`}><Repeat2 size={15} />Do this again</Link>
          <Link className="duet-action secondary" href={memoryLink(event) + "&note=1"}>Add a note</Link>
        </div>
      </div>
    </article>
  );
}

function MonthAlbum({ items, total, wide }: { items: Memory[]; total: number; wide: boolean }) {
  return (
    <section className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="duet-serif text-[23px]">{dateLabel(items[0].day, { month: "long", year: "numeric" })}</h2>
        <span className="text-xs text-[#786459]">{total} {total === 1 ? "memory" : "memories"}</span>
      </div>
      <div className="grid auto-rows-[clamp(86px,23vw,135px)] grid-cols-2 gap-2">
        {items.map((event, index) => {
          const large = index === 0 && items.length % 2 === 1;
          const banner = large && (wide || items.length === 1);
          return (
            <Link key={event.id} href={memoryLink(event)} aria-label={`Open ${event.title}`}
              className={large ? (banner ? "col-span-2 row-span-2" : "row-span-2") : ""}>
              <MemoryCover tile {...event} sizeClass="h-full rounded-[15px]">
                {event.count > 0 && <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/50 px-2 py-1 text-[10px] font-bold text-white">
                  <Images size={12} />{event.count}
                </span>}
                <div className="absolute inset-x-0 bottom-0 p-2.5 text-white">
                  <div className="text-[11px] font-semibold">{dateLabel(event.day, { month: "short", day: "numeric" })}</div>
                  <div className={`truncate leading-tight ${banner ? "duet-serif text-[24px]" : "text-sm font-bold"}`}>{event.title}</div>
                </div>
              </MemoryCover>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default function MemoriesClient({ memories, spaceId, highlight, onFavorite }: MemoriesClientProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const [savedFavorite, setSavedFavorite] = useState<{ id: string; value: boolean } | null>(null);
  async function saveFavorite() {
    const value = await onFavorite();
    if (highlight) setSavedFavorite({ id: highlight.event.id, value });
    return value;
  }
  const [year, setYear] = useState("all");
  const [tag, setTag] = useState("all");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(12);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const years = useMemo(
    () =>
      Array.from(
        new Set(memories.map((event) => Number(event.day.slice(0, 4)))),
      ).sort((a, b) => b - a),
    [memories],
  );
  const tags = useMemo(
    () =>
      Array.from(new Set(memories.flatMap((event) => event.tags))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [memories],
  );

  const filtered = memories
    .filter((event) => {
      const matchesYear =
        year === "all" ||
        event.day.slice(0, 4) === year;
      const matchesTag = tag === "all" || event.tags.includes(tag);
      const matchesSearch =
        search.trim() === "" ||
        [event.title, event.description, event.placeName, ...event.tags, event.day,
          dateLabel(event.day, { month: "long", year: "numeric", day: "numeric" })]
          .some(field => field?.toLowerCase().includes(search.trim().toLowerCase()));
      const liked = savedFavorite?.id === event.id ? savedFavorite.value : event.favorite;
      return (!favorites || liked) && matchesYear && matchesTag && matchesSearch;
    })
    .sort((a, b) => new Date(b.dateTimeStart).getTime() - new Date(a.dateTimeStart).getTime());
  const hasActiveFilters = favorites || year !== "all" || tag !== "all" || search.trim() !== "";
  const memoriesCountLabel = hasActiveFilters
    ? `Showing ${filtered.length} of ${memories.length}`
    : `${memories.length} ${memories.length === 1 ? "memory" : "memories"}`;
  const visibleMemories = filtered.slice(0, visibleCount);
  const featured = hasActiveFilters || searchOpen || !highlight ? null
    : savedFavorite?.id === highlight.event.id
      ? { ...highlight, event: { ...highlight.event, favorite: savedFavorite.value } }
      : highlight;
  const visibleIds = new Set(visibleMemories.map(item => item.id));
  const album = filtered.filter(event => event.id !== featured?.event.id);
  const months = new Map<string, Memory[]>();
  for (const event of album) {
    const key = event.day.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key)!.push(event);
  }
  const hasMoreMemories = visibleCount < filtered.length;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMoreMemories) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisibleCount((count) => Math.min(count + 12, filtered.length));
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [filtered.length, hasMoreMemories, visibleCount]);

  return (
    <div>
      <ResponsiveContent desktop={
      <div className="page-enter-stagger">
      <section className="surface-muted p-3.5 md:p-6">
        <div>
          {/* One count, not three: the kicker count and permanent subtitle
              duplicated the headline; a count only matters while filtering. */}
          <p className="section-kicker uppercase tracking-[0.18em]">Memories</p>
          <h2 className="text-xl font-semibold text-[var(--text-primary)] font-[var(--font-display)] md:text-2xl">
            Revisit your highlights
          </h2>
          {hasActiveFilters ? (
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {memoriesCountLabel}
            </p>
          ) : null}
        </div>
        <div className="mt-3">
          <div className="flex h-11 items-center rounded-2xl border border-[var(--panel-border)] bg-white/70 p-1 shadow-[var(--shadow-xs)] transition focus-within:border-rose-300 focus-within:bg-white/90">
            <div className="relative flex h-full min-w-0 flex-1 items-center">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                >
                  <circle cx="11" cy="11" r="8" strokeWidth="1.5" />
                  <path d="m21 21-4.35-4.35" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>
              <input
                aria-label="Search memories"
                className="h-full min-w-0 w-full bg-transparent py-2 pl-9 pr-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
                placeholder="Search memories"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(12);
                }}
              />
            </div>
            <div className="relative flex h-8 w-[106px] shrink-0 items-center border-l border-[var(--panel-border)]">
              <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--accent-strong)]">
                <CalendarIcon />
              </span>
              <select
                aria-label="Filter memories by year"
                className="h-full w-full cursor-pointer appearance-none bg-transparent py-1 pl-8 pr-6 text-xs font-semibold leading-none text-[var(--text-secondary)] outline-none"
                onChange={(event) => {
                  setYear(event.target.value);
                  setVisibleCount(12);
                }}
                value={year}
              >
                <option value="all">All years</option>
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute right-2 h-3 w-3 text-[var(--text-tertiary)]"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="m3 4.5 3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          {/* The tag chips below are the single tag filter — the old "All
              tags" dropdown duplicated them on desktop. */}
          {tags.length > 0 ? (
            <div className="scrollbar-none -mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 md:flex-wrap md:overflow-visible">
              <button
                className={`min-h-8 shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  tag === "all"
                    ? "border-rose-300 bg-rose-100 text-rose-700"
                    : "border-[var(--panel-border)] bg-white/70 text-[var(--text-tertiary)] hover:border-rose-300 hover:text-rose-700"
                }`}
                onClick={() => {
                  setTag("all");
                  setVisibleCount(12);
                }}
                type="button"
              >
                All
              </button>
              {tags.map((value) => (
                <button
                  key={value}
                  className={`min-h-8 shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    tag === value
                      ? "border-rose-300 bg-rose-100 text-rose-700"
                      : "border-[var(--panel-border)] bg-white/70 text-[var(--text-tertiary)] hover:border-rose-300 hover:text-rose-700"
                  }`}
                  onClick={() => {
                    setTag(value);
                    setVisibleCount(12);
                  }}
                  type="button"
                >
                  {value}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>
      {/* Desktop uses the full container width as a grid — the old
          single-column max-w-4xl rows were ~1100px of mostly whitespace. */}
      <div className="stagger-children mt-4 flex flex-col gap-4 md:grid md:grid-cols-2 xl:grid-cols-3">
        {visibleMemories.map((event) => {
          const visibleTags = event.tags.slice(0, 2);
          const hiddenTagCount = Math.max(event.tags.length - visibleTags.length, 0);
          return (
            <div
              key={event.id}
              className="group/memory surface relative flex h-full flex-col overflow-hidden p-0 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
            >
              <Link
                href={`/events/${event.id}?from=memories&spaceId=${encodeURIComponent(spaceId)}`}
                aria-label={`Open ${event.title}`}
                className="absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-400"
              />
              <MemoryCover
                coverUrl={event.coverUrl}
                fallbackCoverUrl={event.fallbackCoverUrl}
                placeId={event.placeId}
                title={event.title}
                sizeClass="aspect-[4/3] w-full"
              >
                {visibleTags.length > 0 ? (
                  <div className="absolute right-3 top-3 flex max-w-[65%] items-center justify-end gap-1.5">
                    {visibleTags.map((value) => (
                      <span
                        key={value}
                        className="min-w-0 truncate rounded-full border border-white/40 bg-black/30 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md"
                      >
                        {value}
                      </span>
                    ))}
                    {hiddenTagCount > 0 ? (
                      <span className="shrink-0 rounded-full border border-white/40 bg-black/30 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                        +{hiddenTagCount}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {/* Title and meta ride the scrim so the photo keeps the card. */}
                <div className="absolute inset-x-0 bottom-0 flex min-w-0 flex-col gap-1 p-4 text-white">
                  <h2 className="break-words text-lg font-semibold leading-snug tracking-[-0.015em] line-clamp-2 [overflow-wrap:anywhere] drop-shadow-[0_1px_8px_rgba(0,0,0,0.5)] md:text-xl md:font-[var(--font-display)]">
                    {event.title}
                  </h2>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/85">
                    <span className="inline-flex shrink-0 items-center gap-1.5">
                      <CalendarIcon />
                      <LocalTime
                        options={{ month: "short", day: "numeric", year: "numeric" }}
                        value={event.dateTimeStart}
                      />
                    </span>
                    {event.placeName ? (
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span aria-hidden="true">·</span>
                        <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 truncate">{event.placeName}</span>
                      </span>
                    ) : null}
                  </div>
                </div>
              </MemoryCover>
            </div>
          );
        })}
      </div>
      </div>
      }>
        <div className="mx-auto w-full max-w-lg text-[#332822]">
          <div className="mb-3 flex items-center gap-1">
            <h1 className="duet-serif duet-title mr-auto">Memories</h1>
            <button aria-label="Search memories" aria-expanded={searchOpen} className="grid size-11 place-items-center"
              onClick={() => {
                setSearchOpen(!searchOpen);
                setSearch("");
                setTag("all");
                setFavorites(false);
                setVisibleCount(12);
              }}>
              {searchOpen ? <X size={20} /> : <Search size={20} />}
            </button>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-3"><CalendarIcon /></span>
              <select className="h-10 appearance-none rounded-full border border-[#ebdcd4] bg-white pl-9 pr-3 text-[13px] font-semibold"
                aria-label="Filter memories by year" value={year}
                onChange={e => { setYear(e.target.value); setVisibleCount(12); }}>
                <option value="all">All years</option>
                {years.map(value => <option key={value}>{value}</option>)}
              </select>
            </div>
          </div>
          {searchOpen && <div className="mb-3">
            <input type="search" aria-label="Search memories" placeholder="Search dates, places, tags" autoFocus
              className="mb-2 min-h-11 w-full rounded-2xl bg-[#f4ede7] px-4 text-base"
              value={search} onChange={e => { setSearch(e.target.value); setVisibleCount(12); }} />
            <div className="flex items-center gap-2">
              <button aria-pressed={favorites} onClick={() => { setFavorites(!favorites); setVisibleCount(12); }}
                className="flex h-10 items-center gap-1 rounded-full border border-[#ebdcd4] px-3 text-sm aria-pressed:bg-rose-100">
                <Heart size={14} /> Favorites
              </button>
              {tags.length > 0 && <select className="h-10 min-w-0 rounded-full border border-[#ebdcd4] px-3 text-sm"
                aria-label="Filter memories by tag" value={tag} onChange={e => { setTag(e.target.value); setVisibleCount(12); }}>
                <option value="all">All tags</option>
                {tags.map(value => <option key={value}>{value}</option>)}
              </select>}
            </div>
          </div>}
          <MemoryHighlight highlight={featured} spaceId={spaceId} onFavorite={saveFavorite} />
          {Array.from(months.entries()).map(([key, items], index) => {
            const shown = items.filter(item => visibleIds.has(item.id));
            return shown.length ? <MonthAlbum key={key} items={shown} total={items.length} wide={index % 2 === 1} /> : null;
          })}
        </div>
      </ResponsiveContent>
      {!filtered.length && <div className="surface mt-4 p-6">
        <EmptyState variant="memories" title={hasActiveFilters ? "No matching memories" : "No memories yet"}
          description={hasActiveFilters ? "Try a different search or filter." : "Your past dates will appear here. Add a date from the past to start your album."} />
      </div>}
      {hasMoreMemories ? (
        <div ref={loadMoreRef} className="py-6 text-center text-xs font-medium text-[var(--text-tertiary)]">
          Loading more memories...
        </div>
      ) : filtered.length > 0 ? (
        <div className="py-6 text-center text-xs font-medium text-[var(--text-tertiary)]">
          You&apos;re caught up.
        </div>
      ) : null}
    </div>
  );
}
