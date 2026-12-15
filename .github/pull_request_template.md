## What changed

## Account / module

## Checklist (Definition of Done)

- [ ] `npm run check` passes locally
- [ ] No cross-module deep imports; no shared type redefined outside `src/shared/contracts`
- [ ] Every new table/migration is Account 1's (no migration in a module PR)
- [ ] New endpoints: `.strict()` Zod schema, `requireApproved` first, resource authorization, audit where required
- [ ] No secrets, tokens, Drive IDs, or message/note bodies in logs or audit metadata
- [ ] Tests: allowed, denied (each non-approved status), and archived-year behaviour where relevant
- [ ] Loading / empty / error / permission-denied states; English + Burmese strings
- [ ] Contract change? Linked ADR / DECISIONS.md entry and Account 1 approval
