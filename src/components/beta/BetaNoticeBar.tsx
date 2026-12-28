"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { FlaskConical, MessageSquareWarning, X } from "lucide-react";

const BETA_NOTICE_VERSION = "v1";

type BetaNoticeBarProps = {
  spaceId: string;
};

function subscribe() {
  return () => {};
}

export default function BetaNoticeBar({ spaceId }: BetaNoticeBarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const storageKey = `duet_beta_notice_${BETA_NOTICE_VERSION}_${spaceId}`;
  const storedDismissed = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(storageKey) === "1",
    () => false,
  );
  const [dismissedInSession, setDismissedInSession] = useState(false);

  const reportHref = useMemo(() => {
    const params = searchParams.toString();
    const from = params ? `${pathname}?${params}` : pathname;
    return `/feedback?from=${encodeURIComponent(from)}&spaceId=${encodeURIComponent(spaceId)}`;
  }, [pathname, searchParams, spaceId]);

  if (storedDismissed || dismissedInSession || pathname === `/spaces/${spaceId}/settings`) {
    return null;
  }

  return (
    <section className="animate-fade-in-up rounded-2xl border border-amber-200/90 bg-[linear-gradient(135deg,rgba(255,251,235,0.92),rgba(255,237,213,0.88))] px-4 py-3 shadow-[var(--shadow-sm)]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <FlaskConical className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-amber-900">Private Beta</p>
            {/* Secondary copy is desktop-only: on a phone this bar was ~118px of
                the first screen on every tab until dismissed. */}
            <p className="hidden text-xs text-amber-800/90 sm:block">
              Features are stable but still being tuned. Please report anything confusing or broken.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/spaces/${spaceId}/settings#beta-checklist`}
            className="hidden rounded-full border border-amber-300 bg-white/90 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-50 sm:inline-block"
          >
            Open checklist
          </Link>
          <Link
            href={reportHref}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800"
          >
            <MessageSquareWarning className="h-3.5 w-3.5" />
            Report issue
          </Link>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.localStorage.setItem(storageKey, "1");
              }
              setDismissedInSession(true);
            }}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-300 bg-white/90 text-amber-700 transition hover:bg-amber-50"
            aria-label="Dismiss beta notice"
            title="Dismiss beta notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
