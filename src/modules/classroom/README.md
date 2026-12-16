# Classroom module (Member 2)

Classroom settings, academic years (create/edit planned/activate), year memberships, subjects, subject enrollments, "my years", and the `ClassroomPort` implementation.

```
index.ts            public surface (the ONLY file the app imports — IR-1)
service.ts          createClassroomService + createClassroomPort
controller.ts       form -> service adapters used by Server Actions
http.ts             createClassroomHandlers: route-handler adapters for catalog C-1…C-3, C-5…C-8 (exported, mounted by Member 1)
ports.ts            ClassroomRepository (interface)
domain/             rules (year lifecycle, archive-aware visibility, enrollment diff), schemas, types
adapters/           Supabase repository (user-scoped client, RLS applies)
server.ts           per-request composition root + getClassroomPort() (server-only)
ui/                 ActionForm (client), pages (server), module-local en/my messages, CSS module
testing.ts          in-memory repository + fake ops (tests only)
```

- Year and membership writes go through `ops.*`; subject/classroom writes use the user-scoped client (RLS) and are audited by the app (see SCHEMA_PROPOSAL S-P2).
- **Not implemented:** archiving a year (C-4) — `ops.archive_year` does not exist in migrations 001–008.
- `ClassroomPort` facts about users other than the caller fail closed under RLS (see CONTRACT_PROPOSAL C-P8).
- Run the module's tests: `npx vitest run src/modules/classroom`.
