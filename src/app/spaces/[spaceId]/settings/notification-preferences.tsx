"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import type { PreferenceKey, Preferences, Topic } from "@/lib/notifications/policy";
import SettingsDisclosure from "./settings-disclosure";

const topics: Record<Topic, string> = {
  newPlans: "New plans and invitations",
  planChanges: "Changes and cancellations",
  responses: "Replies and suggested times",
  ideas: "New ideas",
  comments: "Comments",
  dayBefore: "Day-before reminders",
  memoryFollowUps: "Reminders to add a memory",
};

type Props = {
  preferences: Preferences;
  demo: boolean;
  live: boolean;
  saveAction: (key: PreferenceKey, enabled: boolean) => Promise<Preferences>;
};

export default function NotificationPreferences({ preferences, demo, live, saveAction }: Props) {
  const [values, setValues] = useState(preferences);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const pending = status === "saving";
  const keys = Object.keys(topics) as Topic[];
  const count = keys.filter(key => values[key]).length;
  const summary = demo ? "Demo" : !values.emailEnabled || !count ? "Email off" : `${count} selected`;

  function toggle(key: PreferenceKey, label: string) {
    const muted = key !== "emailEnabled" && !values.emailEnabled;
    return (
      <button key={key} type="button" role="switch" aria-checked={values[key]}
        aria-disabled={pending || muted}
        disabled={muted}
        className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left font-medium disabled:text-[#836f65] focus-visible:outline-offset-[-2px]"
        onClick={async () => {
          if (pending) return;
          const enabled = !values[key];
          setStatus("saving");
          setValues({ ...values, [key]: enabled });
          try {
            setValues(await saveAction(key, enabled));
            setStatus("saved");
          } catch {
            setValues(values);
            setStatus("error");
          }
        }}
      >
        <span className={key === "emailEnabled" ? "font-bold" : undefined}>{label}</span>
        <span aria-hidden="true" className={`flex h-6 w-11 shrink-0 items-center rounded-full p-[3px] ${
          values[key] ? "justify-end bg-[#b13349]" : "justify-start bg-[#96847a]"
        } ${muted ? "opacity-40" : ""}`}>
          <span className="size-[18px] rounded-full bg-white shadow-sm" />
        </span>
      </button>
    );
  }

  return (
    <SettingsDisclosure icon={<Bell size={19} />} label="Notifications" previewValue={summary}>
      {demo ? (
        <p className="text-[#776257]">Duet emails are disabled in the demo.</p>
      ) : (
        <>
          <p id="notifications" className="scroll-mt-24 rounded-xl bg-[#fff5ec] px-3 py-2.5 text-[13px] leading-5 text-[#725b51]">
            {live
              ? "Choose which updates you get from your partner. Reminders are coming later."
              : "Your choices are saved here. This version of Duet won’t send partner emails."}
          </p>
          {toggle("emailEnabled", "Email me")}
          <div className="divide-y divide-[#f1e6df] border-y border-[#f1e6df]">
            {keys.map(key => toggle(key, topics[key]))}
          </div>
          <p className="mt-3 text-[13px] leading-5 text-[#776257]">
            Only your preferences change. Google Calendar invitations and account emails are separate.
          </p>
          <p role="status" className="text-[13px] font-semibold text-[#246b62]">
            {pending ? "Saving…" : status === "saved" ? "Preferences saved" : ""}
          </p>
          {status === "error" && <p role="alert" className="mt-1 font-semibold text-[#a92940]">Couldn’t save. Please try again.</p>}
        </>
      )}
    </SettingsDisclosure>
  );
}
