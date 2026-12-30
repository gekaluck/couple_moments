# Rollout Plan & Backlog

Updated: 2026-12-29

## Status

Private beta, live on Vercel with real usage. **The active delivery plan is `/REVIVAL_PLAN.md` (repo root)** — phases: hygiene → mobile bug squash → design pass → email invites/notifications. This file tracks the backlog ledger and completed-cycle history.

---

## Notification foundation

- Apply `20261229150000_notification_preferences` before serving the new Settings page. This adds tables and enum types without backfilling existing accounts.
- Run `tests/notifications.spec.ts` against disposable Postgres. Verify per-member and per-space isolation, save failures, opt-outs, deduplication, concurrent claims, retries, demo suppression and membership removal.
- Review `16b-notifications-360` and `17b-notifications-desktop` from the screenshot harness. Check that muting email preserves topic choices on both devices.

## Partner email

- Run the notification spec on disposable Postgres. Capture outbound requests locally. Verify a signed-out link returns to the item, both partners can initiate actions, a Google invitation suppresses Duet mail, and a time suggestion generates one reply.
- Check the 360px email, unsubscribe page and Settings screenshots. Verify scanner GETs cannot mute an account. Confirm the signed POST affects just one membership and preserves its topic choices.
- Before enabling production, review the defaults with beta members and configure the sender, app origin, cron and signing secret in DEPLOYMENT.md. Confirm the domain is verified. Previews cannot deliver mail.
- Once authorized for live testing, use two consenting accounts. Verify inbox placement, display, login return, opt-out and re-enable. Check provider failures and stale deliveries. Scheduled reminders remain future work.

## Calendar invitations

- Apply `20261230121500_calendar_invitations` after the notification migration. Check the shared setting on existing spaces, which start in UTC. New spaces use the creator’s device zone.
- Verify the same shared time on two devices in different zones. Switch the space zone and check that existing timed events keep their UTC instant. Check a date-only weekend through a DST change.
- In captured mail, compare UID and SEQUENCE after a new plan, edit, retry and deletion. Verify the cancellation schedule clears on completion. Test opt-out and Google suppression.
- With permission for live delivery, test the verified sender in Apple Calendar, Gmail and Outlook. Check whether each client presents native controls or requires opening the file. Confirm an update and a cancellation affect the same event. Repeat with Google enabled on the organizer only. Verify one guest invitation and no change to a prior RSVP on an unrelated edit.

## Mobile Home and Memories verification

Local checks on 2026-12-27 passed lint, type checking, five unit tests and a production build. The production Playwright run passed 22 tests with no retries. The email-draft test requires a configured support address and passed separately in development. Screenshots use seeded dates and fallback covers.

- Run `tests/mobile.spec.ts` against disposable Postgres for cross-year day selection, repeated creation, quick replies, favorites, note entry and repeating a date.
- Use `CAPTURE_SCREENS=1` with the Playwright screens spec for 390 and 360 px captures. Check the month sheet, search and memory detail at 390 px.
- Before release, try both partners on physical phones. Check an all-day block, a read-only synced busy period, upload and lightbox, long captions and a Google place cover with the intended production configuration.

## Open items (owned by REVIVAL_PLAN.md phases)

| ID | Title | Owner phase |
|---|---|---|
| T-1 | Auth smoke tests (Playwright): register→onboarding, login ok/bad, logout | Phase 1.3 |
| T-2 | Core planning flow tests: create event/idea, schedule idea, delete event reverts idea | Phase 1.3 |
| T-3 | Playwright config + auth/seed helpers + CI step | Phase 1.3 |
| D-2 | Decompose `calendar/page.tsx` (859 lines, inline server actions → `actions.ts`) | Phase 1.5 |
| D-3 | Decompose `events/[eventId]/page.tsx` (806 lines, same approach) | Phase 1.5 |
| — | Activity search: mobile + full-history (server-side `?q=`) | Phase 2 sweep / deferred |
| — | Infinite scroll for Activity/Memories | Deferred |
| DEMO-1 | Verify live Places photo quota, key restrictions, and attribution in production | Demo mode |
| DEMO-2 | Set `DEMO_MODE_ENABLED`, `CRON_SECRET`, `NEXT_PUBLIC_APP_URL` in Vercel, then verify the hourly cleanup cron fires | Demo mode |

---

## Completed cycles

### February 2026 cycle (details: `docs/90_archive/rollout_plan.md` era)
All P0 blockers (password reset, calendar empty state, silent action failures, partner-note delete affordance), all P1 UX items (U-1..U-4, U-6, U-7), landing page, CI blocking lint/type-check, Vercel config, dev.db removal, SESSION_SECRET cleanup. **U-5 (activity filters)** was delivered by the June Activity redesign.

### June 2026 cycle (details: `docs/90_archive/IMPLEMENTATION_PLAN_2026-06.md`)
- Mobile Wins plan fully shipped (Activity row redesign, Memories cards, What's-ahead rails, Settings) — PRs #38–#40.
- Audit quick wins (PR #40): schedule-idea timezone bug (F1), Maps script removal (F3), login rate limiting + password minimum (F5), contrast tokens (F6), orphan file deletion (F9), source-string mismatch (F11), stale-closure fix (F12), PlaceSearch error handling (F14), typo/touch-target fixes (F20 partial).
- Shared event-form parsing extracted to `src/lib/event-form.ts` (D-1 from this ledger — done).
- Mobile calendar redesign: agenda + collapsible month strip, day-tap filtering; idea detail page; cards as pure tap targets (`feat/whats-ahead-redesign`, pending merge).

### Deferred ledger

| Item | Note |
|---|---|
| Email / push notifications | **Now in scope** — REVIVAL_PLAN Phase 4 (email invites + `.ics`, magic-link auth, preferences) |
| Multi-timezone support | Space-level IANA timezone decision scheduled in REVIVAL_PLAN Phase 4.3 |
| Per-user calendar preferences in DB | Cookie-based prefs still acceptable |
| Product name change | Package rename `codex`→`duet` in REVIVAL_PLAN Phase 1 (H4); broader branding undecided |
| Full IA redesign | Out of scope; calendar-centric model stands |
| Full two-way Google Calendar sync | Only if `.ics` invites prove insufficient |
| Multi-user / group expansion | Out of scope |
