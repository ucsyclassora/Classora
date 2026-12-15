# Test checklist

## Automated (files)

- `learning/domain/domain.test.ts` — URL rules, exact score arithmetic, acceptance window (incl. exactly-at-due), text hygiene, keyset pagination.
- `learning/contracts/schemas.test.ts` — strict write schemas, mass-assignment rejection, defaults, control characters, Burmese text.
- `learning/services/{lessons,assignments,submissions,grades,stats}.test.ts` — see the matrix below.
- `learning/i18n/messages.test.ts` — EN/MY parity, placeholders, every issue code localized, no Zawgyi-range code points.
- `learning/ui/ui.test.tsx`, `administration/learning/ui/ui.test.tsx`, `notes/ui/ui.test.tsx` — escaping, link safety, states, locale.
- `notes/services/notes.test.ts`; `administration/learning/services/dashboard.test.ts`.

| Risk                                                                          | Covered by                                           |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| Unauthenticated/pending/rejected/suspended/disabled                           | lessons, submissions, notes tests (`it.each`)        |
| Role without permission (member, plain admin) denied; delegated admin allowed | lessons, assignments, grades, submissions, dashboard |
| IDOR: other student's submission/grade/note                                   | submissions, grades, notes tests                     |
| Draft/hidden resource indistinguishable from missing                          | lessons, notes                                       |
| Mass assignment                                                               | schemas.test                                         |
| Deadline boundary, late flag, block policy, closed                            | domain + submissions tests                           |
| Immutable versions, replay, key reuse, concurrent submit/grade                | submissions, grades                                  |
| Score bounds, precision, self-grading, revision reason, release visibility    | grades                                               |
| Archived year read-only everywhere                                            | lessons, assignments, submissions, grades, notes     |
| Audit has no content; audit failure fails closed                              | lessons, grades, notes                               |
| Stored XSS rendering, link safety                                             | ui tests                                             |
| Dashboard shows only permitted aggregates                                     | dashboard tests                                      |

## Manual checks required once persistence is wired (cannot be automated here)

1. Two browsers submit to the same assignment at once ⇒ exactly one version per number.
2. As a student, open `/admin/learning` ⇒ denied; open another student's note URL ⇒ 404.
3. As Owner open a private note URL of a student ⇒ 404 (no admin path).
4. Archive a year ⇒ every write in the three modules answers read-only; reads still work for former members.
5. Release a grade, revise it, confirm the student still sees the old revision until re-release; confirm one notification event per release.
6. Burmese UI: long Burmese answer (≈ 50 000 chars) submits; text renders without clipping on a 360 px viewport; light/dark themes legible; keyboard-only submit/grade flow; screen-reader announcement of success/error.
7. Supabase RLS tests per PERSISTENCE_REQUIREMENTS.md §5.
