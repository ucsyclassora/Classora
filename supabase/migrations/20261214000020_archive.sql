-- 20261214000020_archive.sql — archive runs, backup/verification/restore evidence, retention and Owner-approved deletion.
-- Preconditions: 0001 (harden_table, ops helpers), 0006 (permissions), 0007 (jobs), 0008 (years, member snapshots),
-- 0016 (files, file_versions, drive_objects).
--
-- Access model: every table here is SERVER-ONLY (no grants, no policies, not even for service_role). The only way in is the
-- ops.archive_* functions below, EXECUTE for service_role. Who may call which step is decided by the application service
-- (archive.view / archive.operate / archive.approve_deletion + recent re-authentication); ops.archive_year checks the actor
-- itself. The triggers below are defence in depth: they refuse the dangerous shortcuts even for a buggy server.
--
-- These tables have no academic_year_id freeze trigger ON PURPOSE: they describe a year precisely after it is archived.

create table public.archive_runs (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  state            text not null check (state in ('frozen', 'backing_up', 'verifying', 'restore_testing', 'retention_pending',
                                                  'retention_running', 'retention_expired', 'deletion_approved', 'deleted', 'failed')),
  initiated_by     uuid not null references public.profiles (id) on delete restrict,
  created_at       timestamptz(3) not null default date_trunc('milliseconds', clock_timestamp()),
  state_changed_at timestamptz(3) not null default date_trunc('milliseconds', clock_timestamp()),
  failure_reason   text null check (failure_reason is null or char_length(failure_reason) <= 200),
  -- A year is archived once; a failed run is retried in place.
  constraint archive_runs_one_per_year unique (academic_year_id)
);
create index archive_runs_feed_idx on public.archive_runs (created_at desc, id desc);
create index archive_runs_state_idx on public.archive_runs (state);

create table public.backup_runs (
  id              uuid primary key,
  archive_run_id  uuid not null references public.archive_runs (id) on delete restrict,
  attempt         integer not null check (attempt > 0),
  kind            text not null check (kind in ('database', 'drive')),
  state           text not null check (state in ('running', 'completed', 'failed')),
  started_at      timestamptz(3) not null,
  finished_at     timestamptz(3) null,
  manifest_sha256 text null check (manifest_sha256 is null or manifest_sha256 ~ '^[0-9a-f]{64}$'),
  row_counts      jsonb null,
  file_count      integer null check (file_count >= 0),
  total_bytes     bigint null check (total_bytes >= 0),
  location_ref    text null check (location_ref is null or char_length(location_ref) <= 500),
  error           text null check (error is null or char_length(error) <= 200),
  constraint backup_runs_key unique (archive_run_id, attempt, kind)
);

create table public.archive_manifests (
  archive_run_id uuid not null references public.archive_runs (id) on delete restrict,
  attempt        integer not null check (attempt > 0),
  manifest       jsonb not null,
  created_at     timestamptz(3) not null default date_trunc('milliseconds', clock_timestamp()),
  primary key (archive_run_id, attempt)
);

create table public.backup_verifications (
  id             uuid primary key,
  seq            bigint generated always as identity,
  archive_run_id uuid not null references public.archive_runs (id) on delete restrict,
  attempt        integer not null check (attempt > 0),
  state          text not null check (state in ('passed', 'failed')),
  checks         jsonb not null,
  verified_at    timestamptz(3) not null,
  verified_by    uuid null references public.profiles (id) on delete restrict
);
create index backup_verifications_run_idx on public.backup_verifications (archive_run_id, seq desc);

create table public.restore_tests (
  id              uuid primary key,
  seq             bigint generated always as identity,
  archive_run_id  uuid not null references public.archive_runs (id) on delete restrict,
  attempt         integer not null check (attempt > 0),
  state           text not null check (state in ('passed', 'failed')),
  checks          jsonb not null,
  evidence_sha256 text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  tested_at       timestamptz(3) not null,
  tested_by       uuid null references public.profiles (id) on delete restrict
);
create index restore_tests_run_idx on public.restore_tests (archive_run_id, seq desc);

