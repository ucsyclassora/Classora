-- 0009 — corrections to 0001–0008 found during the verification/stabilization review.
-- Additive only: 0001–0008 are NOT edited (they may already have been applied somewhere).
-- Preconditions: 0008. Row-count impact: none. Verification: supabase/tests/database/007_foundation_corrections.sql.
-- Forward-recovery: every statement is idempotent (CREATE OR REPLACE / DROP TRIGGER IF EXISTS).

-- 1. 0001 ran `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` globally for the migration role.
--    That also strips PUBLIC EXECUTE from every function the same role creates LATER, e.g. pgTAP or any extension
--    installed after the migrations, which makes `set local role authenticated; select is(...)` fail with
--    "permission denied for function". The real control is the explicit per-function REVOKE (enforced by
--    scripts/lib/sql-lint.mjs rule REVOKE-FN and by pgTAP test 001), so restore PostgreSQL's default.
alter default privileges grant execute on functions to public;

-- 2. Volatility: these call jsonb_build_object / to_jsonb / jsonb_each, which are STABLE, not IMMUTABLE.
create or replace function private.ops_ok(p_data jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('ok', true, 'data', p_data) $$;

create or replace function private.ops_fail(p_code text, p_message text)
returns jsonb
language sql
stable
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('ok', false, 'code', p_code, 'message', p_message) $$;

create or replace function private.redact_metadata(p_meta jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when p_meta is null or pg_catalog.jsonb_typeof(p_meta) <> 'object' then '{}'::jsonb
    else coalesce((
      select pg_catalog.jsonb_object_agg(
        t.k,
        case
          when t.k ~* '(password|passwd|token|secret|authorization|cookie|api_?key|email|drive_file_id|session_uri|refresh)'
            then pg_catalog.to_jsonb('[redacted]'::text)
          else t.v
        end)
      from pg_catalog.jsonb_each(p_meta) as t(k, v)
    ), '{}'::jsonb)
  end
$$;
-- CREATE OR REPLACE keeps existing privileges; re-assert them anyway (idempotent).
revoke all on function private.ops_ok(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.ops_fail(text, text) from public, anon, authenticated, service_role;
revoke all on function private.redact_metadata(jsonb) from public, anon, authenticated, service_role;

-- 3. Enrollment integrity. Subject enrollments are written through RLS (enrollments.manage), so the database
--    itself must guarantee that (a) a NEW enrollment targets a currently-active membership of an approved user,
--    and (b) an ended enrollment cannot be silently "un-ended" after its membership ended (re-enrol = new row).
create or replace function private.enrollment_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.academic_year_memberships m
      where m.id = new.membership_id and m.ended_at is null
    ) then
      raise exception 'enrollment requires an active year membership' using errcode = '23514';
    end if;
    if not private.is_approved(new.user_id) then
      raise exception 'enrollment requires an approved account' using errcode = '23514';
    end if;
    if new.ended_at is not null then
      raise exception 'a new enrollment cannot be created already ended' using errcode = '23514';
    end if;
    return new;
  end if;
  -- UPDATE: only ended_at is client-writable (column grant); it can be set once, never cleared or moved.
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended enrollment cannot be changed' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.enrollment_integrity() from public, anon, authenticated, service_role;

drop trigger if exists enrollments_integrity on public.subject_enrollments;
create trigger enrollments_integrity before insert or update on public.subject_enrollments
  for each row execute function private.enrollment_integrity();
