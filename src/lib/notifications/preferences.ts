import { prisma } from "../prisma";
import { defaultPreferences, isChange, type Preferences } from "./policy";

const select = {
  emailEnabled: true, newPlans: true, planChanges: true, responses: true,
  ideas: true, comments: true, dayBefore: true, memoryFollowUps: true,
} as const;

export async function getPreferences(userId: string, spaceId: string): Promise<Preferences> {
  const row = await prisma.notificationPreference.findFirst({
    where: { membership: { userId, coupleSpaceId: spaceId } },
    select,
  });
  return row ?? defaultPreferences;
}

export async function updatePreference(
  userId: string,
  spaceId: string,
  key: unknown,
  value: boolean,
) {
  if (!isChange(key, value)) throw new Error("Invalid notification preference");

  const member = await prisma.membership.findFirst({
    where: { userId, coupleSpaceId: spaceId, user: { isDemo: false }, coupleSpace: { isDemo: false } },
    select: { id: true },
  });
  if (!member) throw new Error("Notifications unavailable");

  // Change only one field so another tab cannot overwrite unrelated preferences.
  const change = { [key]: value };
  return prisma.notificationPreference.upsert({
    select,
    where: { membershipId: member.id },
    create: { membershipId: member.id, ...defaultPreferences, ...change },
    update: change,
  });
}