create table public.archive_retention (
  archive_run_id  uuid primary key references public.archive_runs (id) on delete restrict,
  verification_id uuid not null references public.backup_verifications (id) on delete restrict,
  restore_test_id uuid not null references public.restore_tests (id) on delete restrict,
  started_at      timestamptz(3) not null,
  expires_at      timestamptz(3) not null,
  state           text not null check (state in ('running', 'expired', 'held', 'closed'))
);

create table public.deletion_approvals (
  id                           uuid primary key,
  archive_run_id               uuid not null references public.archive_runs (id) on delete restrict,
  requested_by                 uuid not null references public.profiles (id) on delete restrict,
  requested_at                 timestamptz(3) not null,
  scope_sha256                 text not null check (scope_sha256 ~ '^[0-9a-f]{64}$'),
  state                        text not null check (state in ('requested', 'approved', 'executed', 'cancelled', 'expired')),
  approved_by                  uuid null references public.profiles (id) on delete restrict,
  approved_at                  timestamptz(3) null,
  approval_reauth_at           timestamptz(3) null,
  approval_confirmation_sha256 text null check (approval_confirmation_sha256 is null or approval_confirmation_sha256 ~ '^[0-9a-f]{64}$'),
  approval_request_id          text null,
  approval_valid_until         timestamptz(3) null,
  executed_at                  timestamptz(3) null,
  executed_by                  uuid null references public.profiles (id) on delete restrict,
  constraint deletion_approved_complete check (
    state not in ('approved', 'executed')
    or (approved_by is not null and approved_at is not null and approval_reauth_at is not null
        and approval_confirmation_sha256 is not null and approval_request_id is not null and approval_valid_until is not null)),
  constraint deletion_executed_pair check ((state = 'executed') = (executed_at is not null and executed_by is not null))
);
create unique index deletion_one_open_idx on public.deletion_approvals (archive_run_id) where state in ('requested', 'approved');

select private.harden_table('public.archive_runs');
select private.harden_table('public.backup_runs');
select private.harden_table('public.archive_manifests');
select private.harden_table('public.backup_verifications');
select private.harden_table('public.restore_tests');
select private.harden_table('public.archive_retention');
select private.harden_table('public.deletion_approvals');

do $$
declare t text;
begin
  foreach t in array array['archive_runs', 'backup_runs', 'archive_manifests', 'backup_verifications', 'restore_tests',
                           'archive_retention', 'deletion_approvals'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function private.immutable_row()', t || '_no_delete', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.immutable_row()', t || '_no_truncate', t);
  end loop;
  create trigger backup_runs_finished_immutable before update on public.backup_runs
    for each row when (old.state <> 'running') execute function private.immutable_row();
  foreach t in array array['archive_manifests', 'backup_verifications', 'restore_tests'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.immutable_row()', t || '_immutable', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Guards.
create or replace function private.archive_now()
returns timestamptz language sql volatile set search_path = ''
as $$ select pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) $$;
revoke all on function private.archive_now() from public, anon, authenticated, service_role;

