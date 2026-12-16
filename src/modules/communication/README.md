# communication (Member 5)

Class, subject and private chat. Domain rules and the service are finished and unit-tested against an in-memory
repository; there is **no database adapter** yet (the tables are not in migrations 001-008).

- `service.ts` chat service (list, find-or-create private, paged messages, idempotent send, edit within 15 min,
  sender delete, moderator delete, read state, year provisioning). `access.ts` is the single access rule.
- `http.ts` handlers for catalog endpoints M-1 to M-7 (route files: `docs/proposals/member-5/API_WIRING.md`).
- `realtime.ts` signal-only subscription helper for private channel `conv:<id>`.
- `ui/ChatScreen.tsx` responsive chat (English/Burmese, light/dark, IME-safe Enter, optimistic send with retry,
  edit/delete/moderate, read-only state), `ui/SectionShell.tsx` temporary navigation wrapper.
- `testing/` in-memory fakes. **Never import from production code**; they are not exported by `index.ts`.

Public API: `src/modules/communication/index.ts`. Details: `docs/proposals/member-5/`.
