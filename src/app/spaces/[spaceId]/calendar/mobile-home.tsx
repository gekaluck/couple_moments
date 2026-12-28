"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CreateIdeaModal from "@/components/planning/CreateIdeaModal";
import { CalendarDays, CalendarPlus, ChevronRight, Lightbulb, MapPin } from "lucide-react";
import Modal from "@/components/Modal";
import StoryCover from "@/components/mobile/StoryCover";
import ReactionButton from "@/components/mobile/ReactionButton";
import { Initial } from "@/components/mobile/StoryMeta";

type Story = {
  id: string;
  title: string;
  placeId: string | null;
  placeName: string | null;
  coverUrl: string | null;
  fallbackCoverUrl: string | null;
  href: string;
  name: string;
  mine: boolean;
  note?: string | null;
};

type Plan = Story & { date: string; label: string };

type Props = {
  spaceId: string;
  today: string;
  plans: Plan[];
  ideas: Story[];
  confirmed: boolean;
  partnerIn?: string;
  onConfirm: () => Promise<boolean>;
  onSuggest: (date: string, time: string) => Promise<string>;
  children: ReactNode;
  autoOpenIdea: boolean;
  onCreateIdea: (data: FormData) => Promise<void>;
  mapsApiKey?: string;
};

function PlanActions({ plan, today, confirmed, onConfirm, onSuggest, onPosted }: Pick<Props,
  "today" | "confirmed" | "onConfirm" | "onSuggest"> & { plan: Plan; onPosted: (body: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <div className="duet-actions">
      <ReactionButton active={confirmed} onToggle={onConfirm} />
      <button className="duet-action secondary" onClick={() => setOpen(true)}>Suggest a time</button>
      <Modal isOpen={open} title="Suggest a time" onClose={() => setOpen(false)}>
        <form className="grid gap-4" onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setError(false);
          setPending(true);
          try {
            const body = await onSuggest(String(data.get("date")), String(data.get("time")));
            onPosted(body);
            setOpen(false);
          } catch {
            setError(true);
          } finally {
            setPending(false);
          }
        }}>
          <p className="text-sm">Post a suggestion in the comments. The plan stays at its current time.</p>
          <label>Suggested day
            <input type="date" name="date" className="mt-1 block w-full rounded-xl border p-3"
              defaultValue={plan.date < today ? today : plan.date} min={today} required />
          </label>
          <label>Suggested time
            <input type="time" name="time" className="mt-1 block w-full rounded-xl border p-3" required />
          </label>
          {error && <p role="alert">Couldn’t post that time. Check the date and try again.</p>}
          <button className="duet-action" disabled={pending}>Send suggestion</button>
        </form>
      </Modal>
    </div>
  );
}

