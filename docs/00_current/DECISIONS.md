# Decisions

This file records high-level decisions and trade-offs. Add dated entries as they are made.

## Format
```
## YYYY-MM-DD - Decision Title
- Context:
- Decision:
- Alternatives considered:
- Consequences:
```

## 2026-01-30 - Mutation-level authorization checks (P0-1)
- Context: 13 mutation functions in `src/lib/` executed writes without verifying space membership. Authorization relied solely on call-site checks (page layouts, API routes). `deleteNote()` had no author check.
- Decision: Add inline membership verification to every mutation. Use `getCoupleSpaceForUser` for space-scoped creates, `findFirst` with membership WHERE for entity-scoped mutations. `deleteNote()` gets both membership + author check. Both partners can edit/delete shared planning content (events, ideas); only the author can delete their own notes.
- Alternatives considered: Shared middleware/wrapper function — rejected to avoid a new abstraction for a straightforward pattern. Prisma middleware — rejected as too implicit and harder to reason about per-function.
- Consequences: Defense in depth — legitimate callers that already check membership will pass both checks. `deleteEvent`/`deleteIdea` now check before child note deletion, preventing unauthorized data destruction. UI follow-up needed: hide delete button on partner's notes (P1-4 scope).

## 2026-01-30 - Revert idea on event deletion (P0-2)
- Context: When users deleted an event that was scheduled from an idea, the idea remained in PLANNED status with `convertedToEventId` pointing to a non-existent event. Users had no way to recover or re-schedule these "buried" ideas.
- Decision: Enhanced `deleteEvent()` to automatically revert linked ideas by setting `convertedToEventId = null` and `status = NEW`. Added a changelog entry "Idea restored (event deleted)" for transparency. Wrapped in try-catch to gracefully handle missing ideas without blocking event deletion.
- Alternatives considered: Manual idea recovery UI — rejected as it adds complexity and doesn't match user expectations. Leave idea in PLANNED state — rejected as it creates permanent data loss.
- Consequences: Ideas now automatically return to "New Ideas" list when their linked event is deleted, matching natural user mental model. Activity log provides transparency. Edge case of missing ideas handled gracefully.

## 2026-01-30 - Middleware auth guard (P0-3)
- Context: Protected routes (`/spaces/*`, `/events/*`, `/api/*`) relied solely on page-level and mutation-level authorization checks. No early guard to reject unauthenticated requests before route handlers execute.
- Decision: Added Next.js middleware that checks for `cm_session` cookie presence. Returns 401 for API routes, redirects to `/login` for page routes. Keeps logic minimal (cookie presence only, no validation). Existing `requireUserId()` checks remain as the authoritative layer.
- Alternatives considered: Validate token in middleware — rejected as it duplicates logic and adds latency. Rely only on route-level checks — rejected as defense in depth is preferable.
- Consequences: Unauthenticated requests fail faster (at middleware layer). Reduces unnecessary route handler execution. Provides user-friendly redirects for page routes. Does not replace existing authorization - acts as safety net.

## 2026-01-30 - Sanitize ICS header (P0-4)
- Context: Calendar export route used `space.name` directly in `Content-Disposition` filename without sanitization. Malicious space names with control characters (CR/LF/quotes) could inject arbitrary HTTP headers.
- Decision: Added `sanitizeForHeader()` helper that strips `\r`, `\n`, `"`, `\\`, collapses whitespace, and trims. Falls back to "couple-moments" if result is empty. Applied to both calendar name and filename.
- Alternatives considered: URL-encode filename — rejected as it doesn't prevent header injection, only filename issues. Validate space name on creation — rejected as too restrictive and doesn't fix existing data.
- Consequences: Header injection vector closed. Legitimate space names preserved (just cleaned). No schema changes or migrations needed. Safe to deploy independently.

