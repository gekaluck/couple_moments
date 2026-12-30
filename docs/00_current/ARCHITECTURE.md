# Architecture

## Overview
Duet is a Next.js 16 App Router application for two users to plan time together, track ideas, and preserve memories.

Core stack:
- Frontend/backend runtime: Next.js (server components + client components)
- Persistence: PostgreSQL via Prisma
- Auth: DB-backed session tokens (`cm_session` cookie)

## System context
- Web client: React 19 via Next.js App Router
- Server: Next.js route handlers + server actions
- Database: PostgreSQL (`@prisma/client`, `@prisma/adapter-pg`, `pg`)
- External integrations:
  - Google Maps Places (place search and metadata)
  - Cloudinary (photo uploads)
  - Google Calendar (availability sync + outbound event sync)

## High-level flow
```text
Browser
  -> Next.js routes/pages
    -> Server actions and API routes
      -> Prisma -> PostgreSQL

Client components
  -> interactive UI, local state, optimistic feedback
```

## Route surface
- `src/app/spaces/[spaceId]/*`
  - `calendar`: main planning surface (events, ideas, busy blocks)
  - `memories`: memory timeline and retrospection
  - `notes`: shared notes
  - `activity`: activity feed
  - `settings`: member/settings + Google calendar controls
  - `planning`: redirect route to `calendar`
- `src/app/events/[eventId]/*`: event detail, comments, ratings, photos
- `src/app/demo`: demo sandbox entry point (see Demo mode below)
- `src/app/api/*`:
  - auth routes
  - couple-space, event, and idea API routes
  - Google integration routes
  - ICS export route
  - demo cleanup route (cron)

## Data/domain layer
Primary modules in `src/lib`:
- Auth/session: `auth.ts`, `session.ts`, `current-user.ts`
- Domain: `events.ts`, `ideas.ts`, `notes.ts`, `availability.ts`, `couple-spaces.ts`
- Activity/audit: `activity.ts`, `change-log.ts`
- Integrations/utilities: `ical.ts`, `tags.ts`, `formatters.ts`, `calendar.ts`, `request.ts`

## Data model highlights
Main entities:
- `User`, `Session`
- `CoupleSpace`, `Membership`
- `Event`, `Idea`, `Note`, `AvailabilityBlock`, `Photo`
- `ExternalAccount`, `ExternalCalendar`, `ExternalAvailabilityBlock`, `ExternalEventLink`
- Demo flags: `User.isDemo`, `CoupleSpace.isDemo`, `CoupleSpace.demoExpiresAt`
- `ChangeLogEntry`
- `NotificationPreference` and `NotificationDelivery` belong to memberships. The unused event-only `Notification` model remains for backwards compatibility.

## Key behavior patterns

### Notification preferences and delivery

