export function unsubscribeSecret() {
  const secret = process.env.NOTIFICATION_UNSUBSCRIBE_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : null;
}

export function partnerMailConfig() {
  if (process.env.PARTNER_EMAILS_ENABLED !== "true" ||
      process.env.VERCEL_ENV !== "production" ||
      !process.env.RESEND_API_KEY?.trim() || !process.env.RESEND_FROM_EMAIL?.trim() ||
      !process.env.CRON_SECRET?.trim()) return null;

  const secret = unsubscribeSecret();
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!secret || !url || !URL.canParse(url)) return null;
  const { protocol, origin } = new URL(url);
  if (protocol !== "https:" || origin !== url.replace(/\/$/, "")) return null;
  return { origin, secret };
}