create or replace function private.archive_run_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt integer;
  r         public.archive_retention%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.state <> 'frozen' then
      raise exception 'archive runs start as frozen' using errcode = '23514';
    end if;
    if private.year_status(new.academic_year_id) is distinct from 'archived' then
      raise exception 'only an archived year can have an archive run' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.id <> old.id or new.academic_year_id <> old.academic_year_id or new.initiated_by <> old.initiated_by or new.created_at <> old.created_at then
    raise exception 'archive run identity is immutable' using errcode = '55000';
  end if;
  if new.state = old.state then
    return new;
  end if;
  if not (case old.state
            when 'frozen' then new.state = 'backing_up'
            when 'backing_up' then new.state in ('verifying', 'failed')
            when 'verifying' then new.state in ('restore_testing', 'failed')
            when 'restore_testing' then new.state in ('retention_pending', 'failed')
            when 'retention_pending' then new.state = 'retention_running'
            when 'retention_running' then new.state = 'retention_expired'
            when 'retention_expired' then new.state = 'deletion_approved'
            when 'deletion_approved' then new.state in ('deleted', 'retention_expired')
            when 'failed' then new.state = 'backing_up'
            else false
          end) then
    raise exception 'illegal archive run transition % -> %', old.state, new.state using errcode = '23514';
  end if;

  -- Each forward step needs its evidence to exist already.
  select max(b.attempt) into v_attempt from public.backup_runs b where b.archive_run_id = new.id;
  if new.state = 'verifying'
     and (select count(*) from public.backup_runs b
            where b.archive_run_id = new.id and b.attempt = v_attempt and b.state = 'completed') <> 2 then
    raise exception 'verification needs a completed database AND drive backup' using errcode = '23514';
  end if;
  if new.state = 'restore_testing'
     and coalesce((select v.state from public.backup_verifications v
                    where v.archive_run_id = new.id and v.attempt = v_attempt order by v.seq desc limit 1), '') <> 'passed' then
    raise exception 'restore testing needs a passed verification of the latest backup' using errcode = '23514';
  end if;
  if new.state = 'retention_pending'
     and coalesce((select t.state from public.restore_tests t
                    where t.archive_run_id = new.id and t.attempt = v_attempt order by t.seq desc limit 1), '') <> 'passed' then
    raise exception 'retention needs a passed restore test of the latest backup' using errcode = '23514';
  end if;
  if new.state in ('retention_running', 'retention_expired', 'deletion_approved', 'deleted') then
    -- FOR SHARE: a concurrent hold (UPDATE) waits for this transaction, so a hold can never slip in between check and move.
    select * into r from public.archive_retention x where x.archive_run_id = new.id for share;
    if not found then
      raise exception 'no retention record' using errcode = '23514';
    end if;
    -- Only a RUNNING or EXPIRED window can lead anywhere; held and closed never do.
    if new.state in ('retention_expired', 'deletion_approved', 'deleted')
       and r.state not in ('running', 'expired')
       and not (new.state = 'retention_expired' and old.state = 'deletion_approved') then
      raise exception 'retention is held or closed' using errcode = '23514';
    end if;
    -- A lapsed approval may always fall back to retention_expired (old = deletion_approved); everything else waits for the clock.
    if new.state in ('retention_expired', 'deletion_approved', 'deleted') and old.state <> 'deletion_approved'
       and private.archive_now() < r.expires_at then
      raise exception 'retention has not elapsed' using errcode = '23514';
    end if;
    if new.state in ('deletion_approved', 'deleted') and private.archive_now() < r.expires_at then
      raise exception 'retention has not elapsed' using errcode = '23514';
    end if;
  end if;
  if new.state = 'deletion_approved'
     and not exists (select 1 from public.deletion_approvals d where d.archive_run_id = new.id and d.state = 'requested') then
    raise exception 'approval needs an open deletion request' using errcode = '23514';
  end if;
  if new.state = 'retention_expired' and old.state = 'deletion_approved'
     and exists (select 1 from public.deletion_approvals d where d.archive_run_id = new.id and d.state = 'approved') then
    raise exception 'an open approval must lapse or be cancelled first' using errcode = '23514';
  end if;
  if new.state = 'deleted'
     and not exists (select 1 from public.deletion_approvals d
                      where d.archive_run_id = new.id and d.state = 'executed'
                        and d.executed_at >= d.approved_at and d.executed_at <= d.approval_valid_until + interval '1 second') then
    raise exception 'deleted requires an executed Owner approval' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.archive_run_guard() from public, anon, authenticated, service_role;
create trigger archive_runs_guard before insert or update on public.archive_runs
  for each row execute function private.archive_run_guard();

create or replace function private.archive_evidence_stamp()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_want text := case when tg_table_name = 'backup_verifications' then 'verifying' else 'restore_testing' end;
begin
  if tg_table_name = 'backup_verifications' then
    new.verified_at := private.archive_now();
  else
    new.tested_at := private.archive_now();
  end if;
  -- Evidence is recorded only during its own step (or later, as a FAILED re-check that puts retention on hold).
  if new.state = 'passed'
     and (select a.state from public.archive_runs a where a.id = new.archive_run_id) is distinct from v_want then
    raise exception 'passing evidence can only be recorded during its own step' using errcode = '23514';
  end if;
  if new.state = 'failed' then
    update public.archive_retention set state = 'held'
      where archive_run_id = new.archive_run_id and state in ('running', 'expired');
  end if;
  return new;
