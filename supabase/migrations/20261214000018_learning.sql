-- 0018 — Learning (Part C): lessons, resources, assignments, immutable submission versions, grade revisions, RLS, ops writes.
-- Preconditions: 0006 (permissions), 0007 (ops.enqueue_job), 0008 (years/subjects/private.* helpers), 0013 (ops.insert_notification).
-- Row-count impact: none (new empty tables). Verification: supabase/tests/database/016_learning.sql.
-- Forward-recovery: additive only; to change a rule add a new migration.
--
-- Write model:
--   * lessons / resources / assignments: caller's user-scoped client; RLS (permission + active year) and triggers are the authority.
--   * submissions / grades: NO client write grant. Only ops.* (service role): server clock, atomic compare-and-append.
-- `file_id` columns have NO foreign key on purpose (the `files` tables belong to another migration); see PART_C_MERGE_NOTES.md.

create table public.lessons (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  subject_id       uuid not null,
  title            text not null check (char_length(title) between 1 and 200),
  body             text null check (body is null or char_length(body) <= 50000),
  status           text not null default 'draft' check (status in ('draft', 'published')),
  published_at     timestamptz(3) null,
  created_by       uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at       timestamptz(3) not null default now(),
  updated_at       timestamptz(3) not null default now(),
  deleted_at       timestamptz(3) null,
  constraint lessons_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint lessons_scope_key unique (id, academic_year_id, subject_id),
  constraint lessons_year_key unique (id, academic_year_id)
);
create index lessons_year_idx on public.lessons (academic_year_id, created_at desc, id desc) where deleted_at is null;

create table public.lesson_resources (
  lesson_id        uuid not null,
  position         integer not null check (position between 0 and 49),
  academic_year_id uuid not null,
  kind             text not null check (kind in ('file', 'url')),
  file_id          uuid null,
  url              text null check (url is null or (char_length(url) <= 2048 and url ~ '^https://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$')),
  title            text not null check (char_length(title) between 1 and 200),
  primary key (lesson_id, position),
  constraint lesson_resources_lesson_fk foreign key (lesson_id, academic_year_id)
    references public.lessons (id, academic_year_id) on delete restrict,
  constraint lesson_resources_shape check (
    (kind = 'file' and file_id is not null and url is null) or (kind = 'url' and url is not null and file_id is null))
);
create index lesson_resources_file_idx on public.lesson_resources (file_id) where file_id is not null;

create table public.assignments (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  subject_id       uuid not null,
  lesson_id        uuid null,
  title            text not null check (char_length(title) between 1 and 200),
  instructions     text null check (instructions is null or char_length(instructions) <= 50000),
  due_at           timestamptz(3) null,
  max_score        numeric(7,2) not null check (max_score > 0),
  status           text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  late_policy      text not null default 'allow_flagged' check (late_policy in ('block', 'allow_flagged')),
  created_by       uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at       timestamptz(3) not null default now(),
  updated_at       timestamptz(3) not null default now(),
  reopened_at      timestamptz(3) null,
  constraint assignments_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint assignments_lesson_fk foreign key (lesson_id, academic_year_id, subject_id)
    references public.lessons (id, academic_year_id, subject_id) on delete restrict,
  constraint assignments_scope_key unique (id, academic_year_id, subject_id)
);
create index assignments_year_idx on public.assignments (academic_year_id, created_at desc, id desc);
create index assignments_lesson_idx on public.assignments (lesson_id) where lesson_id is not null;

create table public.submissions (
  id                uuid primary key default gen_random_uuid(),
  assignment_id     uuid not null,
  academic_year_id  uuid not null,
  subject_id        uuid not null,
  student_id        uuid not null references public.profiles (id) on delete restrict,
  latest_version_no integer not null default 0 check (latest_version_no >= 0),
  last_submitted_at timestamptz(3) not null default now(),
  created_at        timestamptz(3) not null default now(),
  constraint submissions_assignment_fk foreign key (assignment_id, academic_year_id, subject_id)
    references public.assignments (id, academic_year_id, subject_id) on delete restrict,
  constraint submissions_one_per_student unique (assignment_id, student_id),
  constraint submissions_year_key unique (id, academic_year_id)
);
create index submissions_assignment_idx on public.submissions (assignment_id, last_submitted_at desc, id desc);
create index submissions_student_idx on public.submissions (student_id, academic_year_id);

