import type { DeliveryKind } from "@prisma/client";
import { unsubscribeToken } from "./unsubscribe";

export type PartnerKind = Exclude<DeliveryKind, "DAY_BEFORE" | "MEMORY_FOLLOW_UP">;

const copy = {
  IDEA_SAVED: ["A new idea for two", "saved this for your next date.", "See the idea"],
  PLAN_CREATED: ["A new plan awaits", "made a plan. Does it work for you?", "Review the plan"],
  PLAN_UPDATED: ["A plan has changed", "updated your plan. Take a look at the latest details.", "See the changes"],
  PLAN_CANCELLED: ["A plan was cancelled", "cancelled a plan. It’s off your calendar in Duet.", "See what’s ahead"],
  PLAN_RESPONSE: ["Your partner is in", "confirmed your plan.", "View the plan"],
  TIME_SUGGESTED: ["A different time might work", "suggested a time. Your plan hasn’t changed yet.", "Review the suggestion"],
  COMMENT_ADDED: ["You have a new comment", "left a comment.", "Read the conversation"],
} satisfies Record<PartnerKind, [string, string, string]>;

function escapeHtml(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function excerpt(s: string, limit: number) {
  const chars = Array.from(s.replace(/\s+/g, " ").trim());
  return chars.length <= limit ? chars.join("") : chars.slice(0, limit).join("") + "…";
}

export function partnerLink(origin: string, path: string) {
  return origin + "/open?to=" + encodeURIComponent(path);
}

export function partnerMessage(data: {
  attachment?: "REQUEST" | "CANCEL";
  kind: PartnerKind; actor: string; title?: string; detail?: string | null; path: string;
  membershipId: string; spaceId: string; origin: string; secret: string;
}) {
  const [heading, action, label] = copy[data.kind];
  const subject = heading + " · Duet";
  const intro = excerpt(data.actor, 44) + " " + action;
  const title = excerpt(data.title ?? "", 100);
  const detail = excerpt(data.detail ?? "", 140);
  const link = partnerLink(data.origin, data.path);
  const hint = data.attachment === "REQUEST"
    ? "Open the attached calendar invite to save the date. Reply in Duet so your partner sees your answer."
    : data.attachment === "CANCEL" ? "If the date still appears in your calendar, open the attached cancellation." : "";
  const settings = partnerLink(data.origin, "/spaces/" + data.spaceId + "/settings#notifications");
  const stop = data.origin + "/unsubscribe?token=" + unsubscribeToken(data.membershipId, data.secret);
  const preview = "Open Duet to see the latest from your shared space.";
  const text = [heading, preview, intro, title, detail, hint, label + " — " + link,
    "Email preferences — " + settings, "Unsubscribe — " + stop].filter(Boolean).join("\n\n");
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#fff8f2;color:#432b29;font:16px/1.5 Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${preview}${"&zwnj;&nbsp;".repeat(90)}</div>
<div style="max-width:480px;margin:auto;padding:28px 16px">
<div style="color:#ad3047;font:bold 30px Georgia,serif;text-align:center;margin-bottom:22px">Duet</div>
<div style="background:white;border:1px solid #f1dfd4;border-radius:24px;padding:26px;overflow-wrap:anywhere">
<h1 style="font:normal 28px/1.2 Georgia,serif;margin:0">${heading}</h1>
<p>${escapeHtml(intro)}</p>
${title ? `<div style="background:#fff6ee;border-radius:14px;padding:16px;margin:20px 0"><b>${escapeHtml(title)}</b>${detail ? "<br>" + escapeHtml(detail) : ""}</div>` : ""}
<a href="${escapeHtml(link)}" style="display:block;text-align:center;color:white;background:#ad3047;border-radius:28px;padding:14px 10px;text-decoration:none;font-weight:bold">${label}</a>
${hint ? `<p style="margin:16px 0 0;color:#755e54;font-size:14px">${hint}</p>` : ""}
</div>
<p style="text-align:center;font-size:14px;line-height:2;color:#755e54">Updates from your shared space in Duet<br>
<a style="color:#883349" href="${escapeHtml(settings)}">Email preferences</a> &nbsp; · &nbsp;
<a style="color:#883349" href="${escapeHtml(stop)}">Unsubscribe</a></p>
</div></body></html>`;
  return { subject, text, html, headers: {
    "List-Unsubscribe": "<" + stop + ">",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  } };
}