end
$$;
revoke all on function private.archive_evidence_stamp() from public, anon, authenticated, service_role;
create trigger backup_verifications_stamp before insert on public.backup_verifications
  for each row execute function private.archive_evidence_stamp();
create trigger restore_tests_stamp before insert on public.restore_tests
  for each row execute function private.archive_evidence_stamp();

create or replace function private.archive_retention_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v public.backup_verifications%rowtype;
  t public.restore_tests%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.archive_run_id <> old.archive_run_id or new.verification_id <> old.verification_id
       or new.restore_test_id <> old.restore_test_id or new.started_at <> old.started_at or new.expires_at <> old.expires_at then
      raise exception 'the retention window is immutable' using errcode = '55000';
    end if;
    if new.state <> old.state
       and not ((old.state = 'running' and new.state in ('expired', 'held', 'closed'))
                or (old.state = 'expired' and new.state in ('held', 'closed'))) then
      raise exception 'illegal retention transition % -> %', old.state, new.state using errcode = '23514';
    end if;
    if new.state = 'expired' and old.state <> 'expired' and private.archive_now() < new.expires_at then
      raise exception 'retention cannot expire before its time' using errcode = '23514';
    end if;
    return new;
  end if;

  select * into v from public.backup_verifications x where x.id = new.verification_id;
  select * into t from public.restore_tests x where x.id = new.restore_test_id;
  if new.state <> 'running'
     or (select a.state from public.archive_runs a where a.id = new.archive_run_id) is distinct from 'retention_pending'
     or v.archive_run_id is distinct from new.archive_run_id or t.archive_run_id is distinct from new.archive_run_id
     or v.state is distinct from 'passed' or t.state is distinct from 'passed' or v.attempt is distinct from t.attempt
     or v.attempt is distinct from (select max(b.attempt) from public.backup_runs b where b.archive_run_id = new.archive_run_id)
     or v.id is distinct from (select x.id from public.backup_verifications x where x.archive_run_id = new.archive_run_id order by x.seq desc limit 1)
     or t.id is distinct from (select x.id from public.restore_tests x where x.archive_run_id = new.archive_run_id order by x.seq desc limit 1)
     or (select count(*) from public.backup_runs b
           where b.archive_run_id = new.archive_run_id and b.attempt = v.attempt and b.state = 'completed') <> 2 then
    raise exception 'retention needs the latest passed verification and restore test of the latest complete backup' using errcode = '23514';
  end if;
  -- D-033: the clock starts at the later of the two passes and runs at least two calendar months (UTC).
  if new.started_at <> greatest(v.verified_at, t.tested_at)
     or new.expires_at < ((new.started_at at time zone 'UTC') + interval '2 months') at time zone 'UTC' then
    raise exception 'retention window is shorter than the policy or starts at the wrong moment' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.archive_retention_guard() from public, anon, authenticated, service_role;
create trigger archive_retention_guard before insert or update on public.archive_retention
  for each row execute function private.archive_retention_guard();

create or replace function private.deletion_approval_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r public.archive_retention%rowtype;
  v_run text;
  c_permission constant text := 'archive.approve_deletion';
