import { Prisma } from "@prisma/client";
import { unsubscribeSecret } from "../../lib/notifications/config";
import { verifyUnsubscribe } from "../../lib/notifications/unsubscribe";
import { defaultPreferences } from "../../lib/notifications/policy";
import { prisma } from "../../lib/prisma";

function page(title: string, message: string, confirm = false, status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Duet</title>
<style>
body{background:#fff8f2;color:#422927;font:16px/1.6 system-ui;margin:0;padding:12vh 20px}
main{margin:auto;max-width:400px;border:1px solid #f1dfd4;background:white;border-radius:24px;padding:28px}
strong,h1{font: bold 30px/1.15 Georgia,serif}strong{color:#b13349}
button{font:inherit;font-weight:600;background:#ad3047;color:white;border:0;padding:12px 24px;border-radius:28px;cursor:pointer}
</style></head><body><main><strong>Duet</strong><h1>${title}</h1><p>${message}</p>
${confirm ? '<form method="post"><button name="confirm" value="yes">Unsubscribe</button></form>' : ""}
</main></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      "X-Robots-Tag": "noindex",
    },
  });
}

function invalid() {
  return page("Link unavailable", "You can change your email preferences in Duet Settings.", false, 400);
}

function recipient(request: Request) {
  return verifyUnsubscribe(new URL(request.url).searchParams.get("token"), unsubscribeSecret());
}

// A mail scanner following a link must never change preferences.
export function GET(request: Request) {
  if (!recipient(request)) return invalid();
  return page("Stop partner emails?", "This turns off Duet notifications for this space only. Account emails and Google Calendar invitations stay the same.", true);
}

export async function POST(request: Request) {
  const membershipId = recipient(request);
  if (!membershipId) return invalid();
  const data = await request.formData().catch(() => null);
  if (data?.get("List-Unsubscribe") !== "One-Click" && data?.get("confirm") !== "yes") return invalid();

  const member = await prisma.membership.findUnique({ where: { id: membershipId }, select: { id: true } });
  if (member) {
    await prisma.$transaction([
      prisma.notificationPreference.upsert({
        where: { membershipId },
        create: { membershipId, ...defaultPreferences, emailEnabled: false },
        update: { emailEnabled: false },
      }),
      prisma.notificationDelivery.updateMany({
        where: { membershipId, status: "PENDING" }, data: { status: "SKIPPED", cancellation: Prisma.DbNull },
      }),
    ]);
  }
  return page("You’re unsubscribed", "Partner emails are off for this space. You can turn them back on in Settings under Notifications.");
}
