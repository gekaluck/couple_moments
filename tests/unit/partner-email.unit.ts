import { test } from "node:test";
import assert from "node:assert/strict";
import { partnerMessage, type PartnerKind } from "../../src/lib/notifications/template";
import { verifyUnsubscribe } from "../../src/lib/notifications/unsubscribe";
import { partnerMailConfig } from "../../src/lib/notifications/config";

const secret = crypto.randomUUID();
const base = {
  secret, origin: "https://duet.invalid", actor: "A <script>",
  title: 'Picnic & <img src="x">', detail: "See <b>you</b>",
  membershipId: "member1", spaceId: "space1", path: "/events/123#event-comments",
};

test("every email has a private subject, escaped HTML, readable text and signed opt-out", () => {
  const kinds: PartnerKind[] = ["PLAN_CREATED", "PLAN_UPDATED", "PLAN_CANCELLED", "PLAN_RESPONSE",
    "TIME_SUGGESTED", "COMMENT_ADDED", "IDEA_SAVED"];
  for (const kind of kinds) {
    const { html, text, subject, headers } = partnerMessage({ ...base, kind });
    assert.doesNotMatch(subject, /Picnic|script|img/);
    assert.doesNotMatch(html, /<script>|<img|<b>you/);
    assert.match(html, /Picnic &amp; &lt;img/);
    assert.match(html, /A &lt;script&gt;/);
    assert.ok(text.includes(base.title));
    assert.ok(text.includes(encodeURIComponent(base.path)));
    assert.ok(html.includes(encodeURIComponent("/spaces/space1/settings#notifications")));
    assert.equal(headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
    const stop = headers["List-Unsubscribe"].slice(1, -1);
    assert.ok(html.includes(stop) && text.includes(stop));
    const token = new URL(stop).searchParams.get("token")!;
    assert.equal(verifyUnsubscribe(token, secret), base.membershipId);
    assert.equal(verifyUnsubscribe(token.replace("member1", "member2"), secret), null);
    assert.equal(verifyUnsubscribe(token, crypto.randomUUID()), null);
    assert.equal(verifyUnsubscribe("bad", secret), null);
    assert.equal(verifyUnsubscribe(token, null), null);
  }
});

test("delivery is off unless explicitly enabled and fully configured for production", () => {
  const env = { ...process.env };
  try {
    Object.assign(process.env, {
      PARTNER_EMAILS_ENABLED: "true", VERCEL_ENV: "preview", RESEND_API_KEY: crypto.randomUUID(),
      RESEND_FROM_EMAIL: "test@duet.invalid", CRON_SECRET: crypto.randomUUID(),
      NOTIFICATION_UNSUBSCRIBE_SECRET: secret, NEXT_PUBLIC_APP_URL: base.origin,
    });
    assert.equal(partnerMailConfig(), null);
    process.env.VERCEL_ENV = "production";
    assert.deepEqual(partnerMailConfig(), { origin: base.origin, secret });
    for (const key of ["PARTNER_EMAILS_ENABLED", "RESEND_FROM_EMAIL", "RESEND_API_KEY",
      "CRON_SECRET", "NOTIFICATION_UNSUBSCRIBE_SECRET", "NEXT_PUBLIC_APP_URL"]) {
      const previous = process.env[key]!;
      delete process.env[key];
      assert.equal(partnerMailConfig(), null);
      process.env[key] = previous;
    }
    for (const url of ["http://duet.invalid", "https://x@duet.invalid", "https://duet.invalid/path", "bad"]) {
      process.env.NEXT_PUBLIC_APP_URL = url;
      assert.equal(partnerMailConfig(), null);
    }
  } finally {
    process.env = env;
  }
});