begin
  select a.state into v_run from public.archive_runs a where a.id = new.archive_run_id;
  select * into r from public.archive_retention x where x.archive_run_id = new.archive_run_id;

  if tg_op = 'INSERT' then
    if new.state <> 'requested' or v_run is distinct from 'retention_expired'
       or r.archive_run_id is null or r.state not in ('running', 'expired') or private.archive_now() < r.expires_at then
      raise exception 'deletion can only be requested after retention has elapsed' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.archive_run_id <> old.archive_run_id or new.requested_by <> old.requested_by
     or new.requested_at <> old.requested_at or new.scope_sha256 <> old.scope_sha256 then
    raise exception 'a deletion request is immutable' using errcode = '55000';
  end if;
  if new.state = old.state then
    raise exception 'a deletion approval changes only by changing state' using errcode = '55000';
  end if;
  if not ((old.state = 'requested' and new.state in ('approved', 'cancelled', 'expired'))
          or (old.state = 'approved' and new.state in ('executed', 'cancelled', 'expired'))) then
    raise exception 'illegal deletion approval transition % -> %', old.state, new.state using errcode = '23514';
  end if;

  if new.state = 'approved' then
    new.approved_at := private.archive_now();
    if v_run is distinct from 'deletion_approved' or r.state not in ('running', 'expired') or new.approved_at < r.expires_at
       or coalesce((select p.role::text from public.profiles p where p.id = new.approved_by), '') <> 'owner'
       or not private.has_permission(new.approved_by, c_permission) then
      raise exception 'only the Owner can approve, after retention has elapsed' using errcode = '23514';
    end if;
    if new.approval_valid_until is null or new.approval_valid_until > new.approved_at + interval '7 days 1 minute'
       or new.approval_valid_until <= new.approved_at then
      raise exception 'an approval is valid for at most 7 days' using errcode = '23514';
    end if;
    -- The re-authentication behind an approval must be recent (10 minutes + skew) and not in the future.
    if new.approval_reauth_at is null or new.approval_reauth_at > new.approved_at + interval '1 minute'
       or new.approved_at - new.approval_reauth_at > interval '11 minutes' then
      raise exception 'approval needs a recent re-authentication' using errcode = '23514';
    end if;
  elsif new.state = 'executed' then
    new.executed_at := private.archive_now();
    if new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at
       or new.approval_valid_until is distinct from old.approval_valid_until
       or new.approval_reauth_at is distinct from old.approval_reauth_at
       or new.approval_confirmation_sha256 is distinct from old.approval_confirmation_sha256
       or new.approval_request_id is distinct from old.approval_request_id
       or private.archive_now() > old.approval_valid_until or r.state not in ('running', 'expired')
       or v_run is distinct from 'deletion_approved'
       or coalesce((select p.role::text from public.profiles p where p.id = new.executed_by), '') <> 'owner'
       or not private.has_permission(new.executed_by, c_permission) then
      raise exception 'execution needs an unexpired Owner approval' using errcode = '23514';
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.deletion_approval_guard() from public, anon, authenticated, service_role;
create trigger deletion_approvals_guard before insert or update on public.deletion_approvals
  for each row execute function private.deletion_approval_guard();

-- ---------------------------------------------------------------------------------------------
-- C-4: archive an academic year. One transaction: member/permission snapshot, freeze, archive run, audit.
create or replace function ops.archive_year(p_actor uuid, p_year uuid, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_deny   jsonb;
  v_status text;
  v_run    uuid;
begin
  v_deny := private.ops_actor_check(p_actor, 'years.archive');
  if v_deny is not null then return v_deny; end if;

  select y.status into v_status from public.academic_years y where y.id = p_year for update;
  if not found then
    return private.ops_fail('NOT_FOUND', 'Academic year not found');
  end if;
  if v_status = 'archived' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'This academic year is already archived');
  end if;
  if v_status <> 'active' then
    return private.ops_fail('CONFLICT', 'Only the active academic year can be archived');
  end if;

  -- Snapshot BEFORE the freeze: everyone who was ever a member of the year, plus Owner/senior admins/admins at this moment.
  insert into public.academic_year_member_snapshots (academic_year_id, user_id, role, account_status, was_member, permissions)
  select p_year, p.id, p.role, p.account_status,
         exists (select 1 from public.academic_year_memberships m where m.academic_year_id = p_year and m.user_id = p.id),
         coalesce(private.effective_permissions(p.id), '{}'::text[])
    from public.profiles p
   where p.role::text in ('owner', 'senior_admin', 'admin')
      or exists (select 1 from public.academic_year_memberships m where m.academic_year_id = p_year and m.user_id = p.id);

  update public.academic_years
     set status = 'archived', archived_at = pg_catalog.now(), archived_by = p_actor
   where id = p_year;

  insert into public.archive_runs (academic_year_id, state, initiated_by)
  values (p_year, 'frozen', p_actor)
  returning id into v_run;

  perform private.record_audit(p_actor, 'year.archived', 'academic_year', p_year::text, p_year, 'success', null,
                               pg_catalog.jsonb_build_object('archiveRunId', v_run), p_request_id);
  perform private.record_audit(p_actor, 'archive.frozen', 'archive_run', v_run::text, p_year, 'success', null,
                               '{}'::jsonb, p_request_id);
  return private.ops_ok(pg_catalog.jsonb_build_object('academicYearId', p_year, 'archiveRunId', v_run));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Persistence functions used by the server adapter. Rows travel as jsonb.
