import type { DeliveryKind, NotificationPreference } from "@prisma/client";

export type Preferences = Omit<NotificationPreference, "membershipId" | "updatedAt">;
export type PreferenceKey = keyof Preferences;
export type Topic = Exclude<PreferenceKey, "emailEnabled">;

export const defaultPreferences: Preferences = {
  emailEnabled: true,
  newPlans: true,
  planChanges: true,
  responses: true,
  ideas: true,
  comments: false,
  dayBefore: false,
  memoryFollowUps: false,
};

export function isChange(key: unknown, value: unknown): key is PreferenceKey {
  return typeof key === "string" && Object.hasOwn(defaultPreferences, key) && typeof value === "boolean";
}

const topics: Record<DeliveryKind, Topic> = {
  PLAN_CREATED: "newPlans",
  PLAN_UPDATED: "planChanges",
  PLAN_CANCELLED: "planChanges",
  PLAN_RESPONSE: "responses",
  TIME_SUGGESTED: "responses",
  IDEA_SAVED: "ideas",
  COMMENT_ADDED: "comments",
  DAY_BEFORE: "dayBefore",
  MEMORY_FOLLOW_UP: "memoryFollowUps",
};

export function wantsEmail(kind: DeliveryKind, preferences: Preferences | null) {
  const settings = preferences ?? defaultPreferences;
  return settings.emailEnabled && settings[topics[kind]];
}

export function isScheduled(kind: DeliveryKind) {
  return kind === "DAY_BEFORE" || kind === "MEMORY_FOLLOW_UP";
}
