"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { House, Images, Activity } from "lucide-react";

import FloatingActionButton from "./FloatingActionButton";

type Tab = {
  id: string;
  label: string;
  href: string;
  icon: typeof House;
};

const tabs = (spaceId: string): Tab[] => [
  { id: "calendar", label: "Home", href: `/spaces/${spaceId}/calendar`, icon: House },
  { id: "memories", label: "Memories", href: `/spaces/${spaceId}/memories`, icon: Images },
  { id: "activity", label: "Activity", href: `/spaces/${spaceId}/activity`, icon: Activity },
];

export default function BottomTabBar({ spaceId }: { spaceId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const items = tabs(spaceId);
  const isMemoryEvent =
    pathname.startsWith("/events/") && searchParams.get("from") === "memories";
  const isActivityDetail =
    searchParams.get("from") === "activity" &&
    (pathname.startsWith("/events/") ||
      pathname.startsWith(`/spaces/${spaceId}/ideas/`));
  const calendarIsActive =
    pathname.startsWith(`/spaces/${spaceId}/calendar`) ||
    (pathname.startsWith(`/spaces/${spaceId}/ideas/`) && !isActivityDetail) ||
    (pathname.startsWith("/events/") && !isMemoryEvent && !isActivityDetail);

  return (
    <nav className="bottom-tab-bar fixed bottom-0 left-0 right-0 z-50 md:hidden">
      <div className="flex items-center justify-around pl-2 pr-4 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]">
        {items.map((tab) => {
          const isActive =
            tab.id === "calendar"
              ? calendarIsActive
              : tab.id === "memories"
                ? isMemoryEvent || pathname.startsWith(tab.href)
                : isActivityDetail || pathname.startsWith(tab.href);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-all duration-200 active:scale-95 ${
                isActive
                  ? "text-[#ba354b]"
                  : "text-[#77655c] hover:text-[var(--text-secondary)]"
              }`}
            >
              <Icon
                size={22}
                strokeWidth={isActive ? 2.2 : 1.8}
                className="transition-transform duration-200"
              />
              <span>{tab.label}</span>
            </Link>
          );
        })}
        <FloatingActionButton spaceId={spaceId} />
      </div>
    </nav>
  );
}