create or replace function ops.archive_list_runs(
  p_limit integer, p_before_at timestamptz default null, p_before_id uuid default null, p_state text default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
    from (select * from public.archive_runs a
           where (p_state is null or a.state = p_state)
             and (p_before_at is null or a.created_at < p_before_at or (a.created_at = p_before_at and a.id < p_before_id))
           order by a.created_at desc, a.id desc
           limit greatest(1, least(p_limit, 201))) x
$$;

create or replace function ops.archive_get_run(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select pg_catalog.to_jsonb(a) from public.archive_runs a where a.id = p_id $$;

-- Compare-and-set: false (and nothing changes) unless the run is currently in p_from.
create or replace function ops.archive_transition_run(p_id uuid, p_from text, p_to text, p_reason text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.archive_runs
     set state = p_to, state_changed_at = private.archive_now(), failure_reason = p_reason
   where id = p_id and state = p_from;
  return found;
end
$$;

create or replace function ops.archive_latest_attempt(p_run uuid)
returns integer language sql stable security definer set search_path = ''
as $$ select max(b.attempt) from public.backup_runs b where b.archive_run_id = p_run $$;

create or replace function ops.archive_insert_backup_run(p_row jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_run uuid := (p_row->>'archive_run_id')::uuid;
  v_max integer;
begin
  -- A backup starts as RUNNING, inside a run that is backing up, for the current attempt or the next one.
  if p_row->>'state' <> 'running'
     or (select a.state from public.archive_runs a where a.id = v_run) is distinct from 'backing_up' then
    raise exception 'a backup can only start running, while the run is backing up' using errcode = '23514';
  end if;
  select coalesce(max(b.attempt), 0) into v_max from public.backup_runs b where b.archive_run_id = v_run;
  if (p_row->>'attempt')::integer not in (greatest(v_max, 1), v_max + 1) then
    raise exception 'attempt numbers are sequential' using errcode = '23514';
  end if;
  insert into public.backup_runs (id, archive_run_id, attempt, kind, state, started_at)
  values ((p_row->>'id')::uuid, v_run, (p_row->>'attempt')::integer, p_row->>'kind', 'running', private.archive_now());
end
$$;

-- Only a RUNNING backup can change; a finished one is evidence.
create or replace function ops.archive_update_backup_run(p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.backup_runs b set
    state           = coalesce(p_patch->>'state', b.state),
    finished_at     = coalesce((p_patch->>'finished_at')::timestamptz, b.finished_at),
    manifest_sha256 = coalesce(p_patch->>'manifest_sha256', b.manifest_sha256),
    row_counts      = coalesce(p_patch->'row_counts', b.row_counts),
    file_count      = coalesce((p_patch->>'file_count')::integer, b.file_count),
    total_bytes     = coalesce((p_patch->>'total_bytes')::bigint, b.total_bytes),
    location_ref    = coalesce(p_patch->>'location_ref', b.location_ref),
    error           = coalesce(p_patch->>'error', b.error)
  where b.id = p_id and b.state = 'running'
    and (coalesce(p_patch->>'state', b.state) <> 'completed' or (p_patch->>'finished_at') is not null);
  if not found then
    raise exception 'backup run is not running' using errcode = '55000';
  end if;
end
$$;

create or replace function ops.archive_list_backup_runs(p_run uuid, p_attempt integer)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b) order by b.kind), '[]'::jsonb)
    from public.backup_runs b where b.archive_run_id = p_run and b.attempt = p_attempt
$$;

create or replace function ops.archive_save_manifest(p_run uuid, p_attempt integer, p_manifest jsonb)
returns void language sql security definer set search_path = ''
as $$ insert into public.archive_manifests (archive_run_id, attempt, manifest) values (p_run, p_attempt, p_manifest) $$;

create or replace function ops.archive_get_manifest(p_run uuid, p_attempt integer)
returns jsonb language sql stable security definer set search_path = ''
as $$ select m.manifest from public.archive_manifests m where m.archive_run_id = p_run and m.attempt = p_attempt $$;

create or replace function ops.archive_insert_verification(p_row jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.backup_verifications (id, archive_run_id, attempt, state, checks, verified_at, verified_by)
  values ((p_row->>'id')::uuid, (p_row->>'archive_run_id')::uuid, (p_row->>'attempt')::integer, p_row->>'state',
          p_row->'checks', private.archive_now(), (p_row->>'verified_by')::uuid)
$$;

create or replace function ops.archive_latest_verification(p_run uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.to_jsonb(v) from public.backup_verifications v where v.archive_run_id = p_run order by v.seq desc limit 1
$$;

create or replace function ops.archive_insert_restore_test(p_row jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.restore_tests (id, archive_run_id, attempt, state, checks, evidence_sha256, tested_at, tested_by)
  values ((p_row->>'id')::uuid, (p_row->>'archive_run_id')::uuid, (p_row->>'attempt')::integer, p_row->>'state',
          p_row->'checks', p_row->>'evidence_sha256', private.archive_now(), (p_row->>'tested_by')::uuid)
$$;

create or replace function ops.archive_latest_restore_test(p_run uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.to_jsonb(t) from public.restore_tests t where t.archive_run_id = p_run order by t.seq desc limit 1
$$;

create or replace function ops.archive_get_retention(p_run uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select pg_catalog.to_jsonb(r) from public.archive_retention r where r.archive_run_id = p_run $$;

create or replace function ops.archive_insert_retention(p_row jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.archive_retention (archive_run_id, verification_id, restore_test_id, started_at, expires_at, state)
  values ((p_row->>'archive_run_id')::uuid, (p_row->>'verification_id')::uuid, (p_row->>'restore_test_id')::uuid,
          (p_row->>'started_at')::timestamptz, (p_row->>'expires_at')::timestamptz, p_row->>'state')
$$;

create or replace function ops.archive_set_retention_state(p_run uuid, p_state text)
returns void language sql security definer set search_path = ''
as $$ update public.archive_retention set state = p_state where archive_run_id = p_run $$;

create or replace function ops.archive_insert_deletion(p_row jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.deletion_approvals (id, archive_run_id, requested_by, requested_at, scope_sha256, state)
  values ((p_row->>'id')::uuid, (p_row->>'archive_run_id')::uuid, (p_row->>'requested_by')::uuid,
          (p_row->>'requested_at')::timestamptz, p_row->>'scope_sha256', p_row->>'state')
$$;

create or replace function ops.archive_get_deletion(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select pg_catalog.to_jsonb(d) from public.deletion_approvals d where d.id = p_id $$;

create or replace function ops.archive_find_open_deletion(p_run uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.to_jsonb(d) from public.deletion_approvals d
   where d.archive_run_id = p_run and d.state in ('requested', 'approved') limit 1
$$;

create or replace function ops.archive_update_deletion(p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.deletion_approvals d set
    state                        = coalesce(p_patch->>'state', d.state),
    approved_by                  = coalesce((p_patch->>'approved_by')::uuid, d.approved_by),
    approved_at                  = coalesce((p_patch->>'approved_at')::timestamptz, d.approved_at),
    approval_reauth_at           = coalesce((p_patch->>'approval_reauth_at')::timestamptz, d.approval_reauth_at),
    approval_confirmation_sha256 = coalesce(p_patch->>'approval_confirmation_sha256', d.approval_confirmation_sha256),
    approval_request_id          = coalesce(p_patch->>'approval_request_id', d.approval_request_id),
    approval_valid_until         = coalesce((p_patch->>'approval_valid_until')::timestamptz, d.approval_valid_until),
    executed_at                  = coalesce((p_patch->>'executed_at')::timestamptz, d.executed_at),
    executed_by                  = coalesce((p_patch->>'executed_by')::uuid, d.executed_by)
  where d.id = p_id;
  if not found then
    raise exception 'deletion approval not found' using errcode = 'P0002';
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- What the frozen year contains. Counts only: every public table carrying academic_year_id (except the audit trail and the
-- archive's own bookkeeping, which keep growing), plus the year's child tables that have no year column of their own.
create or replace function ops.archive_live_row_counts(p_year uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_n   bigint;
  t     text;
begin
  for t in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'academic_year_id' and not a.attisdropped
     where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('audit_events', 'archive_runs')
     order by c.relname
  loop
    execute pg_catalog.format('select count(*) from public.%I where academic_year_id = $1', t) into v_n using p_year;
    v_out := v_out || pg_catalog.jsonb_build_object(t, v_n);
  end loop;
  select count(*) into v_n from public.file_versions v join public.files f on f.id = v.file_id where f.academic_year_id = p_year;
  v_out := v_out || pg_catalog.jsonb_build_object('file_versions', v_n);
  select count(*) into v_n from public.message_attachments x join public.messages m on m.id = x.message_id where m.academic_year_id = p_year;
  v_out := v_out || pg_catalog.jsonb_build_object('message_attachments', v_n);
  select count(*) into v_n from public.message_revisions x join public.messages m on m.id = x.message_id where m.academic_year_id = p_year;
  v_out := v_out || pg_catalog.jsonb_build_object('message_revisions', v_n);
  return v_out;
end
$$;

-- Server-only inventory of the year's stored file versions (Drive ids never leave the server).
create or replace function ops.archive_list_drive_files(p_year uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'file_version_id', v.id, 'drive_file_id', o.drive_file_id, 'size_bytes', o.drive_size_bytes, 'md5', o.drive_md5)
           order by v.id), '[]'::jsonb)
    from public.files f
    join public.file_versions v on v.file_id = f.id and v.upload_state = 'complete'
    join public.drive_objects o on o.file_version_id = v.id
   where f.academic_year_id = p_year
$$;

revoke all on function ops.archive_year(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.archive_year(uuid, uuid, text) to service_role;
revoke all on function ops.archive_list_runs(integer, timestamptz, uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.archive_list_runs(integer, timestamptz, uuid, text) to service_role;
revoke all on function ops.archive_get_run(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_get_run(uuid) to service_role;
revoke all on function ops.archive_transition_run(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function ops.archive_transition_run(uuid, text, text, text) to service_role;
revoke all on function ops.archive_latest_attempt(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_latest_attempt(uuid) to service_role;
revoke all on function ops.archive_insert_backup_run(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_insert_backup_run(jsonb) to service_role;
revoke all on function ops.archive_update_backup_run(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_update_backup_run(uuid, jsonb) to service_role;
revoke all on function ops.archive_list_backup_runs(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function ops.archive_list_backup_runs(uuid, integer) to service_role;
revoke all on function ops.archive_save_manifest(uuid, integer, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_save_manifest(uuid, integer, jsonb) to service_role;
revoke all on function ops.archive_get_manifest(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function ops.archive_get_manifest(uuid, integer) to service_role;
revoke all on function ops.archive_insert_verification(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_insert_verification(jsonb) to service_role;
revoke all on function ops.archive_latest_verification(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_latest_verification(uuid) to service_role;
revoke all on function ops.archive_insert_restore_test(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_insert_restore_test(jsonb) to service_role;
revoke all on function ops.archive_latest_restore_test(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_latest_restore_test(uuid) to service_role;
revoke all on function ops.archive_get_retention(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_get_retention(uuid) to service_role;
revoke all on function ops.archive_insert_retention(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_insert_retention(jsonb) to service_role;
revoke all on function ops.archive_set_retention_state(uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.archive_set_retention_state(uuid, text) to service_role;
revoke all on function ops.archive_insert_deletion(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_insert_deletion(jsonb) to service_role;
revoke all on function ops.archive_get_deletion(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_get_deletion(uuid) to service_role;
revoke all on function ops.archive_find_open_deletion(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_find_open_deletion(uuid) to service_role;
revoke all on function ops.archive_update_deletion(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.archive_update_deletion(uuid, jsonb) to service_role;
revoke all on function ops.archive_live_row_counts(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_live_row_counts(uuid) to service_role;
revoke all on function ops.archive_list_drive_files(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.archive_list_drive_files(uuid) to service_role;
