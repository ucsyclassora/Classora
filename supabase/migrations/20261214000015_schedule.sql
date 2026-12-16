-- 0015 — Schedule (calendar): events, event_participants (invitations + RSVP), reminders.
-- Preconditions: 0006 (private.is_approved / has_permission, `events.manage`), 0007 (ops.enqueue_job), 0008 (years, memberships,
-- subjects, enrollments, block_if_year_archived).
-- Row-count impact: none (new empty tables). Verification: supabase/tests/database/013_schedule.sql.
-- Writes are server-side only: every mutation goes through an ops.* function (service role). Clients can only READ what
-- private.can_see_event allows (mirrors src/modules/schedule/visibility.ts, D-028 windows). No role bypass: an admin who is not on
-- the list of an invited event cannot see it.
-- Cross-module references (reminders.assignment_id) are plain uuid columns: the FK to the learning tables is added by the
-- final merge migration (20261214000021_cross_module_fks.sql).
-- Reminders are NOT frozen with the year: `year.archived` must still be able to cancel them (compare-and-set to 'cancelled').
-- Forward-recovery: additive only; to change a rule add a new migration, never edit this one.

create table public.events (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  subject_id       uuid null,
  title            text not null check (char_length(title) between 1 and 200),
  description      text null check (description is null or char_length(description) <= 5000),
  -- All-day events run from classroom-local midnight to the NEXT midnight (end exclusive); the service validates that.
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  all_day          boolean not null default false,
  visibility       text not null default 'class' check (visibility in ('class', 'subject', 'invited')),
  cancelled_at     timestamptz null,
  created_by       uuid not null references public.profiles (id) on delete restrict,
  created_at       timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  updated_at       timestamptz not null default now(),
  constraint events_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint events_id_year_key unique (id, academic_year_id),
  constraint events_subject_visibility check (visibility <> 'subject' or subject_id is not null),
  constraint events_time_order check ((all_day and ends_at > starts_at) or (not all_day and ends_at >= starts_at))
);
create index events_year_time_idx on public.events (academic_year_id, starts_at, ends_at);
create index events_subject_idx on public.events (subject_id) where subject_id is not null;
select private.harden_table('public.events');
create trigger events_touch before update on public.events
  for each row execute function private.touch_updated_at();
create trigger events_year_freeze before insert or update or delete on public.events
  for each row execute function private.block_if_year_archived();

