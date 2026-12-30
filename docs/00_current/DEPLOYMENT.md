# Deployment Guide (Current)

Updated: 2026-02-10

## Scope

This guide covers production deployment for the current Duet stack:
- Next.js 16 (App Router)
- Prisma + PostgreSQL
- Cookie-based sessions (`cm_session`)
- Optional integrations: Google Calendar, Google Maps Places, Cloudinary uploads

## 1) Required environment variables

Minimum required:

```bash
DATABASE_URL=postgresql://...
```

Required if Google Calendar integration is enabled:

```bash
TOKEN_ENCRYPTION_KEY=base64-encoded-32-byte-key
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://<your-domain>/api/integrations/google/callback
```

Required if Google Maps place search is enabled:

```bash
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=...
```

Required if event photo file upload is enabled. The app receives the uploaded file in a server action, sends it to Cloudinary, and stores the returned URL:

```bash
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=...
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=...
```

Required if the `/demo` sandbox is enabled. Demo mode is **off unless
`DEMO_MODE_ENABLED` is exactly `"true"`** — otherwise `/demo` returns 404 and no
demo UI appears:

```bash
DEMO_MODE_ENABLED=true
DEMO_TTL_HOURS=24            # optional, default 24
DEMO_MAX_LIVE_SPACES=500     # optional, default 500
CRON_SECRET=...              # bearer secret for /api/demo/cleanup
NEXT_PUBLIC_APP_URL=https://<your-domain>
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=...         # live demo place photos
```

Restrict the browser Maps key by HTTP referrer to the production and preview
domains, enable the Places library, and set a conservative usage quota. The
demo stores Place IDs only and requests photo URLs at render time; missing or
blocked photo requests fall back to the app's standard cover.

### Partner email

Delivery is off by default. Configure these variables for Vercel Production only. Password reset already uses the same Resend sender and app URL.

```bash
RESEND_API_KEY=...
RESEND_FROM_EMAIL=...                  # verified sender, e.g. Duet <updates@example.com>
NEXT_PUBLIC_APP_URL=https://<your-domain>
NOTIFICATION_UNSUBSCRIBE_SECRET=...    # separate random secret, at least 32 characters
CRON_SECRET=...                        # also used by demo cleanup
PARTNER_EMAILS_ENABLED=false
```

Keep the unsubscribe secret stable. Rotation invalidates links in old messages. Check that email click tracking is off for signed links. Only set `PARTNER_EMAILS_ENABLED=true` when ready to notify members with selected topics, including existing members on defaults. The worker also requires `VERCEL_ENV=production`. Disabling the flag stops new deliveries and leaves unsubscribe available. No backlog is created for actions while disabled.

The daily fallback runs at 12:30 UTC. A retry becomes eligible after one or two minutes and runs on the next drain, which may be the daily fallback. Inspect aggregate counts by kind/status in `NotificationDelivery` and the `[partner-mail]` logs. SENT means provider acceptance. Check Resend separately for bounces. Avoid logging bodies, addresses and unsubscribe URLs.

### Calendar invitations

Apply `20261230121500_calendar_invitations` before serving the app. Existing spaces start in UTC. Set the intended zone in Settings → Calendar before the first trial. Keep the verified sender address stable for updates and cancellations. Calendar files use the partner email switch and require no Google credentials. The Google integration keeps its existing OAuth settings.

## 2) Build and migrate

```bash
npm ci
npx prisma migrate deploy
npm run build
npm run start
```

Notes:
- `npm run build` already runs `prisma generate`.
- Run `prisma migrate deploy` before first production start.

## 3) Hosting options

## Option A: Railway (fastest setup)
- Provision Postgres in the same project.
- Set all env vars in Railway service settings.
- Deploy app service from repository.
- Run `npx prisma migrate deploy` once against production DB.

## Option B: Vercel + managed Postgres (Neon/Supabase)
- Configure DB separately.
- Add env vars in Vercel project settings.
- Run migrations via CI step or one-off job before release.

## Option C: Fly.io
- Works well for always-on Node runtime.
- Requires explicit process and release migration setup.

## 4) Release checklist

- [ ] Env vars configured for enabled features
- [ ] `npx prisma migrate deploy` executed successfully
- [ ] `npm run build` passes in production environment
- [ ] Login, register, logout work
- [ ] Space creation and membership checks work
- [ ] Calendar load and event create/edit/delete work
- [ ] If enabled: Google connect/sync and Cloudinary upload tested

## 5) Common issues

`PrismaClientInitializationError`:
- Check `DATABASE_URL` correctness and SSL requirements.

Google OAuth callback mismatch:
- Ensure `GOOGLE_REDIRECT_URI` exactly matches the callback URL configured in Google Cloud.

Cloudinary upload fails:
- Verify cloud name, preset, and preset upload permissions.
