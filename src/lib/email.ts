/**
 * Email sending utility via Resend API.
 *
 * Requires: RESEND_API_KEY, RESEND_FROM_EMAIL (optional, defaults shown below).
 * In development with no API key, the email body is logged to the console.
 */

export type EmailPayload = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content_type: string; content: string }[];
  idempotencyKey?: string;
};

export async function sendEmail(
  payload: EmailPayload,
): Promise<{ success: boolean; error?: string; retryable?: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL ?? "Duet <noreply@duet.app>";

  if (!apiKey) {
    if (payload.idempotencyKey) return { success: false, retryable: true };
    // Development fallback: log to console so the flow can be tested without email config.
    console.log("[email] RESEND_API_KEY not set — email not sent.");
    console.log(`  To:      ${payload.to}`);
    console.log(`  Subject: ${payload.subject}`);
    if (payload.text) {
      console.log(`  Body:    ${payload.text}`);
    }
    return { success: true };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(payload.idempotencyKey ? { "Idempotency-Key": payload.idempotencyKey } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        headers: payload.headers,
        attachments: payload.attachments,
      }),
    });

    if (!res.ok) {
      console.error("[email] Resend request failed", res.status);
      const retryable = [408, 409, 429].includes(res.status) || res.status >= 500;
      return { success: false, retryable, error: "Email delivery failed." };
    }

    return { success: true };
  } catch {
    console.error("[email] Resend unavailable");
    return { success: false, retryable: true, error: "Email delivery failed." };
  }
}