-- One row per (event, user): an invitation (visibility = invited) and/or an RSVP. academic_year_id is denormalised so the
-- generic year-freeze trigger applies; the composite FK keeps it equal to the event's year.
create table public.event_participants (
  event_id         uuid not null,
  user_id          uuid not null references public.profiles (id) on delete restrict,
  academic_year_id uuid not null,
  rsvp             text null check (rsvp is null or rsvp in ('yes', 'no', 'maybe')),
  added_by         uuid not null references public.profiles (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (event_id, user_id),
  constraint event_participants_event_fk foreign key (event_id, academic_year_id)
    references public.events (id, academic_year_id) on delete restrict
);
create index event_participants_user_idx on public.event_participants (user_id);
select private.harden_table('public.event_participants');
create trigger event_participants_touch before update on public.event_participants
  for each row execute function private.touch_updated_at();
create trigger event_participants_year_freeze before insert or update or delete on public.event_participants
  for each row execute function private.block_if_year_archived();

create table public.reminders (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete restrict,
  event_id      uuid null references public.events (id) on delete restrict,
  assignment_id uuid null,
  remind_at     timestamptz not null,
  state         text not null default 'scheduled' check (state in ('scheduled', 'sent', 'cancelled')),
  dedupe_key    text not null check (char_length(dedupe_key) between 1 and 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint reminders_user_dedupe_key unique (user_id, dedupe_key),
  constraint reminders_one_target check ((event_id is null) <> (assignment_id is null))
);
create index reminders_user_idx on public.reminders (user_id, remind_at);
create index reminders_event_idx on public.reminders (event_id) where event_id is not null;
select private.harden_table('public.reminders');
create trigger reminders_touch before update on public.reminders
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- The single read rule (mirrors canSeeEvent). planned year => nobody; active => current members; archived => historical
-- members, limited to events created within their (enrolment) window.
create or replace function private.can_see_event(p_user uuid, p_event uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e        public.events%rowtype;
  v_status text;
  v_has    boolean;
  v_open   boolean;
  v_end    timestamptz;
  v_cut    timestamptz;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return false;
  end if;
  v_status := private.year_status(e.academic_year_id);
  if v_status is null or v_status = 'planned' then
    return false;
  end if;

  if v_status = 'active' then
    if not private.is_year_member(p_user, e.academic_year_id) then
      return false;
    end if;
  else
    select count(*) > 0, coalesce(bool_or(m.ended_at is null), false), max(m.ended_at)
      into v_has, v_open, v_end
      from public.academic_year_memberships m
     where m.user_id = p_user and m.academic_year_id = e.academic_year_id;
    if not v_has then
      return false;
    end if;
    v_cut := case when v_open then null else v_end end;
    if v_cut is not null and e.created_at > v_cut then
      return false;
    end if;
  end if;

  if e.visibility = 'class' then
    return true;
  end if;
  if e.visibility = 'invited' then
    return exists (select 1 from public.event_participants p where p.event_id = e.id and p.user_id = p_user);
  end if;
  if e.subject_id is null then
    return false;
  end if;
  if v_status = 'active' then
    return private.is_enrolled(p_user, e.subject_id);
  end if;
  select count(*) > 0, coalesce(bool_or(x.ended_at is null), false), max(x.ended_at)
    into v_has, v_open, v_end
    from public.subject_enrollments x
   where x.user_id = p_user and x.subject_id = e.subject_id;
  if not v_has then
    return false;
  end if;
  v_cut := case when v_open then null else v_end end;
  return v_cut is null or e.created_at <= v_cut;
end
$$;
revoke all on function private.can_see_event(uuid, uuid) from public, anon;
grant execute on function private.can_see_event(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- RLS: restrictive approved gate + read-only visibility. No client write privilege exists.
create policy b_approved on public.events as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy events_select on public.events for select to authenticated
  using (private.can_see_event((select auth.uid()), id));
grant select on public.events to authenticated;

create policy b_approved on public.event_participants as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
-- A member sees their own invitation / RSVP; an event manager also sees the list of an event they can see themselves.
create policy event_participants_select on public.event_participants for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      private.has_permission((select auth.uid()), 'events.manage')
      and private.can_see_event((select auth.uid()), event_id)
    )
  );
grant select (event_id, user_id, rsvp, added_by, created_at) on public.event_participants to authenticated;

create policy b_approved on public.reminders as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy reminders_select on public.reminders for select to authenticated
  using (user_id = (select auth.uid()));
-- dedupe_key is internal.
grant select (id, user_id, event_id, assignment_id, remind_at, state, created_at) on public.reminders to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row -> jsonb helpers (server side only).
create or replace function private.event_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'academic_year_id', e.academic_year_id, 'subject_id', e.subject_id, 'title', e.title,
    'description', e.description, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day,
    'visibility', e.visibility, 'cancelled_at', e.cancelled_at, 'created_by', e.created_by, 'created_at', e.created_at
  ) from public.events e where e.id = p_id
$$;
revoke all on function private.event_json(uuid) from public, anon, authenticated, service_role;

create or replace function private.reminder_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'user_id', r.user_id, 'event_id', r.event_id, 'assignment_id', r.assignment_id,
    'remind_at', r.remind_at, 'state', r.state, 'dedupe_key', r.dedupe_key, 'created_at', r.created_at
  ) from public.reminders r where r.id = p_id
$$;
revoke all on function private.reminder_json(uuid) from public, anon, authenticated, service_role;

create or replace function private.year_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', y.id, 'label', y.label, 'starts_on', y.starts_on, 'ends_on', y.ends_on, 'status', y.status, 'archived_at', y.archived_at
  ) from public.academic_years y where y.id = p_id
$$;
revoke all on function private.year_json(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- ops: reads that must work for users other than the caller (audience, reminder delivery) and for jobs.
create or replace function ops.schedule_get_event(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.event_json(p_id) $$;

create or replace function ops.schedule_list_events(p_year uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.event_json(e.id) order by e.starts_at, e.id), '[]'::jsonb)
    from public.events e
   where e.academic_year_id = p_year
     and e.starts_at < p_to
     and (e.ends_at > p_from or e.starts_at >= p_from)
$$;

create or replace function ops.schedule_list_participants(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'event_id', p.event_id, 'user_id', p.user_id, 'rsvp', p.rsvp, 'added_by', p.added_by
  ) order by p.created_at, p.user_id), '[]'::jsonb)
    from public.event_participants p where p.event_id = p_event
$$;

create or replace function ops.schedule_get_reminder(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.reminder_json(p_id) $$;

create or replace function ops.schedule_list_reminders_for_user(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.reminder_json(r.id) order by r.remind_at, r.id), '[]'::jsonb)
    from public.reminders r where r.user_id = p_user
$$;

create or replace function ops.schedule_list_reminders_for_event(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.reminder_json(r.id) order by r.remind_at, r.id), '[]'::jsonb)
    from public.reminders r where r.event_id = p_event
