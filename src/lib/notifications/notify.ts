import { isUpcoming, type cancellationFor } from "../ics-invite";
import { prisma } from "../prisma";
import { after } from "next/server";
import type { Event } from "@prisma/client";
import { partnerMailConfig } from "./config";
import { queueEmails } from "./delivery";
import { dispatchPartnerEmails } from "./dispatch";
import type { PartnerKind } from "./template";

export async function notifyPartner(kind: PartnerKind, spaceId: string, actorUserId: string,
  sourceId: string, revision: string, cancellation?: ReturnType<typeof cancellationFor>) {
  if (!partnerMailConfig()) return;
  try {
    const added = await queueEmails({ spaceId, actorUserId, kind, sourceId, revision, cancellation });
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
  if (google && (google.success || !["NOT_CONNECTED", "NO_PRIMARY_CALENDAR"].includes(google.code ?? ""))) return;
  if (event.googleInvitation) {
    if (!google) return;
    try {
      // Ownership is reserved on insert, before the external call. Keep it
      // reserved if a timeout makes the Google outcome uncertain.
      await prisma.event.update({ where: { id: event.id }, data: { googleInvitation: false } });
      event.googleInvitation = false;
    } catch {
      console.warn("[partner-mail] Could not release Google invitation");
      return;
    }
  }
  if (event.type !== "PLANNED" || !isUpcoming(event)) return;
  await notifyPartner("PLAN_CREATED", event.coupleSpaceId, event.createdByUserId, event.id, "ics:" + event.icsSequence);
}
