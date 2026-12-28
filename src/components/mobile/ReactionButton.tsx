"use client";

import { useState } from "react";
import { Check, Heart } from "lucide-react";
import { toast } from "sonner";

export default function ReactionButton({ active, onToggle, favorite = false }: {
  active: boolean;
  onToggle: () => Promise<boolean>;
  favorite?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(active);
  const [previous, setPrevious] = useState(active);
  if (previous !== active) {
    setPrevious(active);
    setSaved(active);
  }
  return (
    <button type="button" aria-label={favorite ? "Favorite memory" : "I’m in"}
      aria-pressed={saved} disabled={pending}
      className={favorite
        ? "absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-black/40 text-white"
        : "duet-action aria-pressed:bg-[#246b62]"}
      onClick={async () => {
        setPending(true);
        try {
          setSaved(await onToggle());
        } catch {
          toast.error("Couldn’t save your response. Try again.");
        } finally {
          setPending(false);
        }
      }}>
      {favorite ? <Heart size={19} fill={saved ? "#ea506b" : "none"} />
        : <><Check size={16} />{saved ? "You’re in" : "I’m in"}</>}
    </button>
  );
}