export default function MobileHome({ children, plans, ideas, spaceId, partnerIn, autoOpenIdea, onCreateIdea, mapsApiKey, ...actions }: Props) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [skip, setSkip] = useState(0);
  const [all, setAll] = useState(false);
  const [posted, setPosted] = useState<{ id: string; body: string; previous?: string | null } | null>(null);
  const plan = plans[0];
  // Show the server-confirmed comment while the route refresh catches up.
  const story = posted && plan?.id === posted.id && plan.note === posted.previous
    ? { ...plan, mine: true, name: "You", note: posted.body }
    : plan ?? ideas[skip];
  const moreIdeas = plan ? ideas : ideas.filter(idea => idea.id !== story?.id);
  const path = `/spaces/${spaceId}/calendar`;
  return (
    <div className="mx-auto w-full max-w-lg text-[#332822] md:hidden">
      <CreateIdeaModal isOpen={creating || autoOpenIdea} mapsApiKey={mapsApiKey} onSubmit={onCreateIdea}
        onClose={() => {
          setCreating(false);
          if (autoOpenIdea) router.replace(path, { scroll: false });
        }} />
      <h1 className="duet-serif duet-title mb-3">What’s ahead</h1>
      {story ? (
        <article className="duet-card">
          <Link href={story.href} aria-label={`Open ${story.title}`}>
            <StoryCover {...story} sizeClass="aspect-[1.75] min-h-44 w-full">
              <span className="duet-pill">
                {plan ? <CalendarDays size={15} color="#ba354b" /> : <Lightbulb size={15} color="#ba354b" />}
                <span className="truncate">{plan ? plan.label : story.mine ? "Your idea" : story.name + "’s idea"}</span>
              </span>
              <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                <h2 className="duet-serif line-clamp-2 text-[28px] leading-[1.08] [overflow-wrap:anywhere]">{story.title}</h2>
                {story.placeName && <div className="mt-1.5 flex items-center gap-1.5 text-xs font-bold">
                  <MapPin size={14} /><span className="truncate">{story.placeName}</span>
                </div>}
              </div>
            </StoryCover>
          </Link>
          <div className="px-3.5 pb-3.5">
            <Link href={story.href} className="flex min-h-[52px] items-center gap-2 py-2 text-sm">
              <Initial name={story.name} mine={story.mine} />
              <span className="min-w-0 truncate">
                <strong>{story.mine ? "You" : story.name}</strong>{" "}
                {story.note ? "“" + story.note + "”" : plan ? "planned this" : "saved this idea"}
              </span>
            </Link>
            {partnerIn && <p className="mb-2 truncate text-sm font-semibold text-[#246b62]">{partnerIn} is in</p>}
            {plan ? <PlanActions key={plan.id} plan={plan} {...actions}
              onPosted={body => setPosted({ id: plan.id, body, previous: plan.note })} /> : (
              <div className="duet-actions">
                <Link className="duet-action" href={story.href + "?schedule=1"}><CalendarPlus size={16} />Pick a day</Link>
                <button className="duet-action secondary" onClick={() => setSkip(skip + 1)}>Maybe later</button>
              </div>
            )}
          </div>
        </article>
      ) : (
        <div className="duet-card p-5">
          <p className="duet-serif mb-4 text-xl">What would you like to do together?</p>
          <div className="duet-actions">
            <Link className="duet-action" href={path + "?new=" + actions.today}>Plan a date</Link>
            <button className="duet-action secondary" onClick={() => setCreating(true)}>Save an idea</button>
          </div>
        </div>
      )}
      {children}
      {!!moreIdeas.length && (
        <section className="mt-1">
          <div className="flex min-h-11 items-center justify-between">
            <h2 className="duet-section-title">{!plan && story ? "More ideas" : "Ideas for us"}</h2>
            {moreIdeas.length > 2 && <button className="flex h-11 items-center gap-1 text-[13px] font-semibold text-[#ae2a42]"
              aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show less" : "All " + moreIdeas.length}<ChevronRight size={14} className={all ? "-rotate-90" : ""} />
            </button>}
          </div>
          <div className="mt-1 grid grid-cols-2 gap-2.5">
            {moreIdeas.slice(0, all ? undefined : 2).map(idea => (
              <Link key={idea.id} href={idea.href}>
                <StoryCover tile {...idea} sizeClass="aspect-[1.72] min-h-24 rounded-[15px]">
                  <div className="absolute inset-x-0 bottom-0 p-2.5 text-white">
                    <div className="truncate text-sm font-bold">{idea.title}</div>
                    <div className="truncate text-[11px] font-semibold">Saved by {idea.mine ? "you" : idea.name}</div>
                  </div>
                </StoryCover>
              </Link>
            ))}
          </div>
        </section>
      )}
      {plans.length > 1 && <section className="mt-5">
        <h2 className="duet-section-title mb-1">Coming up</h2>
        {plans.slice(1).map(item => <Link key={item.id} href={item.href} className="flex items-center gap-3 py-2">
          <StoryCover tile {...item} sizeClass="size-14 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{item.title}</div>
            <div className="text-xs text-[#705b50]">{item.label}</div>
          </div>
          <ChevronRight size={16} />
        </Link>)}
      </section>}
    </div>
  );
}
