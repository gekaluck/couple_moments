import { after } from "next/server";
import type { Event } from "@prisma/client";
import { partnerMailConfig } from "./config";
import { queueEmails } from "./delivery";
import { dispatchPartnerEmails } from "./dispatch";
import type { PartnerKind } from "./template";

export async function notifyPartner(kind: PartnerKind, spaceId: string, actorUserId: string,
  sourceId: string, revision: string) {
  if (!partnerMailConfig()) return;
  try {
    const added = await queueEmails({ spaceId, actorUserId, kind, sourceId, revision });
    if (!added) return;
    after(async () => {
      try {
        await dispatchPartnerEmails();
      } catch {
        console.error("[partner-mail] Worker interrupted");
      }
    });
  } catch {
    // Never turn an already committed partner action into a failed save.
    console.error("[partner-mail] Unable to schedule", kind);
  }
}

// Only fall back to Duet when Google definitely did not send an invitation.
// A timeout may mean the invitation went out but the response was lost.
export async function notifyPlanCreated(event: Event, google?: { success: boolean; code?: string }) {
  if (event.type !== "PLANNED" || event.dateTimeStart < new Date()) return;
  if (google && (google.success || !["NOT_CONNECTED", "NO_PRIMARY_CALENDAR"].includes(google.code ?? ""))) return;
  await notifyPartner("PLAN_CREATED", event.coupleSpaceId, event.createdByUserId, event.id, event.updatedAt.toISOString());
}
