"use client";

import { Globe2 } from "lucide-react";
import { useState, useTransition } from "react";
import SettingsDisclosure from "./settings-disclosure";

export default function SpaceZoneSetting({ value, zones, saveAction }: {
  value: string;
  zones: string[];
  saveAction: (zone: string) => Promise<void>;
}) {
  const [zone, setZone] = useState(value);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [pending, startTransition] = useTransition();
  const city = (name: string) => name.split("/").at(-1)!.replaceAll("_", " ");

  return (
    <SettingsDisclosure icon={<Globe2 size={19} />} label="Space time zone"
      previewValue={<span className="truncate">{city(value)}</span>}>
      <p className="mb-3 rounded-xl bg-[#fff5ec] px-3 py-2.5 text-[13px] leading-5 text-[#725b51]">
        Both of you plan in this time zone. Existing plans keep their start times. Google Calendar shows them in its own time zone.
      </p>
      <label className="block font-medium">City or region
        <select className="mt-1 block min-h-12 w-full rounded-xl border border-[#efdfd5] bg-white px-2 text-base"
          value={zone} disabled={pending} onChange={event => { setZone(event.target.value); setStatus("idle"); }}>
          {zones.map(name => (
            <option key={name} value={name}>{name.replaceAll("_", " ").replaceAll("/", " / ")}</option>
          ))}
        </select>
      </label>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button className="min-h-11 font-semibold text-[#a42c41]" disabled={pending} type="button" onClick={() => {
          const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (!zones.includes(local)) { setStatus("error"); return; }
          setZone(local);
          setStatus("idle");
        }}>Use device zone</button>
        <button type="button" disabled={pending || zone === value}
          className="min-h-11 rounded-full bg-[#b13349] px-4 font-semibold text-white disabled:opacity-50"
          onClick={() => startTransition(async () => {
            try {
              await saveAction(zone);
              setStatus("saved");
            } catch {
              setStatus("error");
            }
          })}>{pending ? "Saving…" : "Save for both"}</button>
      </div>
      {status === "saved" && <p role="status" className="mt-2 font-semibold text-[#246b62]">Space time zone saved</p>}
      {status === "error" && <p role="alert" className="mt-2 text-[#a92940]">Couldn’t set that time zone. Choose a city and try again.</p>}
    </SettingsDisclosure>
  );
}
