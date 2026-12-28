"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Settings } from "lucide-react";

export default function MobileSettingsLink({ spaceId, spaceName, children }: {
  spaceId: string;
  spaceName: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const settings = `/spaces/${spaceId}/settings`;
  const [returnTo, setReturnTo] = useState(`/spaces/${spaceId}/calendar`);

  if (path === settings) {
    return (
      <Link href={returnTo} replace className="ml-auto grid min-h-11 min-w-11 place-items-center text-[15px] font-semibold text-[#b13349]">
        Done
      </Link>
    );
  }
  return (
    <Link href={settings} title={spaceName} aria-label="Settings"
      onNavigate={() => setReturnTo(path + window.location.search)}
      className="-mr-2 ml-auto flex h-11 items-center gap-4 pr-2 text-[#352922]">
      {children}
      <Settings size={20} strokeWidth={1.8} />
    </Link>
  );
}
