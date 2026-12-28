"use client";

import { useOptimistic, useTransition, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";

type Props = {
  label: string;
  icon: ReactNode;
  value: string;
  options: Record<string, string>;
  saveAction: (value: string) => Promise<void>;
};

export default function CalendarPreference({ label, icon, value, options, saveAction }: Props) {
  const [pending, startTransition] = useTransition();
  const [choice, setChoice] = useOptimistic(value);

  function change(next: string) {
    startTransition(async () => {
      setChoice(next);
      try {
        await saveAction(next);
        toast.success("Saved on this device", { id: "calendar-preference", duration: 1800 });
      } catch {
        toast.error("Couldn’t save your preference. Please try again.");
      }
    });
  }

  return (
    <label className="relative flex min-h-[53px] items-center gap-2.5 px-3.5 py-2 text-sm font-semibold hover:bg-[#fffcf8] focus-within:ring-2 focus-within:ring-[#b13349] focus-within:ring-inset">
      <span className="shrink-0 text-[#826a60]">{icon}</span>
      <span className="mr-auto">{label}</span>
      <span aria-hidden className="text-right text-[13px] font-medium text-[#755e54]">{options[choice]}</span>
      <ChevronRight size={16} className="shrink-0 text-[#8d786c]" />
      <select
        aria-label={label}
        value={choice}
        onChange={(event) => change(event.target.value)}
        disabled={pending}
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
      >
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}