create table public.submission_versions (
  id                  uuid primary key default gen_random_uuid(),
  submission_id       uuid not null,
  academic_year_id    uuid not null,
  version_no          integer not null check (version_no >= 1),
  body                text null check (body is null or char_length(body) <= 50000),
  submitted_at        timestamptz(3) not null,
  is_late             boolean not null,
  idempotency_key     uuid not null,
  request_fingerprint text not null check (char_length(request_fingerprint) <= 128),
  constraint submission_versions_submission_fk foreign key (submission_id, academic_year_id)
    references public.submissions (id, academic_year_id) on delete restrict,
  constraint submission_versions_no unique (submission_id, version_no),
  constraint submission_versions_key unique (submission_id, idempotency_key),
  constraint submission_versions_year_key unique (id, academic_year_id)
);

create table public.submission_files (
  submission_version_id uuid not null,
  position              integer not null check (position between 0 and 9),
  academic_year_id      uuid not null,
  file_id               uuid not null,
  primary key (submission_version_id, position),
  unique (submission_version_id, file_id),
  constraint submission_files_version_fk foreign key (submission_version_id, academic_year_id)
    references public.submission_versions (id, academic_year_id) on delete restrict
);
create index submission_files_file_idx on public.submission_files (file_id);

create table public.grades (
  id                    uuid primary key default gen_random_uuid(),
  submission_version_id uuid not null unique,
  submission_id         uuid not null,
  assignment_id         uuid not null references public.assignments (id) on delete restrict,
  academic_year_id      uuid not null,
  student_id            uuid not null references public.profiles (id) on delete restrict,
  version_no            integer not null check (version_no >= 1),
  current_revision_no   integer not null default 0 check (current_revision_no >= 0),
  released_revision_no  integer null check (released_revision_no is null or released_revision_no >= 1),
  released_at           timestamptz(3) null,
  released_by           uuid null references public.profiles (id) on delete restrict,
  created_at            timestamptz(3) not null default now(),
  constraint grades_version_fk foreign key (submission_version_id, academic_year_id)
    references public.submission_versions (id, academic_year_id) on delete restrict,
  constraint grades_submission_fk foreign key (submission_id, academic_year_id)
    references public.submissions (id, academic_year_id) on delete restrict,
  constraint grades_year_key unique (id, academic_year_id),
  constraint grades_release_pair check ((released_revision_no is null) = (released_at is null))
);
create index grades_student_idx on public.grades (student_id, academic_year_id);
create index grades_assignment_idx on public.grades (assignment_id, student_id);
create index grades_submission_idx on public.grades (submission_id);

create table public.grade_revisions (
  grade_id         uuid not null,
  revision_no      integer not null check (revision_no >= 1),
  academic_year_id uuid not null,
  score            numeric(7,2) not null check (score >= 0),
  max_score        numeric(7,2) not null check (max_score > 0),
  feedback         text null check (feedback is null or char_length(feedback) <= 5000),
  reason           text null check (reason is null or char_length(reason) <= 500),
  graded_by        uuid not null references public.profiles (id) on delete restrict,
  graded_at        timestamptz(3) not null default now(),
  primary key (grade_id, revision_no),
  constraint grade_revisions_grade_fk foreign key (grade_id, academic_year_id)
    references public.grades (id, academic_year_id) on delete restrict,
  constraint grade_revisions_bounds check (score <= max_score)
);

select private.harden_table('public.lessons');
select private.harden_table('public.lesson_resources');
select private.harden_table('public.assignments');
select private.harden_table('public.submissions');
select private.harden_table('public.submission_versions');
select private.harden_table('public.submission_files');
select private.harden_table('public.grades');
select private.harden_table('public.grade_revisions');