- Settings reads the signed-in member's preferences and rechecks membership for each change. Defaults live in `src/lib/notifications/policy.ts`. Demo accounts and spaces cannot save or receive notifications.
- `src/lib/notifications/delivery.ts` provides internal queue operations. A partner action excludes the actor. Scheduled reminders have no actor. Rows store references. A pending cancellation also retains its last schedule and sequence until the final delivery attempt. Addresses and message bodies are resolved at delivery. Membership removal cascades to preferences and related deliveries.
- Enqueue and claim both check preferences. A unique key covers recipient membership, kind, source and revision. Each claim leases the record for five minutes. Attempts are fenced by attempt number and capped at three. Retry delays are one and two minutes.
- Partner updates use the existing queue when production delivery is enabled. Ideas, notes, plan replies and event edits/deletions enqueue after the action succeeds. Plan creation waits for the Google result. Confirmations use the reaction ID and a suggested time produces a single reply. Calendar invitations from Google and account email remain separate.
- Next.js `after` drains a small batch after a response. A bearer-protected daily GET at `/api/notifications/dispatch` recovers due work. Only rows with an actor are eligible. The worker rechecks membership, preferences and the source in the same space. Deleted plans use a verified deletion record and link to Home. Delivery attempts stop after 24 hours. Resend receives the delivery ID as the [idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys).
- `/open` accepts only Duet plan, idea, Home and notification settings destinations. Login preserves the destination and the page checks access. A signed `/unsubscribe` GET is read-only. A form confirmation or [one-click POST](https://www.rfc-editor.org/rfc/rfc8058.html) mutes that membership and skips its pending mail. It grants no access to the space.

### Auth enforcement
- Server pages call `requireUserId()` and redirect to `/login` when needed.
- API routes use `getSessionUserId()` checks.

### Event and idea lifecycle
- Ideas can be scheduled into events.
- Event detail handles comments, ratings, place metadata, and photos.

### Photo uploads
- Event detail accepts file uploads through a server action when Cloudinary env vars are configured.
- The server validates membership, file size/type, uploads the file bytes to Cloudinary, and persists the returned image URL.
- URL-based photo add fallback is also supported.

### Calendar invitations and shared time

- Each space stores one IANA time zone. Onboarding initializes it from the creator’s browser. Either member can update it under Settings → Calendar. Week start and 12/24-hour preferences stay on each device.
- Server actions use `space-time.ts` to convert wall times in that zone. An event stores its scheduling zone so an all-day date keeps its original day across zone changes. Timed instants stay fixed and display in the current space zone. API timestamps with an explicit offset retain their instant.
- `ical.ts` supplies shared dates and UTF-8 folding. Timed invitations use UTC. All-day dates have an exclusive end. `ics-invite.ts` creates a private REQUEST or CANCEL on the existing Resend message. Calendar updates increment `Event.icsSequence` and retain the original export UID. Only the recipient appears as an attendee. The verified Duet sender is the calendar organizer, and the partner who scheduled the plan remains its organizer in Duet. Confirmations happen in Duet.
- Google uses those same dates and instants. A Google invitation is reserved at plan creation, including while sync is in flight. A missing account or primary calendar releases the reservation. An unknown outcome keeps it, preventing duplicate invitations on subsequent edits. Retries reuse the Google insert ID. Zone preference changes alone send no notifications or calendar patches.

### Calendar availability
- Manual availability and external busy blocks are rendered together.
- Google calendar busy sync is supported through selected calendars.

### Demo mode
- `/demo` provisions a throwaway `CoupleSpace` (`isDemo`, `demoExpiresAt`) with two
  throwaway `User` rows (`isDemo`, `@demo.duet.invalid` addresses) and signs the
  visitor in with an ordinary `cm_session`.
- Content comes from `src/lib/demo/fixture.ts`, generated from offsets against
  `now` so the sandbox is never stale. The fixture stores curated real Google
  Place IDs for Chicago and travel locations; the browser requests fresh photo
  metadata and URLs through the Places library and renders source attribution.
- Place-photo failures fall back to the normal app cover. Google photo URLs are
  not written to the database or bundled into the repository.
- Because the demo user is an ordinary user with an ordinary membership, every
  product surface works with no demo branching. Only externally-effectful actions
  are blocked: Cloudinary photo upload, Google OAuth, invite codes, and feedback mail.
- Bounded by cookie reuse, a per-IP rate limit, a global live-space cap, and the
  `DEMO_MODE_ENABLED` flag (off unless explicitly `"true"`).
- Expired sandboxes are deleted by `src/lib/demo/cleanup.ts`, driven by an hourly
  Vercel cron on `/api/demo/cleanup` and opportunistically on each `/demo` entry.

### Google outbound sync
- Event creation can optionally create a linked Google Calendar event.
- Sync status is shown on event detail when link metadata exists.

## Deployment/runtime notes
- Build script runs `prisma generate`.
- Production requires `DATABASE_URL`.
- Additional env vars are required only for enabled integrations.
- Deployment details and checklist are documented in `docs/00_current/DEPLOYMENT.md`.

## Current risks / technical debt
- Lint baseline has existing violations outside cleanup scope.
- Large page modules (`calendar/page.tsx`, `events/[eventId]/page.tsx`) need decomposition.
- API auth/validation patterns are still repetitive and targeted by cleanup phases.

## Related docs
- `docs/00_current/CONTEXT.md`
- `docs/00_current/DECISIONS.md`
- `docs/00_current/rollout_plan.md`
- `docs/00_current/PRE_RELEASE_USABILITY_TECH_PLAN.md`
- `docs/00_current/DEPLOYMENT.md`
