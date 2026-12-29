import Link from "next/link";
import { ArrowLeft, CalendarDays, Globe, Heart, Lightbulb, MapPin } from "lucide-react";
import PlacePhotoStrip from "@/components/events/PlacePhotoStrip";
import StoryCover from "./StoryCover";

type Place = {
  placeId: string | null;
  placeName: string | null;
  placeAddress: string | null;
};

export function DetailCover({ story, kind, coverUrl = null, fallbackCoverUrl, backHref, backLabel }: {
  story: Place & { title: string };
  kind: "Idea" | "Plan" | "Memory";
  coverUrl?: string | null;
  fallbackCoverUrl: string | null;
  backHref: string;
  backLabel: string;
}) {
  const Icon = kind === "Idea" ? Lightbulb : kind === "Plan" ? CalendarDays : Heart;
  return (
    <div className="relative isolate flex min-h-56 flex-col justify-between gap-14 p-4 text-white md:min-h-72 md:p-6">
      <div className="absolute inset-0 -z-10">
        <StoryCover tile title={story.title} coverUrl={coverUrl} placeId={story.placeId}
          fallbackCoverUrl={fallbackCoverUrl} sizeClass="size-full" />
      </div>
      <div className="flex items-center justify-between">
        <Link aria-label={backLabel} href={backHref}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-black/45 text-sm font-semibold hover:bg-black/60 md:px-4">
          <ArrowLeft size={19} /><span className="hidden md:inline">{backLabel}</span>
        </Link>
        <span className="flex items-center gap-1.5 rounded-full bg-[#fffaf4] px-3 py-2 text-xs font-bold text-[#332822]">
          <Icon size={15} color="#ba354b" />{kind}
        </span>
      </div>
      <div className="px-1 pb-1 drop-shadow-md">
        <h1 className="duet-serif text-[32px] leading-[1.08] [overflow-wrap:anywhere] md:text-[40px]">{story.title}</h1>
        {story.placeName && <div className="mt-2 flex items-center gap-1 text-sm font-semibold">
          <MapPin size={15} /><span className="truncate">{story.placeName}</span>
        </div>}
      </div>
    </div>
  );
}

export function StoryDescription({ description, tags, hideMobileDescription }: {
  description: string | null;
  tags: string[];
  hideMobileDescription?: boolean;
}) {
  return (
    <>
      {description && <p className={`whitespace-pre-wrap text-[15px] leading-relaxed [overflow-wrap:anywhere] ${hideMobileDescription ? "hidden md:block" : ""}`}>{description}</p>}
      {tags.length > 0 && <div className="flex flex-wrap gap-1.5">
        {tags.map(tag => <span key={tag} className="rounded-full bg-[#f8efe7] px-3 py-1 text-xs font-semibold text-[#775542] [overflow-wrap:anywhere]">{tag}</span>)}
      </div>}
    </>
  );
}

export function PlaceDetails({ place, placeLink, placeWebsite, placePhotoUrls, placeOpeningHours, staticMapUrl }: {
  place: Place;
  placeLink?: string | null;
  placeWebsite?: string | null;
  placePhotoUrls: string[] | null;
  placeOpeningHours: string[] | null;
  staticMapUrl?: string | null;
}) {
  if (!place.placeName && !place.placeAddress && !place.placeId) return null;
  const today = new Date().toLocaleDateString("en-US", { weekday: "long" });
  const hours = placeOpeningHours?.find(line => line.startsWith(today));
  return (
    <section className="duet-card space-y-3 p-4 text-sm md:p-6">
      <div className="flex items-start gap-3">
        <MapPin size={19} className="mt-0.5 shrink-0 text-[#ba354b]" />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h2 className="text-base font-bold">{place.placeName || "Location"}</h2>
          {place.placeAddress && <p className="mt-0.5 text-[#715b51]">{place.placeAddress}</p>}
          <div className="flex flex-wrap gap-x-5 font-semibold text-[#ab2840]">
            {placeLink && <a className="inline-flex min-h-11 items-center" href={placeLink} target="_blank" rel="noreferrer">Open in Maps</a>}
            {placeWebsite && <a className="inline-flex min-h-11 items-center gap-1" href={placeWebsite} target="_blank" rel="noreferrer"><Globe size={14} />Visit website</a>}
          </div>
        </div>
      </div>
      {!!placeOpeningHours?.length && <details className="border-t border-[#efe1d9] text-[#715b51]">
        <summary className="cursor-pointer py-3 font-semibold">{hours ? "Today · " + hours.slice(hours.indexOf(":") + 1) : "View hours"}</summary>
        <ul className="space-y-1">{placeOpeningHours.map(line => <li key={line}>{line}</li>)}</ul>
      </details>}
      {staticMapUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="max-h-52 w-full rounded-2xl object-cover" alt={place.placeName || "Event location"} src={staticMapUrl} />
      )}
      {(place.placeId || !!placePhotoUrls?.length) && <PlacePhotoStrip
        photoUrls={placePhotoUrls ?? []} placeId={place.placeId} alt={place.placeName || "Place photo"} />}
    </section>
  );
}
