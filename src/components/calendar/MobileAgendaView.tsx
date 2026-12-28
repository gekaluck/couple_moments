"use client";

import { useState, useTransition } from "react";
import { Dialog } from "@headlessui/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { formatEventTime, shiftDateKey, type CalendarTimeFormat } from "@/lib/calendar";
import StoryCover from "@/components/mobile/StoryCover";

type AgendaEvent = {
  id: string;
  title: string;
  coverUrl: string | null;
  fallbackCoverUrl: string | null;
  placeId: string | null;
  dateTimeStartIso: string;
  dateTimeEndIso: string | null;
  timeIsSet: boolean;
  placeName: string | null;
  isPast: boolean;
};

type AgendaBlock = {
  id: string;
  title: string;
  startAtIso: string;
  endAtIso: string;
  creatorName: string;
  source?: string;
  editHref?: string | null;
  accentColor: string;
  accentSoft: string;
  accentText: string;
};

type AgendaDayData = {
  dateKey: string;
  events: AgendaEvent[];
  blocks: AgendaBlock[];
};


type Props = {
  days: AgendaDayData[];
  grid: string[];
  labels: string[];
  month: string;
  title: string;
  today: string;
  featuredDate?: string;
  timeFormat: CalendarTimeFormat;
  timeZone: string;
};

function fullDate(key: string) {
  return new Date(key + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric",
  });
}