## 2026-02-05 - Google Calendar Integration Architecture (M4)
- Context: Users wanted to see their existing calendar commitments (busy times) when planning dates. Manual entry of availability blocks was tedious and error-prone.
- Decision: Implemented OAuth2 flow with Google Calendar API using FreeBusy queries. Tokens encrypted with AES-256-GCM before storage. External blocks displayed as read-only with time ranges, distinct from editable manual blocks. Both block types use dashed border style to indicate unavailability.
- Alternatives considered:
  - Full event sync — rejected as privacy concern (don't need event titles/details, just busy/free)
  - iCal import — rejected as requires manual re-import, no live sync
  - Replace manual blocks entirely — rejected as users may want to mark busy time not in their calendar
- Consequences: Users can connect Google Calendar once and see busy times automatically. Manual blocks remain for ad-hoc unavailability. Color-coded per user for multi-partner visibility. Requires additional env vars (TOKEN_ENCRYPTION_KEY, GOOGLE_* credentials).

## 2026-02-17 - Password reset via signed token + Resend email
- Context: No password recovery path existed. Beta testers who forget their password require manual DB intervention.
- Decision: Token-based reset flow. `PasswordResetToken` table stores a 32-byte hex token with 1-hour expiry and single-use enforcement (`usedAt`). API routes at `/api/auth/forgot-password` and `/api/auth/reset-password`. Email sent via Resend API (fetch-based, no SDK). On reset: all existing sessions are deleted so the user must log in fresh. Email address is never leaked — the forgot-password endpoint always returns the same generic message regardless of whether the email exists.
- Alternatives considered: Magic link login — rejected as it changes the login model. NextAuth credentials — rejected as we have a working custom auth system.
- Consequences: Requires `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in production. Dev without API key logs the reset URL to the console. Requires `NEXT_PUBLIC_APP_URL` in production for correct link generation.

## 2026-06-11 - Mobile calendar: agenda + collapsible month strip
- Context: The desktop month grid was unusable at mobile widths (cells too small for content), which is why mobile previously had an agenda list only. Users still wanted a month-at-a-glance view on mobile.
- Decision: Keep the agenda list as the primary mobile view and add a compact month strip above it (`MonthStrip` in `MobileAgendaView`). Collapsed by default to the current week; expandable to the full month. Day cells show the day number, dots for plans (rose) and memories (memory color), and a continuous horizontal bar for busy blocks — multi-day blocks render as an unbroken line across cells (`blockSpansPrev`/`blockSpansNext` per day, rounded only at span ends). Tapping any day switches the agenda into a day-focused view showing only that day (with an "Add" link pre-filled with that date and an "All days" button to clear); tapping the selected day again clears it.
- Alternatives considered: Full month grid with event titles on mobile — rejected, already proven unreadable. Scroll-to-day instead of day-filter on tap (first iteration) — replaced after user feedback: the click→result relationship was too weak.
- Consequences: Month grid data is serialized server-side in `calendar/page.tsx` (`agendaMonthGrid`) from data already fetched for desktop, so no extra queries.

## 2026-06-11 - "What's ahead" mobile cards: pure tap targets + idea detail page
- Context: Plan and idea cards in the mobile rails crowded titles into a sliver (action pills shared the header row), showed four heavyweight bordered buttons per card, and idea comments opened inline inside a 72%-wide rail card (cramped, buggy). Events had a detail page; ideas only had a redirect stub at `/spaces/[spaceId]/ideas/[ideaId]`.
- Decision: Built a real idea detail page (details, location with photos, schedule/edit/delete actions, comments — mirroring the event page, amber-accented). Both plan and idea cards on mobile are now pure tap targets (chevron + passive comment count, zero inline buttons); all actions live on the detail pages. Rail slides are full-viewport-width with swipe progress dots (`HorizontalRail` is now a client component), which also fixes uneven-height cards looking empty at partial widths. Desktop hover-reveal actions and inline idea comments unchanged.
- Alternatives considered: Overflow ("...") menu per card — rejected as it adds a tap for every action while still cluttering the card. Keeping a "Schedule" button on idea cards — rejected for symmetry with plan cards once the detail page exists.
- Consequences: One consistent interaction model: card → page → act. Scheduling an idea from the detail page navigates to the created event. The old `ideas/[ideaId]` redirect is gone; `ideas/` (list) still redirects to the calendar.

## 2026-07-09 - Revival: plan-first workflow, email/.ics invites over expanded Google OAuth
- Context: App revival kicked off after a development pause. The brief assumed abandoned "Google sign-in" work and no email/test infrastructure; a re-audit showed the Google *Calendar* integration is complete and merged (freebusy + outbound push with partner attendees), Resend email and an ICS export feed already exist, and 8 of 22 June audit findings were already fixed (see `AUDIT.md` §6).
- Decision: (1) New implementation and design work is planned first in `/REVIVAL_PLAN.md` (phases with checkpoints and screenshot-driven Q&A sessions) and executed phase-by-phase; docs actualization and hygiene planning were done directly. (2) Partner engagement ships via transactional email + invite-grade `.ics` attachments (METHOD:REQUEST/CANCEL, SEQUENCE, TZID) — no Google Calendar OAuth requirement for the partner. The existing Google Calendar integration stays as-is; nothing is stripped.
- Alternatives considered: Expanding Google OAuth so the partner also connects — rejected (verification burden, forces a Google account, `.ics` invites land natively in Gmail/Apple/Outlook). Stripping the Google integration entirely — rejected (it works in production and already delivers Google-native invites for connected organizers).
- Consequences: Phase 4 needs a mail module around `src/lib/email.ts` with attachment support, magic-link auth, an `icsSequence` field, and a space-level timezone decision. Completed June-cycle docs moved to `docs/90_archive/`; `rollout_plan.md` now defers to the revival plan.

## ADR Index
- ADR-2026-01-30-custom-session-auth.md
- ADR-2026-01-30-tags-json-string.md
- ADR-2026-01-30-mutation-auth-checks.md

## 2026-07-31 - Demo mode as a per-visitor sandbox (/demo)
- Context: Duet needed a shareable link that shows the product fully populated, without a signup. Onboarding does not serve this: it explains an empty space, and the mobile UI is now picture-heavy enough that an empty space undersells it.
- Decision: `/demo` provisions a throwaway `CoupleSpace` plus two throwaway `User` rows per visitor, signs the visitor in with an ordinary `cm_session`, and deletes the sandbox after `DEMO_TTL_HOURS` (default 24). Content is generated from date offsets against `now` by `src/lib/demo/fixture.ts`; images are static files in `public/demo/` referenced by absolute URL. Guarded by cookie reuse, a per-IP rate limit, a global live-space cap, and a `DEMO_MODE_ENABLED` flag that is off by default.
- Alternatives considered: One shared demo account — rejected because concurrent viewers see each other's edits and the content drifts until re-seeded. Shared read-only account — rejected because a demo where no button works undercuts the pitch. Cloning a template space from the database — rejected because a fixed snapshot goes stale: "today" empties out and upcoming plans slide into the past.
- Consequences: Because a demo user is an ordinary user with an ordinary membership, the whole product works with no demo branching in the domain layer. Only externally-effectful actions needed blocking (Cloudinary upload, Google OAuth, invite codes, feedback mail). The cost is two additive columns, an ordered cleanup routine (only `Session` cascades in this schema), and an hourly cron. Demo rows are filterable everywhere via `isDemo`, so they never pollute real user counts.

## 2026-07-31 - Demo images are downloaded once, never fetched at runtime
- Context: The demo needs ~29 photos. Google Places photos were requested for venue shots, but Google Maps Platform terms permit storing place *IDs* indefinitely while restricting caching of other Places content, photos included.
- Decision: `scripts/fetch-demo-photos.ts` resolves images once into `public/demo/` and records attribution in `public/demo/CREDITS.md`. It supports two sources behind one manifest: Google Places (`--source=places`, the default) and pasted stock URLs (`--source=stock`). Nothing fetches images at request time.
- Alternatives considered: Live Places lookup during provisioning — rejected for adding an API dependency, cost, and latency to every `/demo` click. Hotlinking stock URLs — rejected as fragile.
- Consequences: `/demo` has no runtime dependency on Google. The licensing choice is explicit and documented at the top of the script: committing Places photos to a public repo is likely outside Google's terms, so either use the stock source or keep `public/demo/` out of git and generate it at deploy time.

## 2026-08-04 - Demo uses real Place IDs and fresh Places photos
- Context: The first demo rollout intentionally skipped bundled images. The product already resolves fresh place photos in the browser, and realistic Chicago and travel locations communicate the product better than fictional venue names.
- Decision: Supersede the 2026-07-31 static-image decision for the active demo fixture. Store a curated set of real Google Place IDs, keep mock relationship content and relative dates, and request photo URLs at render time. Preserve author attribution and source links for detail galleries. Do not persist returned Google photo URLs.
- Alternatives considered: Generate and commit stock photos — rejected for now because they are detached from the seeded venues. Download Google Places photos during deployment — rejected because cached Places photos and URLs carry storage restrictions. Fetch during sandbox provisioning — rejected because it adds latency and would persist short-lived URLs.
- Consequences: Demo cards need `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, consume Places photo quota, and fall back gracefully when the API is unavailable. API key referrer restrictions and usage quotas are required production controls. Stored Place IDs should be reviewed or refreshed annually.

## 2026-12-27 - Mobile Home and Memories

The calendar URL serves the mobile Home screen and the desktop month view. On phones, Home leads with the next plan or a saved idea. Tapping the month opens the full calendar. Both views respect the saved time zone, time format and week start.

Duet stores confirmations and favorites as per-user event reactions. A suggested time creates an attributed comment with the sender’s time zone. Only editing a plan can change its scheduled time. These shortcuts work independently of Google Calendar and send no email.

Memories highlights a calendar-day anniversary or the latest past event. Quotes come from comments written after the event started. The chronological album excludes the highlight until search or filters are active.

## 2026-12-29 - Personal notification choices and delivery records

Store Duet email preferences per membership so they apply across devices and remain private to each member of each space. A missing row uses the shared policy defaults. Saving a single switch leaves other choices intact.

The existing reminder record requires an event and cannot represent ideas or retain a cancellation after event deletion. Introduce an additive delivery table with stable source IDs, revisions and bounded retry state. Keep it disconnected from live actions until a sender, unsubscribe flow and duplicate-invitation policy are in place.

## 2026-12-29 - Partner email without calendar access

Use the existing Resend integration and durable queue for partner updates. Keep providers off in previews and require an explicit production switch. An unavailable worker must not fail a saved plan. The daily fallback keeps the scheduler small, so retries may wait when the app is quiet.

Let Google handle linked plan changes and cancellations. Send Duet creation mail when Google was skipped or could not start because there is no account or primary calendar. Suppress it after success or uncertain sync results to avoid duplicate invitations. A partner’s own calendar connection is irrelevant. Until calendar time zones and cancellation payloads are handled, show plan times in Duet and link cancellation notices to Home.

## 2026-12-30 - One calendar zone per space

A shared space defines what a time entered by either partner means, even when their devices are in different zones. Changing the zone preserves existing instants and all-day dates. Use Temporal on the server to reject skipped wall times. Repeated times default to the first occurrence and an unchanged edit keeps the original instant.

Use one [Resend attachment](https://resend.com/docs/api-reference/emails/send-email) on the partner email. Stable event IDs, increasing sequences and a consistent sender let calendar clients match [updates and cancellations](https://datatracker.ietf.org/doc/html/rfc5546#section-3.2.5). Use UTC for timed, non-recurring invitations to disambiguate repeated hours. Keep the last schedule and sequence only while cancellation delivery is pending. No calendar replies are ingested.

Let Google manage linked invitations. Reuse a [client-generated Google event ID](https://developers.google.com/workspace/calendar/api/guides/create-events) across retries of the same insert. Preserve existing attendee responses on edits.

## Links
- READ_THIS_FIRST.md
- docs/00_current/ARCHITECTURE.md
- docs/00_current/CONTEXT.md
- docs/00_current/rollout_plan.md
