# Canonical migration plan

Owner: Account 1 only. Local/dev only until the Owner approves production (ADR-012). Every migration states
preconditions, row-count impact, verification and forward-recovery in its header. Reset locally with
`npm run db:reset`; verify with `npm run db:test`.

| #    | File (`2026121000000N_…`)       | Content                                                                                                                                                 | State                                                 |
| ---- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 0001 | `extensions_schemas_privileges` | pgcrypto, btree_gist, `private`/`ops` schemas, default-privilege lockdown, helpers (`harden_table`, `is_ops_context`, result envelope)                  | written                                               |
| 0002 | `enums`                         | `app_role`, `account_status`, `role_rank`                                                                                                               | written                                               |
| 0003 | `profiles`                      | profiles, guards, signup trigger, own-row RLS                                                                                                           | written                                               |
| 0004 | `audit_events`                  | append-only log, `record_audit`, `ops.record_app_audit`, registration audit                                                                             | written                                               |
| 0005 | `system_state_ownership`        | system_state, one-Owner invariant, `ops.bootstrap_owner`, `ops.transfer_ownership`                                                                      | written                                               |
| 0006 | `permissions_and_account_ops`   | permission catalog (34), Admin grants, policy helpers, `get_my_auth_context`, directory RPCs, `ops.set_account_status/change_role/set_admin_permission` | written                                               |
| 0007 | `idempotency_and_jobs`          | `idempotency_keys`, `background_jobs`, `ops.enqueue/claim/complete/fail_job`                                                                            | written                                               |
| 0008 | `classroom_years_subjects`      | classroom, years, memberships, snapshots, subjects, enrollments, archive freeze, year/membership ops                                                    | written                                               |
| 0009 | `foundation_corrections`        | restores default function privileges (0001 hazard), STABLE volatility fixes, enrollment integrity trigger                                               | written (verification review)                         |
| 0010 | files core                      | folders, files, versions, upload sessions, shares, avatar FK, `private.can_read_file` + file reference resolvers                                        | **planned** (needs Account 4 access rules)            |
| 0011 | learning                        | lessons, resources, assignments, submissions + immutable versions, grades + revisions                                                                   | planned (Account 3)                                   |
| 0012 | notes + communication           | notes/shares, conversations (class conversation seeded on year activation), participants, messages, receipts                                            | planned (Accounts 3/5)                                |
| 0013 | schedule + notifications        | events, reminders, notifications, dedupe                                                                                                                | planned (Account 5)                                   |
| 0014 | archive + deletion              | archive_runs, verification/restore evidence, `ops.archive_year`, deletion requests/approvals (Owner-only execution)                                     | planned (Account 4)                                   |
| 0015 | storage/Drive state             | drive connection (encrypted refresh token), provider config                                                                                             | planned (Account 4; Drive disabled until Owner OAuth) |
| 0016 | RLS completion                  | policy completion for 0010–0015 tables + `year-freeze` triggers on every year-scoped table                                                              | planned                                               |
| 0017 | grant/policy audit              | final deny-by-default audit migration + pgTAP grant matrix (D-036)                                                                                      | planned                                               |
| 0018 | scheduler                       | cron/queue wiring (D-004 undecided)                                                                                                                     | planned, blocked on Owner                             |

Rules: (1) modules request tables with exact access rules via an issue titled `DB request: <table>`;
(2) the pgTAP test ships with the migration; (3) no destructive change without a documented forward-recovery
path; (4) never edit an applied migration — add a new one.

> The contents of 0010–0018 above are a summary; `source/DATABASE_SCHEMA.md` and `source/RLS_POLICY_DESIGN.md` govern the exact tables and policies, and the numbering/grouping may be adjusted by Account 1 (record any change in `DECISIONS.md`).