export default function MobileAgendaView({
  days, grid, labels, month, title, today, featuredDate, timeFormat, timeZone,
}: Props) {
  const router = useRouter();
  const path = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const anchor = today.startsWith(month) ? today : month + "-01";
  const start = Math.floor(grid.indexOf(anchor) / 7) * 7;
  const currentWeek = grid.slice(start, start + 7);
  const defaultDay = featuredDate && currentWeek.includes(featuredDate) ? featuredDate : anchor;
  const selected = choice && grid.includes(choice) ? choice : defaultDay;
  const index = Math.floor(grid.indexOf(selected) / 7) * 7;
  const byDate = new Map(days.map(day => [day.dateKey, day]));
  const detail = byDate.get(selected);
  const time = (iso: string) => formatEventTime(new Date(iso), timeFormat, timeZone);

  function select(key: string) {
    startTransition(() => {
      setChoice(key);
      if (!key.startsWith(month)) {
        router.replace(`${path}?month=${key.slice(0, 7)}`, { scroll: false });
      }
    });
  }

  function move(direction: number) {
    if (!expanded) return select(shiftDateKey(selected, direction * 7));
    const first = month + "-01";
    const adjacent = shiftDateKey(first, direction > 0 ? 32 : -1);
    select(adjacent.slice(0, 7) + "-01");
  }

  const controls = (monthView: boolean) => (
    <div aria-busy={pending}>
      <div className="flex items-center">
        {monthView ? (
          <Dialog.Title className="duet-serif mr-auto text-[23px]">{title}</Dialog.Title>
        ) : (
          <button type="button" aria-label={`Open month, ${title}`} aria-haspopup="dialog"
            onClick={() => setExpanded(true)} className="mr-auto flex min-h-11 items-center gap-1.5 font-bold">
            {title}<ChevronDown size={17} color="#ba354b" />
          </button>
        )}
        <button className="min-h-11 px-2 text-[13px] font-semibold text-[#af3045]" disabled={pending}
          onClick={() => select(today)}>Today</button>
        {[-1, 1].map(direction => (
          <button key={direction} disabled={pending}
            aria-label={`${direction < 0 ? "Previous" : "Next"} ${monthView ? "month" : "week"}`}
            onClick={() => move(direction)} className="grid size-10 place-items-center last:-mr-2">
            {direction < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-7 text-center">
        {labels.map(label => <span key={label} className="text-xs text-[#664f44]">{label}</span>)}
        {(monthView ? grid : grid.slice(index, index + 7)).map(key => {
          const day = byDate.get(key);
          const plan = day?.events.some(event => !event.isPast);
          const block = day?.blocks[0];
          return (
            <button key={key} type="button" disabled={pending}
              className="relative grid h-[46px] place-items-center text-[15px] font-semibold"
              data-has-plan={Boolean(plan)} aria-current={key === today ? "date" : undefined}
              aria-pressed={key === selected}
              aria-label={fullDate(key) + (day?.events.length ? ", " + day.events.map(e => e.title).join(", ") : "") + (block ? ", busy" : "")}
              onClick={() => !expanded && choice === key ? setChoice(null) : select(key)}>
              <span className={`grid size-8 place-items-center rounded-full ${key === selected && (choice || expanded || key === featuredDate)
                ? "bg-[#ba354b] text-white shadow-sm"
                : key === today ? "bg-[#fae9e6] text-[#ad2940]" : monthView && !key.startsWith(month) ? "text-[#907d74]" : ""}`}>
                {Number(key.slice(-2))}
              </span>
              <span className="absolute bottom-0 flex gap-0.5">
                {!!day?.events.length && <span className={`size-1 rounded-full ${plan ? "bg-[#ba354b]" : "bg-[#987e6d]"}`} />}
                {block && <span className="h-1 w-2 rounded-full" style={{ background: block.accentColor }} />}
              </span>
            </button>
          );
        })}
      </div>
      {(monthView || (!expanded && choice)) && (
        <section className="mt-2 border-t border-[#efdfd5] pb-2" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-[15px]">{fullDate(selected).split(", ").slice(0, 2).join(", ")}</strong>
            <Link href={`${path}?month=${selected.slice(0, 7)}&new=${selected}`}
              onClick={() => setExpanded(false)} className="flex min-h-11 items-center gap-1 text-xs font-bold text-[#aa2941]">
              <Plus size={14} /> Add event
            </Link>
          </div>
          {!detail && <p className="text-sm text-[#77645a]">No plans yet</p>}
          {detail?.blocks.map(block => {
            const row = (
              <div className="mb-1 rounded-xl border-l-4 px-3 py-2 text-sm"
                style={{ background: block.accentSoft, color: block.accentText, borderColor: block.accentColor }}>
                <strong>{block.title}</strong> · {block.creatorName}
                <div className="text-xs">{block.source === "GOOGLE"
                  ? `${time(block.startAtIso)} – ${time(block.endAtIso)} · Google` : "All day"}</div>
              </div>
            );
            return block.editHref
              ? <Link key={block.id} href={block.editHref} onClick={() => setExpanded(false)}>{row}</Link>
              : <div key={block.id}>{row}</div>;
          })}
          {detail?.events.map(event => (
            <Link key={event.id} href={`/events/${event.id}`} className="flex items-center gap-3 py-1.5">
              <StoryCover tile {...event} sizeClass="size-13 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-bold">{event.title}</div>
                <div className="truncate text-xs text-[#725c51]">
                  {event.placeName && event.placeName + " · "}
                  {event.timeIsSet ? time(event.dateTimeStartIso) + (event.dateTimeEndIso ? " – " + time(event.dateTimeEndIso) : "") : "All day"}
                </div>
              </div>
              <ChevronRight size={16} />
            </Link>
          ))}
        </section>
      )}
    </div>
  );

  return (
    <section aria-label="Calendar" className="mt-2 border-b border-[#efdfd5] pb-2">
      {controls(false)}
      <Dialog open={expanded} onClose={() => setExpanded(false)} className="relative z-[70]">
        <div aria-hidden="true" className="fixed inset-0 bg-[#281b16]/35" />
        <div className="fixed inset-0 flex items-end justify-center">
          <Dialog.Panel className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-[#fffcf8] px-5 pb-[max(20px,env(safe-area-inset-bottom))] text-[#332822]">
            <div className="mx-auto my-3 h-1 w-10 rounded-full bg-[#e3d5ca]" />
            {expanded && controls(true)}
            <button className="duet-action mt-2 w-full" onClick={() => setExpanded(false)}>Back to week</button>
          </Dialog.Panel>
        </div>
      </Dialog>
    </section>
  );
}