$$;

-- Classroom facts about ONE user (any user): the schedule directory and the privileged ClassroomPort are built on this.
create or replace function ops.schedule_facts(p_user uuid, p_year uuid, p_subject uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_has  boolean;
  v_open boolean;
  v_end  timestamptz;
  v_join timestamptz;
  v_mw   jsonb := null;
  v_ew   jsonb := null;
begin
  if p_year is not null then
    select count(*) > 0, coalesce(bool_or(m.ended_at is null), false), max(m.ended_at), min(m.joined_at)
      into v_has, v_open, v_end, v_join
      from public.academic_year_memberships m
     where m.user_id = p_user and m.academic_year_id = p_year;
    if v_has then
      v_mw := jsonb_build_object('joinedAt', v_join, 'endedAt', case when v_open then null else v_end end);
    end if;
  end if;
  if p_subject is not null then
    select count(*) > 0, coalesce(bool_or(x.ended_at is null), false), max(x.ended_at), min(x.created_at)
      into v_has, v_open, v_end, v_join
      from public.subject_enrollments x
     where x.user_id = p_user and x.subject_id = p_subject;
    if v_has then
      v_ew := jsonb_build_object('joinedAt', v_join, 'endedAt', case when v_open then null else v_end end);
    end if;
  end if;
  return jsonb_build_object(
    'approved', private.is_approved(p_user),
    'currentMember', coalesce(p_year is not null and private.is_year_member(p_user, p_year), false),
    'wasMember', coalesce(p_year is not null and private.was_year_member(p_user, p_year), false),
    'enrolled', coalesce(p_subject is not null and private.is_enrolled(p_user, p_subject), false),
    'membershipWindow', v_mw,
    'enrollmentWindow', v_ew
  );
end
$$;

create or replace function ops.schedule_get_year(p_year uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.year_json(p_year) $$;

create or replace function ops.schedule_active_year()
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.year_json((select y.id from public.academic_years y where y.status = 'active' limit 1)) $$;

create or replace function ops.schedule_get_subject(p_subject uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'academic_year_id', s.academic_year_id, 'name', s.name, 'code', s.code, 'is_active', s.is_active)
    from public.subjects s where s.id = p_subject
$$;

-- Approved CURRENT members of the year / of the subject (enrolled), in a stable order.
create or replace function ops.schedule_year_member_ids(p_year uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(m.user_id order by m.user_id), '[]'::jsonb)
    from public.academic_year_memberships m
   where m.academic_year_id = p_year and m.ended_at is null and private.is_approved(m.user_id)
$$;

create or replace function ops.schedule_subject_member_ids(p_subject uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.user_id order by x.user_id), '[]'::jsonb)
    from public.subject_enrollments x
   where x.subject_id = p_subject and x.ended_at is null and private.is_approved(x.user_id)
$$;

-- ---------------------------------------------------------------------------------------------
-- ops: writes. Each one re-checks the actor (approved + `events.manage`) and relies on the year-freeze triggers.
create or replace function ops.schedule_insert_event(
  p_actor uuid, p_id uuid, p_year uuid, p_subject uuid, p_title text, p_description text,
  p_starts timestamptz, p_ends timestamptz, p_all_day boolean, p_visibility text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_approved(p_actor) or not private.has_permission(p_actor, 'events.manage') then
    raise exception 'FORBIDDEN: events.manage required' using errcode = '42501';
  end if;
  if not private.year_is_active(p_year) then
    raise exception 'ARCHIVE_READ_ONLY: academic year is not active' using errcode = '55000';
  end if;
  insert into public.events (id, academic_year_id, subject_id, title, description, starts_at, ends_at, all_day, visibility, created_by)
  values (p_id, p_year, p_subject, p_title, p_description, p_starts, p_ends, p_all_day, p_visibility, p_actor);
  return private.event_json(p_id);
end
$$;

-- The service layer authorises (events.manage, invited-event visibility, writable year) before it calls this; the port gives the
-- adapter no actor, so only the year-freeze trigger and the column check constraints guard it here.
create or replace function ops.schedule_update_event(
  p_id uuid, p_subject uuid, p_title text, p_description text,
  p_starts timestamptz, p_ends timestamptz, p_all_day boolean, p_visibility text, p_cancelled_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events
     set subject_id = p_subject, title = p_title, description = p_description, starts_at = p_starts, ends_at = p_ends,
         all_day = p_all_day, visibility = p_visibility, cancelled_at = coalesce(cancelled_at, p_cancelled_at)
   where id = p_id;
  if not found then
    raise exception 'NOT_FOUND: event' using errcode = 'P0002';
  end if;
  return private.event_json(p_id);
end
$$;

-- ATOMIC: the participant set becomes exactly p_users; kept users keep their RSVP, new ones start without one.
create or replace function ops.schedule_replace_participants(p_actor uuid, p_event uuid, p_users uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year uuid;
begin
  if not private.is_approved(p_actor) or not private.has_permission(p_actor, 'events.manage') then
    raise exception 'FORBIDDEN: events.manage required' using errcode = '42501';
  end if;
  select e.academic_year_id into v_year from public.events e where e.id = p_event for update;
  if not found then
    raise exception 'NOT_FOUND: event' using errcode = 'P0002';
  end if;
  delete from public.event_participants where event_id = p_event and not (user_id = any (coalesce(p_users, '{}'::uuid[])));
  insert into public.event_participants (event_id, user_id, academic_year_id, added_by)
  select p_event, u, v_year, p_actor from unnest(coalesce(p_users, '{}'::uuid[])) as u
  on conflict (event_id, user_id) do nothing;
end
$$;

create or replace function ops.schedule_set_rsvp(p_event uuid, p_user uuid, p_rsvp text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year uuid;
begin
  select e.academic_year_id into v_year from public.events e where e.id = p_event;
  if not found then
    raise exception 'NOT_FOUND: event' using errcode = 'P0002';
  end if;
  insert into public.event_participants (event_id, user_id, academic_year_id, rsvp, added_by)
  values (p_event, p_user, v_year, p_rsvp, p_user)
  on conflict (event_id, user_id) do update set rsvp = excluded.rsvp;
end
$$;

create or replace function ops.schedule_insert_reminder(
  p_id uuid, p_user uuid, p_event uuid, p_assignment uuid, p_remind_at timestamptz, p_dedupe_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      uuid;
  v_created boolean := false;
begin
  insert into public.reminders (id, user_id, event_id, assignment_id, remind_at, dedupe_key)
  values (p_id, p_user, p_event, p_assignment, p_remind_at, p_dedupe_key)
  on conflict (user_id, dedupe_key) do nothing
  returning id into v_id;
  if v_id is not null then
    v_created := true;
  else
    select r.id into v_id from public.reminders r where r.user_id = p_user and r.dedupe_key = p_dedupe_key;
  end if;
  return jsonb_build_object('created', v_created, 'reminder', private.reminder_json(v_id));
end
$$;

-- ATOMIC compare-and-set. False when the current state is not p_from.
create or replace function ops.schedule_transition_reminder(p_id uuid, p_from text, p_to text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reminders set state = p_to where id = p_id and state = p_from;
  return found;
end
$$;

-- Server-only: no role but service_role may execute any of these.
revoke all on function ops.schedule_get_event(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_list_events(uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_list_participants(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_get_reminder(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_list_reminders_for_user(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_list_reminders_for_event(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_facts(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_get_year(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_active_year() from public, anon, authenticated, service_role;
revoke all on function ops.schedule_get_subject(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_year_member_ids(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_subject_member_ids(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_insert_event(uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz, boolean, text) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_update_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_replace_participants(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_set_rsvp(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_insert_reminder(uuid, uuid, uuid, uuid, timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function ops.schedule_transition_reminder(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function ops.schedule_get_event(uuid) to service_role;
grant execute on function ops.schedule_list_events(uuid, timestamptz, timestamptz) to service_role;
grant execute on function ops.schedule_list_participants(uuid) to service_role;
grant execute on function ops.schedule_get_reminder(uuid) to service_role;
grant execute on function ops.schedule_list_reminders_for_user(uuid) to service_role;
grant execute on function ops.schedule_list_reminders_for_event(uuid) to service_role;
grant execute on function ops.schedule_facts(uuid, uuid, uuid) to service_role;
grant execute on function ops.schedule_get_year(uuid) to service_role;
grant execute on function ops.schedule_active_year() to service_role;
grant execute on function ops.schedule_get_subject(uuid) to service_role;
grant execute on function ops.schedule_year_member_ids(uuid) to service_role;
grant execute on function ops.schedule_subject_member_ids(uuid) to service_role;
grant execute on function ops.schedule_insert_event(uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz, boolean, text) to service_role;
grant execute on function ops.schedule_update_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, timestamptz) to service_role;
grant execute on function ops.schedule_replace_participants(uuid, uuid, uuid[]) to service_role;
grant execute on function ops.schedule_set_rsvp(uuid, uuid, text) to service_role;
grant execute on function ops.schedule_insert_reminder(uuid, uuid, uuid, uuid, timestamptz, text) to service_role;
grant execute on function ops.schedule_transition_reminder(uuid, text, text) to service_role;
