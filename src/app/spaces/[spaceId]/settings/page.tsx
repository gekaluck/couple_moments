import SpaceZoneSetting from "./space-time-zone";
import { partnerMailConfig } from "@/lib/notifications/config";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { CalendarRange, ChevronRight, CircleUserRound, Clock3, LogOut, UsersRound } from "lucide-react";

import {
  getCoupleSpaceForUser,
  leaveCoupleSpace,
  listSpaceMembers,
  removePartnerMembership,
  updateCoupleSpaceName,
  updateSpaceTimeZone,
  updateMembershipAppearance,
} from "@/lib/couple-spaces";
import {
  buildCreatorVisuals,
  CREATOR_COLOR_OPTIONS,
  getCreatorAccentByKey,
  sanitizeMemberAlias,
  sanitizeMemberColor,
  sanitizeMemberInitials,
} from "@/lib/creator-colors";
import { requireUserId } from "@/lib/current-user";
import { getPreferences, updatePreference } from "@/lib/notifications/preferences";
import type { PreferenceKey } from "@/lib/notifications/policy";
import MutationToast from "@/components/ui/MutationToast";
import LocalTime from "@/components/time/LocalTime";

import CalendarPreference from "./calendar-preference";
import NotificationPreferences from "./notification-preferences";
import InviteCard from "./invite-card";
import MembershipActions from "./membership-actions";
import OnboardingSettings from "./onboarding-settings";
import GoogleCalendarSettings from "./google-calendar-settings";
import SettingsDisclosure from "./settings-disclosure";

type PageProps = {
  params: Promise<{ spaceId: string }>;
};

