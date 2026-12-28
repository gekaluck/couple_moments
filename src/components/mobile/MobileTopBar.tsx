import Image from "next/image";
import Link from "next/link";
import { Settings } from "lucide-react";
import { listSpaceMembers } from "@/lib/couple-spaces";
import { buildCreatorVisuals } from "@/lib/creator-colors";

export default async function MobileTopBar({ spaceId, spaceName, isDemo }: {
  spaceId: string;
  spaceName: string;
  isDemo: boolean;
}) {
  const members = await listSpaceMembers(spaceId);
  const visuals = buildCreatorVisuals(members.map((member) => ({
    id: member.userId,
    name: member.user.name,
    email: member.user.email,
    alias: member.alias,
    initials: member.initials,
    color: member.color,
  })));

  return (
    <header className="flex items-center px-4 pb-1 pt-[max(12px,env(safe-area-inset-top))] md:hidden">
      <Link href={`/spaces/${spaceId}/calendar`} className="flex min-h-11 items-center gap-1 text-[#be344c]">
        <Image src="/duet-icon.png" alt="" width={27} height={27} priority />
        <span className="duet-serif text-[27px]">duet</span>
      </Link>
      {isDemo && <a href="#space-notice" className="ml-2 rounded-full bg-rose-100 px-2 py-1 text-xs font-semibold text-rose-800">Demo</a>}
      <Link href={`/spaces/${spaceId}/settings`} title={spaceName} aria-label="Settings"
        className="-mr-2 ml-auto flex h-11 items-center gap-4 pr-2 text-[#352922]">
        <span className="flex -space-x-2">
          {members.map(({ userId }) => {
            const person = visuals[userId];
            return (
              <span key={userId} title={person.displayName}
                style={{ background: `color-mix(in srgb, ${person.accent.accent} 25%, white)`, color: person.accent.accentText }}
                className="grid size-8 place-items-center rounded-full border-2 border-[#fffcf8] text-[11px] font-bold">
                {person.initials}
              </span>
            );
          })}
        </span>
        <Settings size={20} strokeWidth={1.8} />
      </Link>
    </header>
  );
}
