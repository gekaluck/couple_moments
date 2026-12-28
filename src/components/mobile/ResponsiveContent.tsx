"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const query = "(min-width: 48rem)";
function subscribe(callback: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

// Only mount one set of place-photo loaders. A hidden desktop card would still
// request its Google photo on a phone, and vice versa.
export default function ResponsiveContent({ desktop, children }: {
  desktop?: ReactNode;
  children?: ReactNode;
}) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => null);
  if (wide === null) return null;
  return wide ? desktop : children;
}
