"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CircleHelp, MessageSquare, RotateCcw } from "lucide-react";
import BetaChecklist from "@/components/beta/BetaChecklist";
import OnboardingTour from "@/components/onboarding/OnboardingTour";
import SettingsDisclosure from "./settings-disclosure";

export default function OnboardingSettings({ spaceId }: { spaceId: string }) {
  const [tourOpen, setTourOpen] = useState(false);
  const checklist = useRef<HTMLDetailsElement>(null);

  // The fragment can arrive before the streamed Settings page is mounted.
  useEffect(() => {
    function revealChecklist() {
      const panel = checklist.current;
      if (!panel || window.location.hash !== "#beta-checklist") return;
      const help = panel.parentElement?.closest("details");
      if (help) help.open = true;
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
    revealChecklist();
    window.addEventListener("hashchange", revealChecklist);
    return () => window.removeEventListener("hashchange", revealChecklist);
  }, []);

  return (
    <SettingsDisclosure icon={<CircleHelp size={19} />} label="Help & feedback">
      <div className="grid gap-1 px-1 text-[#725b51]">
        <button type="button" onClick={() => setTourOpen(true)} className="flex min-h-11 items-center gap-2 font-semibold text-[#ad3047]">
          <RotateCcw size={16} /> Replay introduction
        </button>
        {tourOpen && <OnboardingTour spaceId={spaceId} forceOpen autoOpen={false} onClose={() => setTourOpen(false)} />}
        <details>
          <summary className="cursor-pointer py-3 font-medium">How calendar sharing works</summary>
          <p className="pb-2 leading-relaxed">
            You can plan together without Google. Each of you can connect separately
            and choose calendars to share busy times. Your partner sees when you’re
            busy, without event titles or details. Week start and time format apply
            only on this device.
          </p>
        </details>
        <Link
          href={`/feedback?from=${encodeURIComponent(`/spaces/${spaceId}/settings`)}&spaceId=${spaceId}`}
          className="flex min-h-11 items-center gap-2 font-semibold text-[#ad3047]"
        >
          <MessageSquare size={16} /> Send feedback or report a problem
        </Link>
        <details ref={checklist}>
          <summary className="cursor-pointer py-3 font-medium">Beta checklist</summary>
          <BetaChecklist spaceId={spaceId} />
        </details>
      </div>
    </SettingsDisclosure>
  );
}
