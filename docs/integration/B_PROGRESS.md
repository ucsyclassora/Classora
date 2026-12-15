# B — progress

☑ done ☐ not done. "Done" means written and checked as described in `B_HANDOFF.md`; nothing has been built or run under Next.js.

## Phase 0 — Base & brand

- ☑ Candidate compared with member ZIPs (`B_BASELINE.md`)
- ☑ Brand assets, manifest, metadata, `BrandLogo` sizes

## Phase 1 — Global shell

- ☑ Root layout, authenticated route group `src/app/(app)`, `AppShell`, role-aware navigation, About link
- ☑ Loading, error, not-found and account-status screens; branded auth pages; page titles

## Phase 2 — Home feed

- ☑ Feed with dynamic tags, disclosure items, lazy detail, load more, refresh, empty state
- ☑ Announcement composer, edit and delete with in-app confirm dialog

## Phase 3 — Floating notepad

- ☑ Panel / bottom sheet, autosave, conflict choice, offline buffer, counter, focus handling

## Phase 4 — Drive, upload, attachments

- ☑ Personal Drive section on `/drive`
- ☑ Upload box driven by upload-options
- ☑ Attachment components in lesson, assignment, submission, notes and chat screens

## Phase 5 — About and polish

- ☑ Public `/about`, Telegram and Gmail contacts, copy e-mail
- ☑ `en`/`my` key parity test
- ☐ Full accessibility pass (only focus/Escape behaviour was exercised; contrast, 44 px targets and keyboard-only walkthrough not audited)
- ☐ Responsive check at 768 px and 1280 px (320 px was checked)

## Phase 6 — Tests and delivery

- ☑ Unit tests for nav, i18n parity, API client, notepad controller, announcement form, upload options
- ☐ Component tests in the repo for feed, notepad, upload box, attachments, About (needs `@testing-library/react` and `jsdom`)
- ☐ Playwright for register→approve→login and attach flows (needs a real backend)
- ☑ Mocked Playwright spec for home, composer, notepad, About, 320 px
- ☑ Handoff documents, zip, patch
- ☐ README / runbooks / DECISIONS (G10) not updated

## To resume in a new chat

Attach `Classora-B-Result.zip` with the same work order and ask to finish the ☐ items.
