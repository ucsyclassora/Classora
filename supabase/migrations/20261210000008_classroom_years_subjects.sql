-- 0008 — classroom singleton, academic years, memberships, snapshots, subjects, enrollments,
--        archived-year freeze, membership/year ops, and the FK from audit_events to academic_years.
-- Preconditions: 0007. Row-count impact: 1 singleton row (classroom). Verification: tests 009/010.
-- NOT in this migration (planned): ops.archive_year (creates snapshots + archive_runs; needs 0013).
-- A year can therefore not yet be archived through the application; the status trigger below also
-- forbids doing it by hand outside ops.

create table public.classroom (
  id               smallint primary key default 1 check (id = 1),
  name             text not null check (char_length(name) between 1 and 120),
  description      text null check (description is null or char_length(description) <= 2000),
  default_timezone text not null default 'Asia/Yangon' check (char_length(default_timezone) between 1 and 64),
  default_locale   text not null default 'en' check (default_locale in ('en', 'my')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
select private.harden_table('public.classroom');
insert into public.classroom (id, name, default_timezone, default_locale)
values (1, 'Classora Classroom', 'Asia/Yangon', 'en');
create trigger classroom_touch before update on public.classroom
  for each row execute function private.touch_updated_at();

create table public.academic_years (
  id           uuid primary key default gen_random_uuid(),
  label        text not null check (char_length(label) between 1 and 60),
  starts_on    date not null,
  ends_on      date not null,
  status       text not null default 'planned' check (status in ('planned', 'active', 'archived')),
  activated_at timestamptz null,
  archived_at  timestamptz null,
  archived_by  uuid null references public.profiles (id) on delete restrict,
  created_by   uuid not null references public.profiles (id) on delete restrict,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint academic_years_label_unique unique (label),
  constraint academic_years_dates check (ends_on > starts_on),
  constraint academic_years_archived_pair check ((status = 'archived') = (archived_at is not null)),
  -- No overlapping years.
  constraint academic_years_no_overlap exclude using gist (daterange(starts_on, ends_on, '[]') with &&)
);
-- Exactly one active year (REQ-040).
create unique index academic_years_one_active_idx on public.academic_years ((true)) where status = 'active';
select private.harden_table('public.academic_years');
grant select on public.academic_years to authenticated;
create trigger academic_years_touch before update on public.academic_years
  for each row execute function private.touch_updated_at();

-- audit_events.academic_year_id FK (deferred from 0004).
alter table public.audit_events
  add constraint audit_events_academic_year_fk
  foreign key (academic_year_id) references public.academic_years (id) on delete restrict;

-- planned -> active, active -> archived only; archived is terminal (frozen); privileged changes only in ops.
create or replace function private.academic_years_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_ops_context() then
      raise exception 'academic years are created through ops.create_year' using errcode = '42501';
    end if;
    if new.status <> 'planned' then
      raise exception 'new academic years start as planned' using errcode = '23514';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'academic years are never deleted' using errcode = '55000';
  end if;
  if old.status = 'archived' then
    raise exception 'ARCHIVE_READ_ONLY: archived academic years are frozen' using errcode = '55000';
  end if;
  if not private.is_ops_context() then
    raise exception 'academic years change only through ops functions' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not ((old.status = 'planned' and new.status = 'active')
              or (old.status = 'active' and new.status = 'archived')) then
    raise exception 'illegal academic year transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  if old.status <> 'planned'
     and (new.label is distinct from old.label or new.starts_on is distinct from old.starts_on
          or new.ends_on is distinct from old.ends_on) then
    raise exception 'label and dates are frozen once a year is active' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.academic_years_guard() from public, anon, authenticated, service_role;
create trigger academic_years_a_guard before insert or update or delete on public.academic_years
  for each row execute function private.academic_years_guard();

-- ---------------------------------------------------------------------------------------------
create table public.academic_year_memberships (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  user_id          uuid not null references public.profiles (id) on delete restrict,
  joined_at        timestamptz not null default now(),
  ended_at         timestamptz null,
  ended_reason     text null check (ended_reason is null or char_length(ended_reason) <= 500),
  added_by         uuid not null references public.profiles (id) on delete restrict,
  ended_by         uuid null references public.profiles (id) on delete restrict,
  constraint memberships_ended_after_joined check (ended_at is null or ended_at > joined_at),
  constraint memberships_ended_pair check ((ended_at is null) = (ended_by is null)),
  constraint memberships_composite_key unique (id, academic_year_id, user_id),
  -- Leave and rejoin allowed; two overlapping intervals for the same user+year are impossible.
  constraint memberships_no_overlap exclude using gist (
    academic_year_id with =,
    user_id with =,
    tstzrange(joined_at, coalesce(ended_at, 'infinity'::timestamptz)) with &&
  )
);
create index memberships_user_year_idx on public.academic_year_memberships (user_id, academic_year_id);
create index memberships_active_idx on public.academic_year_memberships (academic_year_id) where ended_at is null;
select private.harden_table('public.academic_year_memberships');
grant select on public.academic_year_memberships to authenticated;

create table public.academic_year_member_snapshots (
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  user_id          uuid not null references public.profiles (id) on delete restrict,
  role             public.app_role not null,
  account_status   public.account_status not null,
  was_member       boolean not null,
  permissions      text[] not null default '{}',
  captured_at      timestamptz not null default now(),
  primary key (academic_year_id, user_id)
);
select private.harden_table('public.academic_year_member_snapshots');
grant select on public.academic_year_member_snapshots to authenticated;
create trigger snapshots_immutable_rows before update or delete on public.academic_year_member_snapshots
  for each row execute function private.immutable_row();
create trigger snapshots_immutable_truncate before truncate on public.academic_year_member_snapshots
  for each statement execute function private.immutable_row();

create table public.subjects (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  name             text not null check (char_length(name) between 1 and 120),
  code             text null check (code is null or char_length(code) <= 30),
  description      text null check (description is null or char_length(description) <= 2000),
  is_active        boolean not null default true,
  created_by       uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint subjects_year_key unique (id, academic_year_id)
);
create unique index subjects_year_name_idx on public.subjects (academic_year_id, lower(name));
create index subjects_year_idx on public.subjects (academic_year_id);
select private.harden_table('public.subjects');
grant select on public.subjects to authenticated;
grant insert (academic_year_id, name, code, description, is_active, created_by) on public.subjects to authenticated;
grant update (name, code, description, is_active) on public.subjects to authenticated;
create trigger subjects_touch before update on public.subjects
  for each row execute function private.touch_updated_at();

create table public.subject_enrollments (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null,
  subject_id       uuid not null,
  membership_id    uuid not null,
  user_id          uuid not null,
  created_at       timestamptz not null default now(),
  created_by       uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  ended_at         timestamptz null,
  -- The database guarantees user, year, membership and subject are mutually consistent.
  constraint enrollments_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint enrollments_membership_fk foreign key (membership_id, academic_year_id, user_id)
    references public.academic_year_memberships (id, academic_year_id, user_id) on delete restrict
);
create unique index enrollments_one_active_idx on public.subject_enrollments (subject_id, user_id) where ended_at is null;
create index enrollments_user_idx on public.subject_enrollments (user_id, academic_year_id);
select private.harden_table('public.subject_enrollments');
grant select on public.subject_enrollments to authenticated;
grant insert (academic_year_id, subject_id, membership_id, user_id, created_by) on public.subject_enrollments to authenticated;
grant update (ended_at) on public.subject_enrollments to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Year/membership helper functions (also the database side of ClassroomPort).
create or replace function private.year_status(p_year uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select y.status from public.academic_years y where y.id = p_year $$;

create or replace function private.year_is_active(p_year uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select y.status = 'active' from public.academic_years y where y.id = p_year), false) $$;

create or replace function private.is_year_member(p_user uuid, p_year uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.academic_year_memberships m
    where m.user_id = p_user and m.academic_year_id = p_year and m.ended_at is null
  )
$$;

create or replace function private.was_year_member(p_user uuid, p_year uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.academic_year_memberships m
    where m.user_id = p_user and m.academic_year_id = p_year
  )
$$;

create or replace function private.is_enrolled(p_user uuid, p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.subject_enrollments e
    where e.user_id = p_user and e.subject_id = p_subject and e.ended_at is null
  )
$$;

-- Archive-aware visibility (RLS doc §4): active/planned year => CURRENT member; archived => historical member.
create or replace function private.can_view_year_content(p_user uuid, p_year uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case private.year_status(p_year)
    when 'archived' then private.was_year_member(p_user, p_year)
    else private.is_year_member(p_user, p_year)
  end
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.year_status(uuid)', 'private.year_is_active(uuid)', 'private.is_year_member(uuid, uuid)',
    'private.was_year_member(uuid, uuid)', 'private.is_enrolled(uuid, uuid)',
    'private.can_view_year_content(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- Read-only archive for EVERY caller, including service_role and ops functions (ADR-016).
-- Attach to every year-scoped table (later migrations add it to theirs).
create or replace function private.block_if_year_archived()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old uuid;
  v_new uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := old.academic_year_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := new.academic_year_id;
  end if;
  if (v_old is not null and private.year_status(v_old) = 'archived')
     or (v_new is not null and private.year_status(v_new) = 'archived') then
    raise exception 'ARCHIVE_READ_ONLY: academic year is archived' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;
revoke all on function private.block_if_year_archived() from public, anon, authenticated, service_role;

create trigger memberships_year_freeze before insert or update or delete on public.academic_year_memberships
  for each row execute function private.block_if_year_archived();
create trigger subjects_year_freeze before insert or update or delete on public.subjects
  for each row execute function private.block_if_year_archived();
create trigger enrollments_year_freeze before insert or update or delete on public.subject_enrollments
  for each row execute function private.block_if_year_archived();

-- Approval != membership, but membership needs an approved account.
create or replace function private.membership_requires_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_approved(new.user_id) then
    raise exception 'only approved accounts can become year members' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.membership_requires_approved() from public, anon, authenticated, service_role;
create trigger memberships_requires_approved before insert on public.academic_year_memberships
  for each row execute function private.membership_requires_approved();

-- ---------------------------------------------------------------------------------------------
-- Policies.
-- classroom: approved users read the table; every authenticated user (incl. pending) reads minimal info via a function.
create policy b_approved on public.classroom as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy classroom_select on public.classroom for select to authenticated using (true);
create policy classroom_update on public.classroom for update to authenticated
  using (private.has_permission((select auth.uid()), 'classroom.manage'))
  with check (private.has_permission((select auth.uid()), 'classroom.manage'));
grant select on public.classroom to authenticated;
grant update (name, description, default_timezone, default_locale) on public.classroom to authenticated;

create or replace function public.get_classroom_public()
returns table (name text, default_locale text)
language sql
stable
security definer
set search_path = ''
as $$ select c.name, c.default_locale from public.classroom c where c.id = 1 $$;
revoke all on function public.get_classroom_public() from public, anon, authenticated, service_role;
grant execute on function public.get_classroom_public() to authenticated;

create policy b_approved on public.academic_years as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy academic_years_select on public.academic_years for select to authenticated using (true);

create policy b_approved on public.academic_year_memberships as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy memberships_select on public.academic_year_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.has_permission((select auth.uid()), 'memberships.manage'));

create policy b_approved on public.academic_year_member_snapshots as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy snapshots_select on public.academic_year_member_snapshots for select to authenticated
  using (user_id = (select auth.uid()) or private.has_permission((select auth.uid()), 'archive.view'));

create policy b_approved on public.subjects as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy b_writable_year_ins on public.subjects as restrictive for insert to authenticated
  with check (private.year_is_active(academic_year_id));
create policy b_writable_year_upd on public.subjects as restrictive for update to authenticated
  using (private.year_is_active(academic_year_id)) with check (private.year_is_active(academic_year_id));
create policy subjects_select on public.subjects for select to authenticated
  using (private.can_view_year_content((select auth.uid()), academic_year_id)
         or private.has_permission((select auth.uid()), 'subjects.manage'));
create policy subjects_insert on public.subjects for insert to authenticated
  with check (private.has_permission((select auth.uid()), 'subjects.manage') and created_by = (select auth.uid()));
create policy subjects_update on public.subjects for update to authenticated
  using (private.has_permission((select auth.uid()), 'subjects.manage'))
  with check (private.has_permission((select auth.uid()), 'subjects.manage'));

create policy b_approved on public.subject_enrollments as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy b_writable_year_ins on public.subject_enrollments as restrictive for insert to authenticated
  with check (private.year_is_active(academic_year_id));
create policy b_writable_year_upd on public.subject_enrollments as restrictive for update to authenticated
  using (private.year_is_active(academic_year_id)) with check (private.year_is_active(academic_year_id));
create policy enrollments_select on public.subject_enrollments for select to authenticated
  using (user_id = (select auth.uid()) or private.has_permission((select auth.uid()), 'enrollments.manage'));
create policy enrollments_insert on public.subject_enrollments for insert to authenticated
  with check (private.has_permission((select auth.uid()), 'enrollments.manage') and created_by = (select auth.uid()));
create policy enrollments_update on public.subject_enrollments for update to authenticated
  using (private.has_permission((select auth.uid()), 'enrollments.manage'))
  with check (private.has_permission((select auth.uid()), 'enrollments.manage'));

-- ---------------------------------------------------------------------------------------------
-- ops: year and membership operations (writes to these tables are server-side only).
create or replace function private.ops_actor_check(p_actor uuid, p_permission text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_approved(p_actor) then
    return private.ops_fail('FORBIDDEN', 'Actor is not an approved account');
  end if;
  if not private.has_permission(p_actor, p_permission) then
    return private.ops_fail('FORBIDDEN', 'You are not allowed to perform this action');
  end if;
  return null;
end
$$;
revoke all on function private.ops_actor_check(uuid, text) from public, anon, authenticated, service_role;

create or replace function ops.create_year(
  p_actor uuid, p_label text, p_starts_on date, p_ends_on date, p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny jsonb;
  v_id   uuid;
begin
  v_deny := private.ops_actor_check(p_actor, 'years.manage');
  if v_deny is not null then return v_deny; end if;
  begin
    insert into public.academic_years (label, starts_on, ends_on, created_by)
    values (btrim(p_label), p_starts_on, p_ends_on, p_actor)
    returning id into v_id;
  exception
    when unique_violation or exclusion_violation then
      return private.ops_fail('CONFLICT', 'An academic year with this label or overlapping dates already exists');
    when check_violation or not_null_violation then
      return private.ops_fail('VALIDATION_FAILED', 'Invalid academic year values');
  end;
  perform private.record_audit(p_actor, 'year.created', 'academic_year', v_id::text, v_id, 'success', null,
                               jsonb_build_object('label', btrim(p_label)), p_request_id);
  return private.ops_ok(jsonb_build_object('academicYearId', v_id));
end
$$;

create or replace function ops.update_year(
  p_actor uuid, p_year uuid, p_label text default null, p_starts_on date default null,
  p_ends_on date default null, p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny   jsonb;
  v_status text;
begin
  v_deny := private.ops_actor_check(p_actor, 'years.manage');
  if v_deny is not null then return v_deny; end if;
  select y.status into v_status from public.academic_years y where y.id = p_year for update;
  if v_status is null then return private.ops_fail('NOT_FOUND', 'Academic year not found'); end if;
  if v_status = 'archived' then return private.ops_fail('ARCHIVE_READ_ONLY', 'Archived years are read-only'); end if;
  if v_status <> 'planned' then return private.ops_fail('CONFLICT', 'Only planned years can be edited'); end if;
  begin
    update public.academic_years
       set label = coalesce(btrim(p_label), label),
           starts_on = coalesce(p_starts_on, starts_on),
           ends_on = coalesce(p_ends_on, ends_on)
     where id = p_year;
  exception
    when unique_violation or exclusion_violation then
      return private.ops_fail('CONFLICT', 'An academic year with this label or overlapping dates already exists');
    when check_violation then
      return private.ops_fail('VALIDATION_FAILED', 'Invalid academic year values');
  end;
  perform private.record_audit(p_actor, 'year.updated', 'academic_year', p_year::text, p_year, 'success', null,
                               '{}'::jsonb, p_request_id);
  return private.ops_ok(jsonb_build_object('academicYearId', p_year));
end
$$;

create or replace function ops.activate_year(p_actor uuid, p_year uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny   jsonb;
  v_status text;
begin
  v_deny := private.ops_actor_check(p_actor, 'years.manage');
  if v_deny is not null then return v_deny; end if;
  select y.status into v_status from public.academic_years y where y.id = p_year for update;
  if v_status is null then return private.ops_fail('NOT_FOUND', 'Academic year not found'); end if;
  if v_status = 'archived' then return private.ops_fail('ARCHIVE_READ_ONLY', 'Archived years are read-only'); end if;
  if v_status <> 'planned' then return private.ops_fail('CONFLICT', 'Only a planned year can be activated'); end if;
  begin
    update public.academic_years set status = 'active', activated_at = now() where id = p_year;
  exception when unique_violation then
    return private.ops_fail('CONFLICT', 'Another academic year is already active');
  end;
  perform private.record_audit(p_actor, 'year.activated', 'academic_year', p_year::text, p_year, 'success', null,
                               '{}'::jsonb, p_request_id);
  return private.ops_ok(jsonb_build_object('academicYearId', p_year));
end
$$;

create or replace function ops.add_membership(p_actor uuid, p_year uuid, p_user uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny   jsonb;
  v_status text;
  v_id     uuid;
begin
  v_deny := private.ops_actor_check(p_actor, 'memberships.manage');
  if v_deny is not null then return v_deny; end if;
  v_status := private.year_status(p_year);
  if v_status is null then return private.ops_fail('NOT_FOUND', 'Academic year not found'); end if;
  if v_status = 'archived' then return private.ops_fail('ARCHIVE_READ_ONLY', 'Archived years are read-only'); end if;
  if not private.is_approved(p_user) then
    return private.ops_fail('PRECONDITION_FAILED', 'Only approved accounts can become members');
  end if;
  begin
    insert into public.academic_year_memberships (academic_year_id, user_id, added_by)
    values (p_year, p_user, p_actor)
    returning id into v_id;
  exception when exclusion_violation then
    return private.ops_fail('CONFLICT', 'The user is already a member of this year');
  end;
  perform private.record_audit(p_actor, 'membership.added', 'membership', v_id::text, p_year, 'success', null,
                               jsonb_build_object('user_id', p_user), p_request_id);
  return private.ops_ok(jsonb_build_object('membershipId', v_id));
end
$$;

-- Ending a membership also ends the user's active subject enrollments for that membership (same transaction).
create or replace function ops.end_membership(
  p_actor uuid, p_membership uuid, p_reason text default null, p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny jsonb;
  v_m    public.academic_year_memberships;
  v_ended integer;
begin
  v_deny := private.ops_actor_check(p_actor, 'memberships.manage');
  if v_deny is not null then return v_deny; end if;
  select * into v_m from public.academic_year_memberships m where m.id = p_membership for update;
  if v_m.id is null then return private.ops_fail('NOT_FOUND', 'Membership not found'); end if;
  if private.year_status(v_m.academic_year_id) = 'archived' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'Archived years are read-only');
  end if;
  if v_m.ended_at is not null then return private.ops_fail('CONFLICT', 'Membership already ended'); end if;
  if p_reason is not null and char_length(p_reason) > 500 then
    return private.ops_fail('VALIDATION_FAILED', 'Reason is too long');
  end if;
  update public.subject_enrollments set ended_at = now()
   where membership_id = p_membership and ended_at is null;
  get diagnostics v_ended = row_count;
  update public.academic_year_memberships
     set ended_at = clock_timestamp(), ended_by = p_actor, ended_reason = p_reason
   where id = p_membership;
  perform private.record_audit(p_actor, 'membership.ended', 'membership', p_membership::text, v_m.academic_year_id,
                               'success', p_reason, jsonb_build_object('user_id', v_m.user_id, 'enrollments_ended', v_ended),
                               p_request_id);
  return private.ops_ok(jsonb_build_object('membershipId', p_membership, 'enrollmentsEnded', v_ended));
end
$$;

-- D-021 bulk action: enroll every current, approved member of the subject's year who is not yet enrolled.
create or replace function ops.enroll_all_members(p_actor uuid, p_subject uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deny  jsonb;
  v_s     public.subjects;
  v_count integer;
begin
  v_deny := private.ops_actor_check(p_actor, 'enrollments.manage');
  if v_deny is not null then return v_deny; end if;
  select * into v_s from public.subjects s where s.id = p_subject;
  if v_s.id is null then return private.ops_fail('NOT_FOUND', 'Subject not found'); end if;
  if private.year_status(v_s.academic_year_id) <> 'active' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'Enrollments can only change in the active year');
  end if;
  insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
  select m.academic_year_id, v_s.id, m.id, m.user_id, p_actor
    from public.academic_year_memberships m
   where m.academic_year_id = v_s.academic_year_id
     and m.ended_at is null
     and private.is_approved(m.user_id)
     and not exists (select 1 from public.subject_enrollments e
                      where e.subject_id = v_s.id and e.user_id = m.user_id and e.ended_at is null);
  get diagnostics v_count = row_count;
  perform private.record_audit(p_actor, 'enrollment.changed', 'subject', p_subject::text, v_s.academic_year_id,
                               'success', null, jsonb_build_object('mode', 'bulk', 'enrolled_count', v_count), p_request_id);
  return private.ops_ok(jsonb_build_object('subjectId', p_subject, 'enrolled', v_count));
end
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'ops.create_year(uuid, text, date, date, text)',
    'ops.update_year(uuid, uuid, text, date, date, text)',
    'ops.activate_year(uuid, uuid, text)',
    'ops.add_membership(uuid, uuid, uuid, text)',
    'ops.end_membership(uuid, uuid, text, text)',
    'ops.enroll_all_members(uuid, uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