do $$
declare t text;
begin
  foreach t in array array['lessons', 'lesson_resources', 'assignments', 'submissions', 'submission_versions',
                           'submission_files', 'grades', 'grade_revisions'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.block_if_year_archived()', t || '_year_freeze', t);
    execute format('create policy b_approved on public.%I as restrictive for all to authenticated using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())))', t);
  end loop;
  foreach t in array array['submission_versions', 'submission_files', 'grade_revisions'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function private.immutable_row()', t || '_immutable', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.immutable_row()', t || '_immutable_truncate', t);
  end loop;
end $$;

create trigger lessons_touch before update on public.lessons for each row execute function private.touch_updated_at();
create trigger assignments_touch before update on public.assignments for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Non-manager read rule (mirrors services/shared.ts): active year => current member enrolled in the subject;
-- archived year => anyone who was a member; planned year => nobody.
create or replace function private.learning_can_read(p_user uuid, p_year uuid, p_subject uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case private.year_status(p_year)
    when 'active' then private.is_year_member(p_user, p_year) and private.is_enrolled(p_user, p_subject)
    when 'archived' then private.was_year_member(p_user, p_year)
    else false
  end
$$;
revoke all on function private.learning_can_read(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.learning_can_read(uuid, uuid, uuid) to authenticated, service_role;

create or replace function private.learning_assignment_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.academic_year_id <> old.academic_year_id or new.subject_id <> old.subject_id
     or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'assignment scope is immutable' using errcode = '23514';
  end if;
  if new.status <> old.status and not ((old.status = 'draft' and new.status = 'published')
      or (old.status = 'published' and new.status = 'closed') or (old.status = 'closed' and new.status = 'published')) then
    raise exception 'illegal assignment transition' using errcode = '23514';
  end if;
  if new.lesson_id is distinct from old.lesson_id and old.status <> 'draft' then
    raise exception 'lesson link is frozen after publishing' using errcode = '23514';
  end if;
  if new.max_score <> old.max_score and exists (select 1 from public.submissions s where s.assignment_id = old.id) then
    raise exception 'max score is frozen after the first submission' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.learning_assignment_guard() from public, anon, authenticated, service_role;
create trigger assignments_guard before update on public.assignments
  for each row execute function private.learning_assignment_guard();

-- "Due soon" is a job: enqueued atomically with the publish / due-date change; the job re-checks before notifying.
create or replace function private.learning_enqueue_due_soon()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'published' and new.due_at is not null and new.due_at > now()
     and (tg_op = 'INSERT' or old.status <> new.status or old.due_at is distinct from new.due_at) then
    perform ops.enqueue_job(
      'learning.assignment_due_soon',
      'assignment:' || new.id || ':' || extract(epoch from new.due_at) || ':' || coalesce(extract(epoch from new.reopened_at)::text, '0'),
      jsonb_build_object('assignmentId', new.id, 'dueAt', new.due_at),
      greatest(now(), new.due_at - interval '24 hours'));
  end if;
  return new;
end
$$;
revoke all on function private.learning_enqueue_due_soon() from public, anon, authenticated, service_role;
create trigger assignments_due_soon after insert or update on public.assignments
  for each row execute function private.learning_enqueue_due_soon();

-- ---------------------------------------------------------------------------------------------
-- Policies.
create policy lessons_select on public.lessons for select to authenticated
  using (
    private.has_permission((select auth.uid()), 'lessons.manage')
    or (deleted_at is null and status = 'published'
        and private.learning_can_read((select auth.uid()), academic_year_id, subject_id))
  );
create policy lessons_insert on public.lessons for insert to authenticated
  with check (private.has_permission((select auth.uid()), 'lessons.manage') and private.year_is_active(academic_year_id)
              and created_by = (select auth.uid()) and status = 'draft');
create policy lessons_update on public.lessons for update to authenticated
  using (private.has_permission((select auth.uid()), 'lessons.manage') and private.year_is_active(academic_year_id))
  with check (private.has_permission((select auth.uid()), 'lessons.manage') and private.year_is_active(academic_year_id));
grant select on public.lessons to authenticated;
grant insert (id, academic_year_id, subject_id, title, body, status, published_at, created_by, created_at, updated_at)
  on public.lessons to authenticated;
grant update (title, body, status, published_at, deleted_at, updated_at) on public.lessons to authenticated;

-- The sub-select is itself subject to the lessons policy, so a resource is visible exactly when its lesson is.
create policy lesson_resources_select on public.lesson_resources for select to authenticated
  using (exists (select 1 from public.lessons l where l.id = lesson_id));
create policy lesson_resources_insert on public.lesson_resources for insert to authenticated
  with check (private.has_permission((select auth.uid()), 'lessons.manage') and private.year_is_active(academic_year_id));
create policy lesson_resources_delete on public.lesson_resources for delete to authenticated
  using (private.has_permission((select auth.uid()), 'lessons.manage') and private.year_is_active(academic_year_id));
grant select, delete on public.lesson_resources to authenticated;
grant insert (lesson_id, position, academic_year_id, kind, file_id, url, title) on public.lesson_resources to authenticated;

create policy assignments_select on public.assignments for select to authenticated
  using (
    private.has_permission((select auth.uid()), 'assignments.manage')
    or (status <> 'draft' and (
          private.learning_can_read((select auth.uid()), academic_year_id, subject_id)
          or private.has_permission((select auth.uid()), 'submissions.view_all')
          or private.has_permission((select auth.uid()), 'grades.manage')
          or private.has_permission((select auth.uid()), 'grades.release')))
  );
create policy assignments_insert on public.assignments for insert to authenticated
  with check (private.has_permission((select auth.uid()), 'assignments.manage') and private.year_is_active(academic_year_id)
              and created_by = (select auth.uid()) and status = 'draft');
create policy assignments_update on public.assignments for update to authenticated
  using (private.has_permission((select auth.uid()), 'assignments.manage') and private.year_is_active(academic_year_id))
  with check (private.has_permission((select auth.uid()), 'assignments.manage') and private.year_is_active(academic_year_id));
grant select on public.assignments to authenticated;
grant insert (id, academic_year_id, subject_id, lesson_id, title, instructions, due_at, max_score, status, late_policy,
              created_by, created_at, updated_at, reopened_at) on public.assignments to authenticated;
grant update (lesson_id, title, instructions, due_at, max_score, status, late_policy, reopened_at, updated_at)
  on public.assignments to authenticated;

create policy submissions_select on public.submissions for select to authenticated
  using (
    (student_id = (select auth.uid()) and private.learning_can_read((select auth.uid()), academic_year_id, subject_id))
    or private.has_permission((select auth.uid()), 'submissions.view_all')
    or private.has_permission((select auth.uid()), 'grades.manage')
  );
grant select on public.submissions to authenticated;

create policy submission_versions_select on public.submission_versions for select to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id));
-- idempotency_key / request_fingerprint are replay data and are not client-readable.
grant select (id, submission_id, academic_year_id, version_no, body, submitted_at, is_late)
  on public.submission_versions to authenticated;

create policy submission_files_select on public.submission_files for select to authenticated
  using (exists (select 1 from public.submission_versions v where v.id = submission_version_id));
grant select on public.submission_files to authenticated;

create policy grades_select on public.grades for select to authenticated
  using (
    private.has_permission((select auth.uid()), 'grades.manage')
    or private.has_permission((select auth.uid()), 'grades.release')
    or (student_id = (select auth.uid()) and released_revision_no is not null
        and exists (select 1 from public.submissions s where s.id = submission_id))
  );
-- released_by (staff identity) is not client-readable.
grant select (id, submission_version_id, submission_id, assignment_id, academic_year_id, student_id, version_no,
              current_revision_no, released_revision_no, released_at) on public.grades to authenticated;

create policy grade_revisions_select on public.grade_revisions for select to authenticated
  using (
    private.has_permission((select auth.uid()), 'grades.manage')
    or private.has_permission((select auth.uid()), 'grades.release')
    or exists (select 1 from public.grades g where g.id = grade_id
               and g.student_id = (select auth.uid()) and g.released_revision_no = grade_revisions.revision_no)
  );
-- reason (private teacher note) and graded_by are not client-readable; graders get them from learning_grade_private().
grant select (grade_id, revision_no, academic_year_id, score, max_score, feedback, graded_at)
  on public.grade_revisions to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Narrow read helpers for the signed-in caller (auth.uid() only; no actor parameter to forge).
create or replace function public.learning_save_lesson(
  p_id uuid, p_title text, p_body text, p_status text, p_published_at timestamptz, p_deleted_at timestamptz, p_resources jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare v_year uuid;
begin
  update public.lessons
     set title = p_title, body = p_body, status = p_status, published_at = p_published_at, deleted_at = p_deleted_at
   where id = p_id
   returning academic_year_id into v_year;
  if v_year is null then
    raise exception 'lesson not found' using errcode = 'P0002';
  end if;
  delete from public.lesson_resources where lesson_id = p_id;
  insert into public.lesson_resources (lesson_id, position, academic_year_id, kind, file_id, url, title)
  select p_id, (r ->> 'position')::integer, v_year, r ->> 'kind', (r ->> 'fileId')::uuid, r ->> 'url', r ->> 'title'
  from jsonb_array_elements(p_resources) r;
end
$$;
revoke all on function public.learning_save_lesson(uuid, text, text, text, timestamptz, timestamptz, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.learning_save_lesson(uuid, text, text, text, timestamptz, timestamptz, jsonb) to authenticated;

create or replace function private.learning_is_staff(p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_approved(p_user) and (
    private.has_permission(p_user, 'lessons.manage') or private.has_permission(p_user, 'assignments.manage')
    or private.has_permission(p_user, 'submissions.view_all') or private.has_permission(p_user, 'grades.manage')
    or private.has_permission(p_user, 'grades.release'))
$$;
revoke all on function private.learning_is_staff(uuid) from public, anon, authenticated, service_role;

-- Counts that must not depend on what the caller may list (used to protect integrity rules).
create or replace function public.learning_count_by_lesson(p_lesson uuid)
returns integer language sql stable security definer set search_path = ''
as $$ select case when private.learning_is_staff(auth.uid())
                  then (select count(*)::integer from public.assignments a where a.lesson_id = p_lesson) else 0 end $$;
revoke all on function public.learning_count_by_lesson(uuid) from public, anon, authenticated, service_role;
grant execute on function public.learning_count_by_lesson(uuid) to authenticated;

create or replace function public.learning_count_submissions(p_assignment uuid)
returns integer language sql stable security definer set search_path = ''
as $$ select case when private.learning_is_staff(auth.uid())
                  then (select count(*)::integer from public.submissions s where s.assignment_id = p_assignment) else 0 end $$;
revoke all on function public.learning_count_submissions(uuid) from public, anon, authenticated, service_role;
grant execute on function public.learning_count_submissions(uuid) to authenticated;

create or replace function public.learning_version_by_key(p_assignment uuid, p_key uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', v.id, 'submission_id', v.submission_id, 'version_no', v.version_no, 'body', v.body,
    'submitted_at', v.submitted_at, 'is_late', v.is_late, 'request_fingerprint', v.request_fingerprint,
    'file_ids', coalesce((select jsonb_agg(f.file_id order by f.position) from public.submission_files f
                          where f.submission_version_id = v.id), '[]'::jsonb))
  from public.submission_versions v
  join public.submissions s on s.id = v.submission_id
  where s.assignment_id = p_assignment and s.student_id = auth.uid() and v.idempotency_key = p_key
    and private.is_approved(auth.uid())
$$;
revoke all on function public.learning_version_by_key(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.learning_version_by_key(uuid, uuid) to authenticated;

create or replace function public.learning_grade_private(p_grades uuid[])
returns table (grade_id uuid, revision_no integer, reason text, graded_by uuid, released_by uuid)
language sql stable security definer set search_path = ''
as $$
  select r.grade_id, r.revision_no, r.reason, r.graded_by, g.released_by
  from public.grade_revisions r
  join public.grades g on g.id = r.grade_id
  where r.grade_id = any (p_grades)
    and private.is_approved(auth.uid())
    and (private.has_permission(auth.uid(), 'grades.manage') or private.has_permission(auth.uid(), 'grades.release'))
$$;
revoke all on function public.learning_grade_private(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.learning_grade_private(uuid[]) to authenticated;

create or replace function public.learning_assignment_progress(p_year uuid, p_limit integer)
returns table (assignment_id uuid, submitted_students integer, latest_graded integer, latest_released integer)
language sql stable security definer set search_path = ''
as $$
  select a.id,
         count(s.id)::integer,
         count(g.id)::integer,
         count(g.released_revision_no)::integer
  from public.assignments a
  left join public.submissions s on s.assignment_id = a.id and s.latest_version_no > 0
  left join public.submission_versions v on v.submission_id = s.id and v.version_no = s.latest_version_no
  left join public.grades g on g.submission_version_id = v.id
  where a.academic_year_id = p_year and a.status <> 'draft'
    and private.is_approved(auth.uid()) and private.has_permission(auth.uid(), 'submissions.view_all')
  group by a.id, a.created_at
  order by a.created_at desc, a.id desc
  limit least(greatest(p_limit, 0), 100)
$$;
revoke all on function public.learning_assignment_progress(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.learning_assignment_progress(uuid, integer) to authenticated;

create or replace function private.learning_queue(p_year uuid)
returns table (assignment_id uuid, submission_id uuid, submission_version_id uuid, student_id uuid, version_no integer,
               submitted_at timestamptz, is_late boolean, state text)
language sql stable security definer set search_path = ''
as $$
  select q.* from (
    select a.id as assignment_id, s.id as submission_id, v.id as submission_version_id, s.student_id, v.version_no,
           v.submitted_at, v.is_late,
           case
             when g.id is null then
               case when exists (select 1 from public.grades o where o.submission_id = s.id) then 'stale' else 'ungraded' end
             when g.released_revision_no is distinct from g.current_revision_no then 'unreleased'
           end as state
    from public.assignments a
    join public.submissions s on s.assignment_id = a.id
    join public.submission_versions v on v.submission_id = s.id and v.version_no = s.latest_version_no
    left join public.grades g on g.submission_version_id = v.id
    where a.academic_year_id = p_year and a.status <> 'draft'
      and private.is_approved(auth.uid())
      and (private.has_permission(auth.uid(), 'grades.manage') or private.has_permission(auth.uid(), 'grades.release'))
  ) q
  where q.state is not null
$$;
revoke all on function private.learning_queue(uuid) from public, anon, authenticated, service_role;

create or replace function public.learning_grading_queue(
  p_year uuid, p_assignment uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
returns table (assignment_id uuid, submission_id uuid, submission_version_id uuid, student_id uuid, version_no integer,
               submitted_at timestamptz, is_late boolean, state text)
language sql stable security definer set search_path = ''
as $$
  select * from private.learning_queue(p_year) q
  where (p_assignment is null or q.assignment_id = p_assignment)
    and (p_after_at is null or q.submitted_at < p_after_at
         or (q.submitted_at = p_after_at and q.submission_version_id < p_after_id))
  order by q.submitted_at desc, q.submission_version_id desc
  limit least(greatest(p_limit, 0), 101)
$$;
revoke all on function public.learning_grading_queue(uuid, uuid, timestamptz, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.learning_grading_queue(uuid, uuid, timestamptz, uuid, integer) to authenticated;

create or replace function public.learning_grading_counts(p_year uuid)
returns table (state text, total integer)
language sql stable security definer set search_path = ''
as $$ select q.state, count(*)::integer from private.learning_queue(p_year) q group by q.state $$;
revoke all on function public.learning_grading_counts(uuid) from public, anon, authenticated, service_role;
grant execute on function public.learning_grading_counts(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- ops: privileged writes (service role only). Each re-checks the actor inside the transaction.
create or replace function ops.learning_append_version(
  p_actor uuid, p_assignment uuid, p_new_submission uuid, p_new_version uuid, p_expected_latest integer,
  p_body text, p_file_ids uuid[], p_key uuid, p_fingerprint text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
  s public.submissions%rowtype;
  v_now timestamptz(3) := clock_timestamp();
  v_no integer;
begin
  if not private.is_approved(p_actor) then
    return private.ops_fail('FORBIDDEN', 'Actor is not an approved account');
  end if;
  select * into a from public.assignments where id = p_assignment for share;
  if not found or a.status = 'draft' then
    return private.ops_fail('NOT_FOUND', 'Assignment not found');
  end if;
  if private.year_status(a.academic_year_id) = 'archived' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'Academic year is archived');
  end if;
  if not private.learning_can_read(p_actor, a.academic_year_id, a.subject_id) then
    return private.ops_fail('NOT_FOUND', 'Assignment not found');
  end if;
  -- State that changed after the application's own checks is reported as `stale` (the client retries).
  if a.status <> 'published' or (a.due_at is not null and v_now > a.due_at and a.late_policy = 'block') then
    return private.ops_ok(jsonb_build_object('outcome', 'stale'));
  end if;

  insert into public.submissions (id, assignment_id, academic_year_id, subject_id, student_id, latest_version_no, last_submitted_at)
  values (p_new_submission, a.id, a.academic_year_id, a.subject_id, p_actor, 0, v_now)
  on conflict (assignment_id, student_id) do nothing;
  select * into s from public.submissions where assignment_id = a.id and student_id = p_actor for update;

  if s.latest_version_no <> p_expected_latest then
    return private.ops_ok(jsonb_build_object('outcome', 'stale'));
  end if;
  -- D-014: a released grade on the latest version locks resubmission until the assignment is reopened.
  if exists (
    select 1 from public.grades g
    where g.submission_id = s.id and g.version_no = s.latest_version_no and g.released_revision_no is not null
      and (a.reopened_at is null or g.released_at > a.reopened_at)
  ) then
    return private.ops_ok(jsonb_build_object('outcome', 'stale'));
  end if;

  v_no := s.latest_version_no + 1;
  insert into public.submission_versions
    (id, submission_id, academic_year_id, version_no, body, submitted_at, is_late, idempotency_key, request_fingerprint)
  values (p_new_version, s.id, a.academic_year_id, v_no, p_body, v_now,
          a.due_at is not null and v_now > a.due_at, p_key, p_fingerprint);
  insert into public.submission_files (submission_version_id, position, academic_year_id, file_id)
  select p_new_version, (f.ord - 1)::integer, a.academic_year_id, f.id
  from unnest(coalesce(p_file_ids, '{}'::uuid[])) with ordinality as f(id, ord);
  update public.submissions set latest_version_no = v_no, last_submitted_at = v_now where id = s.id;

  return private.ops_ok(jsonb_build_object('outcome', 'ok', 'submissionId', s.id, 'versionId', p_new_version,
    'versionNo', v_no, 'submittedAt', v_now, 'isLate', a.due_at is not null and v_now > a.due_at));
end
$$;
revoke all on function ops.learning_append_version(uuid, uuid, uuid, uuid, integer, text, uuid[], uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.learning_append_version(uuid, uuid, uuid, uuid, integer, text, uuid[], uuid, text) to service_role;

create or replace function ops.learning_append_revision(
  p_actor uuid, p_new_grade uuid, p_version uuid, p_expected_revision integer, p_score numeric, p_feedback text, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  g public.grades%rowtype;
  v_no integer;
begin
  if not private.is_approved(p_actor) or not private.has_permission(p_actor, 'grades.manage') then
    return private.ops_fail('FORBIDDEN', 'You are not allowed to grade');
  end if;
  select sv.id, sv.version_no, s.id as submission_id, s.student_id, a.id as assignment_id, a.academic_year_id, a.max_score
    into v
  from public.submission_versions sv
  join public.submissions s on s.id = sv.submission_id
  join public.assignments a on a.id = s.assignment_id
  where sv.id = p_version;
  if not found then
    return private.ops_fail('NOT_FOUND', 'Submission version not found');
  end if;
  if v.student_id = p_actor then
    return private.ops_fail('FORBIDDEN', 'Nobody grades their own work');
  end if;
  if private.year_status(v.academic_year_id) = 'archived' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'Academic year is archived');
  end if;
  if p_score is null or p_score < 0 or p_score > v.max_score then
    return private.ops_fail('VALIDATION_FAILED', 'Score out of range');
  end if;
  if p_expected_revision = 0 then
    insert into public.grades (id, submission_version_id, submission_id, assignment_id, academic_year_id, student_id, version_no)
    values (p_new_grade, v.id, v.submission_id, v.assignment_id, v.academic_year_id, v.student_id, v.version_no)
    on conflict (submission_version_id) do nothing;
  end if;
  select * into g from public.grades where submission_version_id = p_version for update;
  if not found or g.current_revision_no <> p_expected_revision then
    return private.ops_ok(jsonb_build_object('outcome', 'stale'));
  end if;
  if p_expected_revision > 0 and coalesce(btrim(p_reason), '') = '' then
    return private.ops_fail('VALIDATION_FAILED', 'A revision needs a reason');
  end if;
  v_no := p_expected_revision + 1;
  insert into public.grade_revisions (grade_id, revision_no, academic_year_id, score, max_score, feedback, reason, graded_by)
  values (g.id, v_no, v.academic_year_id, p_score, v.max_score, p_feedback, p_reason, p_actor);
  update public.grades set current_revision_no = v_no where id = g.id;
  return private.ops_ok(jsonb_build_object('outcome', 'ok', 'gradeId', g.id, 'revisionNo', v_no));
end
$$;
revoke all on function ops.learning_append_revision(uuid, uuid, uuid, integer, numeric, text, text) from public, anon, authenticated, service_role;
grant execute on function ops.learning_append_revision(uuid, uuid, uuid, integer, numeric, text, text) to service_role;

create or replace function ops.learning_release_grade(p_actor uuid, p_grade uuid, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare g public.grades%rowtype;
begin
  if not private.is_approved(p_actor) or not private.has_permission(p_actor, 'grades.release') then
    return private.ops_fail('FORBIDDEN', 'You are not allowed to release grades');
  end if;
  select * into g from public.grades where id = p_grade for update;
  if not found then
    return private.ops_fail('NOT_FOUND', 'Grade not found');
  end if;
  if private.year_status(g.academic_year_id) = 'archived' then
    return private.ops_fail('ARCHIVE_READ_ONLY', 'Academic year is archived');
  end if;
  if g.current_revision_no <> p_expected_revision or g.current_revision_no = 0 then
    return private.ops_ok(jsonb_build_object('outcome', 'stale'));
  end if;
  if g.released_revision_no is distinct from g.current_revision_no then
    update public.grades set released_revision_no = g.current_revision_no, released_at = now(), released_by = p_actor
     where id = g.id;
  end if;
  return private.ops_ok(jsonb_build_object('outcome', 'ok', 'gradeId', g.id));
end
$$;
revoke all on function ops.learning_release_grade(uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function ops.learning_release_grade(uuid, uuid, integer) to service_role;

-- Ids only: current, approved students enrolled in the subject of a published assignment.
create or replace function ops.learning_assignment_audience(p_assignment uuid, p_subject uuid)
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select distinct e.user_id
  from public.assignments a
  join public.subject_enrollments e on e.subject_id = a.subject_id and e.ended_at is null
  join public.academic_year_memberships m on m.id = e.membership_id and m.ended_at is null
  where a.id = p_assignment and a.subject_id = p_subject and a.status = 'published'
    and private.is_approved(e.user_id)
$$;
revoke all on function ops.learning_assignment_audience(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.learning_assignment_audience(uuid, uuid) to service_role;

create or replace function ops.learning_describe_assignment(p_user uuid, p_assignment uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.academic_year_id from public.assignments a
  where a.id = p_assignment and private.is_approved(p_user)
    and (private.has_permission(p_user, 'assignments.manage')
         or (a.status <> 'draft' and private.learning_can_read(p_user, a.academic_year_id, a.subject_id)))
$$;
revoke all on function ops.learning_describe_assignment(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.learning_describe_assignment(uuid, uuid) to service_role;

create or replace function ops.learning_notify_due_soon(p_assignment uuid, p_due timestamptz)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
  r uuid;
  n integer := 0;
begin
  select * into a from public.assignments where id = p_assignment;
  if not found or a.status <> 'published' or a.due_at is distinct from p_due::timestamptz(3) or a.due_at <= now()
     or not private.year_is_active(a.academic_year_id) then
    return 0;
  end if;
  for r in
    select u from ops.learning_assignment_audience(a.id, a.subject_id) u
    where not exists (select 1 from public.submissions s where s.assignment_id = a.id and s.student_id = u and s.latest_version_no > 0)
      and not exists (select 1 from public.notification_preferences p
                      where p.user_id = u and p.category = 'assignment.due_soon' and p.channel = 'in_app' and not p.enabled)
  loop
    if ops.insert_notification(gen_random_uuid(), r, 'assignment.due_soon', 'assignment', a.id, '{}'::jsonb,
                               'assignment-due:' || a.id || ':' || extract(epoch from a.due_at), now()::timestamptz(3)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end
$$;
revoke all on function ops.learning_notify_due_soon(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.learning_notify_due_soon(uuid, timestamptz) to service_role;