export default async function SettingsPage({ params }: PageProps) {
  const cookieStore = await cookies();
  const calendarWeekStart =
    cookieStore.get("cm_calendar_week_start")?.value === "monday"
      ? "monday"
      : "sunday";
  const calendarTimeFormat =
    cookieStore.get("cm_calendar_time_format")?.value === "12h"
      ? "12h"
      : "24h";
  const userId = await requireUserId();
  const { spaceId } = await params;
  const space = await getCoupleSpaceForUser(spaceId, userId);

  if (!space) {
    redirect("/spaces/onboarding");
  }
  // Store for server actions (avoids TypeScript narrowing issues)
  const spaceIdForActions = space.id;

  const [members, preferences] = await Promise.all([
    listSpaceMembers(space.id),
    getPreferences(userId, space.id),
  ]);
  const memberVisuals = buildCreatorVisuals(
    members.map((member) => ({
      id: member.userId,
      name: member.user.name,
      email: member.user.email,
      alias: member.alias,
      initials: member.initials,
      color: member.color,
    })),
  );
  const currentMember = members.find((member) => member.userId === userId) ?? null;
  const partner = members.find((m) => m.userId !== userId);
  const currentVisual = memberVisuals[userId];
  const partnerVisual = partner ? memberVisuals[partner.userId] : null;
  const selectedColor =
    sanitizeMemberColor(currentMember?.color ?? null) ?? currentVisual?.accent.key ?? "amber";
  const creatorUserId = members[0]?.userId ?? null;
  const isCreator = creatorUserId === userId;

  async function saveZone(zone: string) {
    "use server";
    await updateSpaceTimeZone(spaceIdForActions, await requireUserId(), zone);
    revalidatePath(`/spaces/${spaceIdForActions}`, "layout");
  }

  async function saveNotification(key: PreferenceKey, value: boolean) {
    "use server";
    const saved = await updatePreference(await requireUserId(), spaceIdForActions, key, value);
    revalidatePath(`/spaces/${spaceIdForActions}/settings`);
    return saved;
  }

  async function savePreference(key: "week" | "time", value: string) {
    "use server";
    const validWeek = key === "week" && (value === "monday" || value === "sunday");
    const validTime = key === "time" && (value === "12h" || value === "24h");
    if (!validWeek && !validTime) throw new Error("Invalid calendar preference");

    const nextCookies = await cookies();
    nextCookies.set(validWeek ? "cm_calendar_week_start" : "cm_calendar_time_format", value, {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  async function handleProfileAppearance(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const alias = sanitizeMemberAlias(formData.get("alias")?.toString() ?? null);
    const initials = sanitizeMemberInitials(formData.get("initials")?.toString() ?? null);
    const color = sanitizeMemberColor(formData.get("color")?.toString() ?? null);

    await updateMembershipAppearance({
      coupleSpaceId: spaceIdForActions,
      userId: currentUserId,
      alias,
      initials,
      color,
    });

    revalidatePath(`/spaces/${spaceIdForActions}`, "layout");
    redirect(
      `/spaces/${spaceIdForActions}/settings?toast=${encodeURIComponent("profile-style-saved")}`,
    );
  }

  async function handleSpaceName(formData: FormData) {
    "use server";
    const currentUserId = await requireUserId();
    const name = formData.get("spaceName")?.toString().trim() ?? "";

    if (!name) {
      return;
    }

    await updateCoupleSpaceName(spaceIdForActions, currentUserId, name);
    revalidatePath(`/spaces/${spaceIdForActions}`, "layout");
    redirect(
      `/spaces/${spaceIdForActions}/settings?toast=${encodeURIComponent("space-name-saved")}`,
    );
  }

  async function handleRemovePartner() {
    "use server";
    const currentUserId = await requireUserId();
    const currentMembers = await listSpaceMembers(spaceIdForActions);
    const currentPartner = currentMembers.find((member) => member.userId !== currentUserId);
    if (!currentPartner) {
      return { ok: false, message: "No one else currently shares this space." };
    }

    try {
      await removePartnerMembership({
        coupleSpaceId: spaceIdForActions,
        actorUserId: currentUserId,
        targetUserId: currentPartner.userId,
      });
      revalidatePath(`/spaces/${spaceIdForActions}`, "layout");
      return { ok: true, message: "Space access updated." };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Couldn’t update space access.",
      };
    }
  }

  async function handleLeaveSpace() {
    "use server";
    const currentUserId = await requireUserId();

    try {
      await leaveCoupleSpace({
        coupleSpaceId: spaceIdForActions,
        userId: currentUserId,
      });
      revalidatePath(`/spaces/${spaceIdForActions}/settings`);
      return {
        ok: true,
        message: "You left the space.",
        redirectTo: "/spaces/onboarding",
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Failed to leave space.",
      };
    }
  }

  const canInvite = !partner && !space.isDemo;
  const group = "divide-y divide-[#f1e6df] overflow-hidden rounded-[19px] border border-[#efdfd5] bg-white";
  const heading = "mb-2 mt-4 text-lg font-bold leading-6 tracking-[-.035em]";

  return (
    <div className="mx-auto w-full min-w-0 max-w-lg text-[#332822] md:max-w-2xl">
      <MutationToast messages={{
        "profile-style-saved": "Profile updated.",
        "space-name-saved": "Space name updated.",
      }} />
      <h1 className="duet-serif duet-title mb-3">Settings</h1>

      <details className="group/space overflow-hidden rounded-[19px] border border-[#efdfd5] bg-white">
        <summary className="flex min-h-[74px] cursor-pointer list-none items-center gap-3 bg-linear-to-r from-[#fff0e9] to-[#fff9ef] px-3.5 py-3 focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="flex shrink-0 -space-x-2">
            {members.map(({ userId: id }) => {
              const { accent, initials } = memberVisuals[id];
              return (
                <span key={id} className="grid size-10 place-items-center rounded-full border-2 border-[#fff9f4] text-xs font-bold"
                  style={{ background: `color-mix(in srgb, ${accent.accent} 25%, white)`, color: accent.accentText }}>
                  {initials}
                </span>
              );
            })}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold tracking-[-.025em]">{space.name || "Our space"}</span>
            <span className="block text-[13px] text-[#776257] [overflow-wrap:anywhere]">
              {partnerVisual ? `You and ${partnerVisual.displayName}` : "Just you so far"}
            </span>
          </span>
          {canInvite ? (
            <span className="shrink-0 rounded-full bg-[#fae5e3] px-3 py-3 text-[13px] font-bold text-[#ac2c42]">Invite partner</span>
          ) : (
            <ChevronRight size={16} className="shrink-0 text-[#8d786c] transition-transform group-open/space:rotate-90" />
          )}
        </summary>
        <div className="grid gap-4 p-4 text-sm">
          {canInvite && <InviteCard inviteCode={space.inviteCode} />}
          <form action={handleSpaceName} className="flex flex-wrap items-end gap-2">
            <label className="min-w-36 flex-1 font-medium">
              Space name
              <input name="spaceName" required defaultValue={space.name || "Our space"} maxLength={80}
                className="mt-1 block min-h-11 w-full rounded-xl border border-[#efdfd5] px-3 text-base" />
            </label>
            <button type="submit" className="min-h-11 rounded-full bg-[#b13349] px-4 font-semibold text-white">Save name</button>
          </form>
          <p className="text-[#776257]">
            Created <LocalTime options={{ month: "long", day: "numeric", year: "numeric" }} value={space.createdAt} />
          </p>
          {members.map((member) => (
            <p key={member.userId} className="[overflow-wrap:anywhere]">
              <strong>{memberVisuals[member.userId].displayName}</strong>{member.userId === userId && " (you)"}
              <span className="block text-[#776257]">{member.user.email}</span>
            </p>
          ))}
        </div>
      </details>

      <h2 className={heading}>Calendar</h2>
      <div className={group}>
        <GoogleCalendarSettings demo={space.isDemo} partnerName={partnerVisual?.displayName} />
        <SpaceZoneSetting key={space.id} value={space.timeZone} saveAction={saveZone}
          zones={Array.from(new Set(["UTC", ...Intl.supportedValuesOf("timeZone"), space.timeZone]))} />
        <CalendarPreference icon={<CalendarRange size={19} />} label="Week starts on"
          value={calendarWeekStart} options={{ sunday: "Sunday", monday: "Monday" }}
          saveAction={savePreference.bind(null, "week")} />
        <CalendarPreference icon={<Clock3 size={19} />} label="Time format"
          value={calendarTimeFormat} options={{ "24h": "24-hour · 19:00", "12h": "12-hour · 7 PM" }}
          saveAction={savePreference.bind(null, "time")} />
      </div>

      <h2 className={heading}>Your account</h2>
      <div className={group}>
        <SettingsDisclosure
          icon={<CircleUserRound size={19} />}
          label="Your profile"
          previewValue={<>
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: currentVisual.accent.accent }} />
            <span className="truncate">{currentVisual.displayName}</span>
          </>}
        >
          <form action={handleProfileAppearance} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-[#725b51]">
                  Alias
                </span>
                <input
                  type="text"
                  name="alias"
                  maxLength={32}
                  defaultValue={currentMember?.alias ?? ""}
                  placeholder={currentMember?.user.name ?? "Your display name"}
                  className="w-full rounded-xl border border-[var(--panel-border)] bg-white min-h-11 px-3 py-2 text-base md:text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--action-primary)]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-[#725b51]">
                  Initials
                </span>
                <input
                  type="text"
                  name="initials"
                  maxLength={2}
                  defaultValue={currentMember?.initials ?? ""}
                  placeholder={currentVisual?.initials ?? "ME"}
                  className="w-full rounded-xl border border-[var(--panel-border)] bg-white min-h-11 px-3 py-2 text-base md:text-sm uppercase tracking-[0.08em] text-[var(--text-primary)] outline-none transition focus:border-[var(--action-primary)]"
                />
              </label>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-[#725b51]">
                Accent color
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CREATOR_COLOR_OPTIONS.map((option) => {
                  const accent = getCreatorAccentByKey(option.key);
                  if (!accent) {
                    return null;
                  }
                  return (
                    <label
                      key={option.key}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--panel-border)] bg-white px-3 py-2 text-sm transition hover:border-slate-300"
                    >
                      <input
                        type="radio"
                        name="color"
                        value={option.key}
                        defaultChecked={selectedColor === option.key}
                        className="h-4 w-4 accent-[var(--action-primary)]"
                      />
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: accent.accent }}
                      />
                      <span className="text-[var(--text-primary)]">{option.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex justify-end">
              <button type="submit" className="min-h-11 rounded-full bg-[#b13349] px-5 text-sm font-semibold text-white">
                Save profile
              </button>
            </div>
          </form>
        </SettingsDisclosure>
        <NotificationPreferences live={!!partnerMailConfig()} preferences={preferences} demo={space.isDemo} saveAction={saveNotification} />
        <SettingsDisclosure icon={<UsersRound size={19} />} label="Space access" previewValue={isCreator ? "Owner" : "Member"}>
          <MembershipActions
            isCreator={isCreator}
            partnerLabel={partnerVisual?.displayName}
            onRemovePartner={handleRemovePartner}
            onLeaveSpace={handleLeaveSpace}
          />
        </SettingsDisclosure>
        <OnboardingSettings spaceId={space.id} />
      </div>

      <form action="/api/auth/logout" method="post" className="mt-1 flex justify-center md:hidden">
        <button type="submit" className="flex min-h-12 items-center gap-1.5 px-5 text-sm font-semibold text-[#755c52]">
          <LogOut size={17} /> {space.isDemo ? "Exit demo" : "Log out"}
        </button>
      </form>
    </div>
  );
}

