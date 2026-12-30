import { dispatchPartnerEmails } from "../../../../lib/notifications/dispatch";
import { partnerMailConfig } from "../../../../lib/notifications/config";

export const maxDuration = 30;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return new Response(null, { status: 401 });
  }
  if (!partnerMailConfig()) return Response.json({ enabled: false });
  return Response.json(await dispatchPartnerEmails());
}
