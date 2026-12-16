# B — handoff

## Status in one line

Phases 0–5 are written; **nothing has been installed, built or run under Next.js or a database**, so treat the app as unverified until the commands below pass.

## Done

Brand assets and metadata; authenticated shell and navigation; home feed and announcements; floating notepad; personal Drive, upload box and attachments in lesson, assignment, submission, notes and chat; `/about`; `en`/`my` strings.

## Partial / not done

- Component tests for feed, notepad, upload box, attachments and About are not in the repo.
- Playwright covers only browser-rendered screens with a mocked API; no register→approve→login or attach flows.
- Accessibility and 768/1280 px layouts were not audited.
- README, runbooks, DECISIONS and old banners not updated (G10).
- `window.confirm` remains in the identity and classroom `ActionForm`s and in `CalendarScreen` (existing code).

## Gates

| Gate               | Ran?                         | Result                                                                                                                                               | Command for you                                                                                     |
| ------------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| G1 types           | Partial only                 | stand-in React/Next types, test files excluded: 3 errors in A-owned code (see `B_TO_A_REQUESTS.md`) + 1 that also appears on the untouched candidate | `npm ci && npm run typecheck`                                                                       |
| G2 lint            | No                           | UNVERIFIED                                                                                                                                           | `npm run lint`                                                                                      |
| G3 unit/component  | Partial only, **not vitest** | stand-in runner: 20 new tests pass; 29 selected existing tests pass (same as candidate). Other tests not run                                         | `npm run test`                                                                                      |
| G4 boundaries      | Yes                          | pass                                                                                                                                                 | `npm run check:boundaries`                                                                          |
| G5 migrations etc. | Yes                          | pass (all four)                                                                                                                                      | `npm run check:migrations && npm run check:sql && npm run check:workflows && npm run check:secrets` |
| G6 database        | No                           | UNVERIFIED (B changed no SQL)                                                                                                                        | `npm run db:reset && npm run db:test`                                                               |
| G7 build           | No                           | UNVERIFIED; `check:bundle` exits 1 asking for a build                                                                                                | `npm run build && npm run check:bundle`                                                             |
| G8 e2e             | Harness only                 | the 5 new specs pass against a stand-in server, **not** Next.js                                                                                      | `npx playwright install chromium && npm run test:e2e`                                               |
| G9 a11y/i18n       | Partial                      | key parity passes; Escape/focus checked; no keyboard-only audit                                                                                      | manual pass                                                                                         |
| G10 docs           | No                           | not done                                                                                                                                             | –                                                                                                   |

Extra: a browser harness (real components, fake backend, Chromium) passed 81 of 81 checks with no console errors. It is not part of the repo; its output is in `evidence/browser-harness.txt`.

## Decisions taken

- The signed-in area is the route group `src/app/(app)`; URLs do not change. A client gate calls `GET /me`; it is navigation only, not security.
- The notepad's offline buffer is cleared on logout and on account switch, not on session expiry.
- A private file cannot be picked for a shared target (UI rule; the server must enforce it too).
- The old broadcast form was removed from Notifications; admins are linked to Home.
- The logo is used through PNG resizes on a light plate.

## Before you run it

- Merge with A first, or apply the three one-line fixes in `B_TO_A_REQUESTS.md`; otherwise type checking and probably the build fail.
- Serve over HTTPS or `localhost`: `crypto.randomUUID` is unavailable on plain-HTTP origins (existing code relies on it too).
- `NEXT_PUBLIC_APP_URL` sets the Open Graph base URL.
- The **patch** is a text diff: it does not carry the PNG/ICO/JPG files. Take those from the zip.
