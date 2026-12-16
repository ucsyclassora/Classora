# Runbook — one-time Owner bootstrap

**Who:** the Owner, as the database operator. **Where:** a SQL session connected as the migration/schema-owner role
(`postgres` locally and in the Supabase SQL editor). **Never** through the app, an API route, the service-role key or CI.
`ops.bootstrap_owner` is executable only by that role; `EXECUTE` is revoked from `service_role`, `authenticated`, `anon` and PUBLIC.

## Preconditions

- Migrations 0001–0005 applied (`system_state.owner_bootstrapped_at IS NULL`).
- The Owner has **registered** through the normal signup and **confirmed their email**.

## Steps (local rehearsal first)

1. `npm run db:start && npm run db:reset`, then `npm run dev`; register `owner@example.test`; open Inbucket (`http://127.0.0.1:54324`) and confirm the email.
2. Find the user id: `select id, email, email_confirmed_at from auth.users where email = 'owner@example.test';`
3. Bootstrap: `select ops.bootstrap_owner('<that-uuid>');`
4. Verify:
   ```sql
   select id, role, account_status from public.profiles where role = 'owner';      -- exactly one row, approved
   select owner_bootstrapped_at, owner_bootstrapped_by from public.system_state;   -- set
   select action, occurred_at from public.audit_events where action = 'ownership.bootstrapped';
   ```
5. A second call fails with `Owner has already been bootstrapped`. That is correct.

## Failure modes

| Error                                            | Meaning / fix                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `auth user … does not exist`                     | Register first; use the id from `auth.users`.                            |
| `email … is not confirmed`                       | Confirm the email, then retry.                                           |
| `permission denied for function bootstrap_owner` | You are not connected as the schema-owner role.                          |
| `Owner has already been bootstrapped`            | Done already; use `ops.transfer_ownership` from the app to change Owner. |

## Wrong person bootstrapped?

Before any real data exists (local/dev): `npm run db:reset` and repeat. After real use there is intentionally **no** shortcut: the
Owner transfers ownership through the app (re-authentication required). Direct SQL surgery on `profiles`/`system_state` bypasses
the audit trail and must be recorded by the operator as an incident.

## After bootstrap (production, Stage 5)

Enable MFA for the Owner, keep the Owner email unique and recoverable, and store no credentials in Git or chat.
