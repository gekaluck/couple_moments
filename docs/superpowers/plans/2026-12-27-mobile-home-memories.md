# Mobile Home and Memories implementation plan

**Goal** Retain planning and history on small screens while giving the next plan and a shared memory priority.

**Architecture** Keep the calendar route and server authorization. Use Next.js server actions, Prisma, responsive React components and Headless UI dialogs. Use Duet reactions for confirmation and hearts, comments for suggestions and notes, and the existing repeat form for new plans.

- [x] Add failing mobile Playwright coverage in tests/mobile.spec.ts for week and month navigation, creation, replies, browsing and repeating.
- [x] Update the mobile shell and calendar page. Replace MobileAgendaView with the week strip and month sheet. Preserve desktop controls, availability and time preferences.
- [x] Update the Memories client and past event page for the feature, month mosaics, search, notes, photos and replay.
- [x] Run lint, type check, unit tests, build and Playwright against disposable Postgres. Compare CAPTURE_SCREENS=1 captures at 390 and 360 px. Record checks in rollout_plan.md.
