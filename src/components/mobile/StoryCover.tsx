"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import PlanningCover from "@/components/planning/PlanningCover";
import { loadPlacePhotoUrls } from "@/lib/place-photos-client";

type StoryCoverProps = {
  coverUrl: string | null;
  fallbackCoverUrl: string | null;
  placeId: string | null;
  title: string;
  children?: ReactNode;
  sizeClass?: string;
  tile?: boolean;
};

// Decorative covers for missing photos. The title keeps the palette stable
// when a filtered album changes order.
const palettes = [
  ["#e3af88", "#c67458", "#873e49", "#592537"],
  ["#a2cbc2", "#679b91", "#356c66", "#153e41"],
  ["#a8aacd", "#8e83ac", "#585382", "#393054"],
  ["#e2bb82", "#d8944e", "#9d5f3c", "#603724"],
  ["#b0c4dc", "#839eb9", "#425f7a", "#21344d"],
];

function Landscape({ title }: { title: string }) {
  const seed = Array.from(title).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  const [sky, far, mid, near] = palettes[seed % palettes.length];
  return (
    <svg aria-hidden="true" viewBox="0 0 200 130" preserveAspectRatio="xMidYMid slice" className="size-full">
      <rect width="200" height="130" fill={sky} />
      <g transform={seed % 2 ? "translate(200,0) scale(-1,1)" : undefined}>
        <circle cx="132" cy="44" r="21" fill="#fff1cd" />
        <path d="M0 64 Q50 25 89 55 T200 45 V130 H0Z" fill={far} />
        <path d="M0 70 Q48 83 120 59 T200 67 V130 H0Z" fill={mid} />
        <path d="M0 61 C78 58 92 105 200 72 V130 H0Z" fill={near} />
        <path d="M65 33q6 0 8 5q2-5 8-5m4-8q4 0 6 4q1-4 6-4" fill="none" stroke={near} strokeLinecap="round" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

export default function StoryCover({
  coverUrl,
  fallbackCoverUrl,
  placeId,
  title,
  children,
  tile,
  sizeClass = "aspect-[16/10] w-full",
}: StoryCoverProps) {
  const [resolvedCoverUrl, setResolvedCoverUrl] = useState<string | null>(null);
  const [dynamicCoverState, setDynamicCoverState] = useState<{
    placeId: string | null;
    url: string | null;
    loaded: boolean;
  }>({ placeId: null, url: null, loaded: false });
  const uploadedCoverCandidates = useMemo(
    () =>
      [coverUrl]
        .map((url) => url?.trim() ?? "")
        .filter(
          (url, index, list) =>
            /^https?:\/\//i.test(url) && list.indexOf(url) === index,
        ),
    [coverUrl],
  );
  const activeCoverUrl =
    resolvedCoverUrl && uploadedCoverCandidates.includes(resolvedCoverUrl)
      ? resolvedCoverUrl
      : dynamicCoverState.loaded && dynamicCoverState.placeId === placeId
        ? dynamicCoverState.url ?? fallbackCoverUrl
        : uploadedCoverCandidates[0] ?? fallbackCoverUrl;
  const isResolvingCover = Boolean(
    !resolvedCoverUrl &&
      (uploadedCoverCandidates.length > 0 || placeId) &&
      !(dynamicCoverState.loaded && dynamicCoverState.placeId === placeId),
  );

  useEffect(() => {
    let cancelled = false;

    const loadFreshFallback = async () => {
      if (!placeId) {
        if (!cancelled) {
          setResolvedCoverUrl(null);
          setDynamicCoverState({ placeId: null, url: null, loaded: true });
        }
        return;
      }
      const freshUrls = await loadPlacePhotoUrls(placeId, {
        limit: 1,
        maxWidth: 600,
        maxHeight: 600,
      }).catch(() => []);
      if (!cancelled) {
        setResolvedCoverUrl(null);
        setDynamicCoverState({ placeId, url: freshUrls[0] ?? null, loaded: true });
      }
    };

    const probe = (index: number) => {
      if (index >= uploadedCoverCandidates.length) {
        void loadFreshFallback();
        return;
      }

      const image = new Image();
      image.onload = () => {
        if (!cancelled) {
          setResolvedCoverUrl(uploadedCoverCandidates[index]);
        }
      };
      image.onerror = () => probe(index + 1);
      image.src = uploadedCoverCandidates[index];
    };

    if (uploadedCoverCandidates.length === 0) {
      void loadFreshFallback();
    } else {
      probe(0);
    }

    return () => {
      cancelled = true;
    };
  }, [placeId, uploadedCoverCandidates]);

  return (
    <PlanningCover
      src={activeCoverUrl}
      fallback={tile ? <Landscape title={title} /> : null}
      alt={`${title} cover`}
      className={sizeClass}
      isLoading={isResolvingCover}
    >
      {children}
    </PlanningCover>
  );
}
