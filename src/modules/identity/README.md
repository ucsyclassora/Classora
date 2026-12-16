# Identity module (Member 2)

Registration, sign-in/out, password recovery, own profile, account approval workflow, roles, delegated admin permissions, ownership transfer, member directory.

```
index.ts            public surface (the ONLY file the app imports — IR-1)
service.ts          createIdentityService: all rules; every method takes a server-resolved AuthContext and returns Result
controller.ts       form -> service adapters used by Server Actions (picks fields by name; no mass assignment)
http.ts             createIdentityHandlers: route-handler adapters for catalog I-4…I-12 (exported, mounted by Member 1)
ports.ts            IdentityRepository, AuthGateway (interfaces)
domain/             account-rules (pure decisions mirroring the SQL), schemas, routes, cursor, types
adapters/           Supabase repository + auth gateway (user-scoped client, RLS applies), session cookie policy
server.ts           per-request composition root (server-only)
ui/                 ActionForm (client), pages (server), module-local en/my messages, CSS module
testing.ts          in-memory repository, fake gateway, fake ops (tests only)
```

- Authority: only the server-resolved `AuthContext`. Services re-check status, permission and rank; the database (`ops.*`) re-checks everything again.
- Writes to account state go through `ops.*` only. This module never imports the service-role client.
- The fake `ops` in `testing.ts` records calls and applies changes **without** re-implementing the SQL rules; tests prove the app layer refuses before reaching the database, not that the SQL is correct.
- Run the module's tests: `npx vitest run src/modules/identity`.

See `docs/proposals/member-2/` for the handoff report, security notes, integration notes and proposals.
