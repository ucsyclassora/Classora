-- 016 — learning (migration 0018): RLS per audience, forbidden columns, server-only writes, idempotent submit, grading,
-- release, due-soon job, archived read-only. Users: 1 owner (staff, no membership); 2,3 enrolled students; 4 member not
-- enrolled; 5 pending; 6 approved but never a member.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(n integer) returns uuid language sql as
$$ select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.mkuser(n integer) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'user' || n || '@example.test', '', now(), '{}'::jsonb,
          jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return pg_temp.u(n);
end $$;
create function pg_temp.login(n integer) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.mkuser(i) from generate_series(1, 6) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from unnest(array[2, 3, 4, 6]) i;
-- Since migration 0021 a file reference must point at a real file.
insert into public.files (id, owner_id, purpose, display_name, visibility)
values (pg_temp.i(900), pg_temp.u(1), 'lesson_resource', 'resource.pdf', 'class'),
  (pg_temp.i(901), pg_temp.u(2), 'submission', 'answer.pdf', 'private');
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(2, 4) i;
insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
create temp table s as select id from public.subjects where name = 'Math';
grant select on s to public;
insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
select (select id from y), (select id from s), m.id, m.user_id, pg_temp.u(1)
from public.academic_year_memberships m where m.user_id in (pg_temp.u(2), pg_temp.u(3));

-- Staff authoring (user-scoped client) -------------------------------------------------------------------------------
select pg_temp.login(1);
set local role authenticated;
select lives_ok(format($$insert into public.lessons (id, academic_year_id, subject_id, title) values (%L, %L, %L, 'L1')$$,
  pg_temp.i(1), (select id from y), (select id from s)), 'staff creates a draft lesson');
select lives_ok(format($$select public.learning_save_lesson(%L, 'L1', 'body', 'draft', null, null,
  '[{"position":0,"kind":"url","url":"https://example.org/a","title":"A"},{"position":1,"kind":"file","fileId":"%s","title":"F"}]'::jsonb)$$,
  pg_temp.i(1), pg_temp.i(900)), 'staff saves resources atomically');
select throws_ok(format($$select public.learning_save_lesson(%L, 'L1', null, 'draft', null, null,
  '[{"position":0,"kind":"url","url":"https://user@evil.example/","title":"A"}]'::jsonb)$$, pg_temp.i(1)),
  '23514', null, 'a URL with credentials is rejected by the database');
select is((select count(*)::int from public.lesson_resources), 2, 'a rejected save keeps the previous resources');
select lives_ok(format($$insert into public.assignments (id, academic_year_id, subject_id, lesson_id, title, max_score, due_at)
  values (%L, %L, %L, %L, 'A1', 100, now() + interval '3 days')$$, pg_temp.i(2), (select id from y), (select id from s), pg_temp.i(1)),
  'staff creates a draft assignment');
select throws_ok(format($$update public.assignments set status = 'closed' where id = %L$$, pg_temp.i(2)),
  '23514', null, 'draft cannot jump to closed');

-- Drafts are invisible to students.
select pg_temp.login(2);
select is((select count(*)::int from public.lessons), 0, 'student sees no draft lesson');
select is((select count(*)::int from public.lesson_resources), 0, 'student sees no resource of a draft lesson');
select is((select count(*)::int from public.assignments), 0, 'student sees no draft assignment');

select pg_temp.login(1);
update public.lessons set status = 'published', published_at = now() where id = pg_temp.i(1);
update public.assignments set status = 'published' where id = pg_temp.i(2);
reset role;
select is((select count(*)::int from public.background_jobs where job_type = 'learning.assignment_due_soon'), 1,
  'publishing with a due date enqueues exactly one due-soon job');
set local role authenticated;

select pg_temp.login(2);
select is((select count(*)::int from public.lessons), 1, 'enrolled student sees the published lesson');
select is((select count(*)::int from public.lesson_resources), 2, 'and its resources');
select is((select count(*)::int from public.assignments), 1, 'enrolled student sees the published assignment');
select throws_ok($$update public.assignments set max_score = 999$$ || ' where id = ' || quote_literal(pg_temp.i(2)) || ' returning 1/0', null, null) where false;
update public.assignments set title = 'hacked' where id = pg_temp.i(2);
select is((select title from public.assignments where id = pg_temp.i(2)), 'A1', 'student update of an assignment changes nothing');
select throws_ok(format($$insert into public.lessons (academic_year_id, subject_id, title) values (%L, %L, 'x')$$,
  (select id from y), (select id from s)), '42501', null, 'student cannot create a lesson');
select pg_temp.login(4);
select is((select count(*)::int from public.assignments), 0, 'member who is not enrolled sees nothing');
select is((select count(*)::int from public.lessons), 0, 'no lesson either');
select pg_temp.login(5);
select is((select count(*)::int from public.assignments), 0, 'pending account sees nothing');
select pg_temp.login(6);
select is((select count(*)::int from public.assignments), 0, 'approved non-member sees nothing');
select is((select count(*)::int from public.lessons), 0, 'non-member sees no lesson');

-- Server-only writes ---------------------------------------------------------------------------------------------
select pg_temp.login(2);
select ok(not has_table_privilege('authenticated', 'public.submissions', 'INSERT'), 'no client insert: submissions');
select ok(not has_table_privilege('authenticated', 'public.submission_versions', 'INSERT'), 'no client insert: versions');
select ok(not has_table_privilege('authenticated', 'public.grades', 'UPDATE'), 'no client update: grades');
select ok(not has_table_privilege('authenticated', 'public.grade_revisions', 'INSERT'), 'no client insert: revisions');
select ok(not has_column_privilege('authenticated', 'public.grade_revisions', 'reason', 'SELECT'), 'private teacher note is not readable');
select ok(not has_column_privilege('authenticated', 'public.grade_revisions', 'graded_by', 'SELECT'), 'grader identity is not readable');
select ok(not has_column_privilege('authenticated', 'public.grades', 'released_by', 'SELECT'), 'releaser identity is not readable');
select ok(not has_column_privilege('authenticated', 'public.submission_versions', 'idempotency_key', 'SELECT'), 'replay key is not readable');
select throws_ok(format($$select ops.learning_release_grade(%L, %L, 1)$$, pg_temp.u(2), pg_temp.i(1)), '42501', null,
  'clients cannot call ops functions');
reset role;

-- Submit (service role) -------------------------------------------------------------------------------------------
set local role service_role;
select is(ops.learning_append_version(pg_temp.u(2), pg_temp.i(2), pg_temp.i(10), pg_temp.i(11), 0, 'answer', array[pg_temp.i(901)], pg_temp.i(500), 'fp1')->'data'->>'versionNo',
  '1', 'first submission is version 1');
select is(ops.learning_append_version(pg_temp.u(2), pg_temp.i(2), pg_temp.i(12), pg_temp.i(13), 0, 'answer', '{}', pg_temp.i(501), 'fp1')->'data'->>'outcome',
  'stale', 'a concurrent submit with an old expected version is stale');
select is(ops.learning_append_version(pg_temp.u(4), pg_temp.i(2), pg_temp.i(14), pg_temp.i(15), 0, 'x', '{}', pg_temp.i(502), 'fp')->>'code',
  'NOT_FOUND', 'a non-enrolled member cannot submit');
select is(ops.learning_append_version(pg_temp.u(5), pg_temp.i(2), pg_temp.i(14), pg_temp.i(15), 0, 'x', '{}', pg_temp.i(503), 'fp')->>'code',
  'FORBIDDEN', 'a pending account cannot submit');
select is(ops.learning_append_version(pg_temp.u(3), pg_temp.i(2), pg_temp.i(16), pg_temp.i(17), 0, 'mine', '{}', pg_temp.i(504), 'fp3')->'data'->>'outcome',
  'ok', 'second student submits');
reset role;
select is((select count(*)::int from public.submissions), 2, 'one submission header per student');
select throws_ok($$update public.submission_versions set body = 'edited'$$, '55000', null, 'versions are immutable');
select throws_ok($$delete from public.submission_files$$, '55000', null, 'attached files are immutable');

set local role authenticated;
select pg_temp.login(2);
select is((select count(*)::int from public.submissions), 1, 'a student sees only their own submission');
select is((select count(*)::int from public.submission_versions), 1, 'and only their own versions');
select is((select count(*)::int from public.submission_files), 1, 'and only their own files');
select is(public.learning_version_by_key(pg_temp.i(2), pg_temp.i(500))->>'request_fingerprint', 'fp1', 'own replay lookup works');
select is(public.learning_version_by_key(pg_temp.i(2), pg_temp.i(504)), null, 'another student''s key finds nothing');
select is(public.learning_count_submissions(pg_temp.i(2)), 0, 'integrity counts are staff only');
select pg_temp.login(4);
select is((select count(*)::int from public.submissions), 0, 'another member sees no submission');
select pg_temp.login(1);
select is((select count(*)::int from public.submissions), 2, 'staff see all submissions');
select is(public.learning_count_submissions(pg_temp.i(2)), 2, 'staff count');
select throws_ok(format($$update public.assignments set max_score = 50 where id = %L$$, pg_temp.i(2)), '23514', null,
  'max score is frozen after the first submission');
reset role;

-- Grade + release -------------------------------------------------------------------------------------------------
set local role service_role;
select is(ops.learning_append_revision(pg_temp.u(2), pg_temp.i(20), pg_temp.i(11), 0, 90, null, null)->>'code', 'FORBIDDEN', 'students cannot grade');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(20), pg_temp.i(11), 0, 101, null, null)->>'code', 'VALIDATION_FAILED', 'score above max is rejected');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(20), pg_temp.i(11), 0, 80, 'good', null)->'data'->>'revisionNo', '1', 'first grade');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(21), pg_temp.i(11), 0, 70, null, null)->'data'->>'outcome', 'stale', 'concurrent first grade is stale');
reset role;
set local role authenticated;
select pg_temp.login(2);
select is((select count(*)::int from public.grades), 0, 'an unreleased grade is invisible to its student');
select is((select count(*)::int from public.grade_revisions), 0, 'and so are its revisions');
select is((select count(*)::int from public.learning_grade_private((select array_agg(pg_temp.i(20))))), 0, 'private grade fields are staff only');
reset role;
set local role service_role;
select is(ops.learning_release_grade(pg_temp.u(2), pg_temp.i(20), 1)->>'code', 'FORBIDDEN', 'students cannot release');
select is(ops.learning_release_grade(pg_temp.u(1), pg_temp.i(20), 1)->'data'->>'outcome', 'ok', 'release');
select is(ops.learning_release_grade(pg_temp.u(1), pg_temp.i(20), 1)->'data'->>'outcome', 'ok', 'release is idempotent');
select is(ops.learning_append_version(pg_temp.u(2), pg_temp.i(2), pg_temp.i(30), pg_temp.i(31), 1, 'again', '{}', pg_temp.i(505), 'fp5')->'data'->>'outcome',
  'stale', 'a released grade locks resubmission');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(22), pg_temp.i(11), 1, 85, null, '')->>'code', 'VALIDATION_FAILED', 'a revision needs a reason');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(22), pg_temp.i(11), 1, 85, 'better', 'recheck secret')->'data'->>'revisionNo', '2', 'revision 2');
reset role;
set local role authenticated;
select pg_temp.login(2);
select is((select array_agg(revision_no) from public.grade_revisions), array[1], 'student still sees only the released revision');
select is((select count(*)::int from public.grades), 1, 'released grade is visible to its student');
select pg_temp.login(3);
select is((select count(*)::int from public.grades), 0, 'another student sees no grade');
select is((select count(*)::int from public.grade_revisions), 0, 'and no revision');
select pg_temp.login(1);
select is((select count(*)::int from public.grade_revisions), 2, 'graders see every revision');
select is((select reason from public.learning_grade_private(array[pg_temp.i(20)]) where revision_no = 2), 'recheck secret', 'graders get private fields');
select is((select state from public.learning_grading_queue((select id from y), null, null, null, 10) where student_id = pg_temp.u(2)),
  'unreleased', 'queue: revised after release');
select is((select state from public.learning_grading_queue((select id from y), null, null, null, 10) where student_id = pg_temp.u(3)),
  'ungraded', 'queue: ungraded');
select is((select total from public.learning_grading_counts((select id from y)) where state = 'ungraded'), 1, 'queue counts');
select is((select submitted_students from public.learning_assignment_progress((select id from y), 10)), 2, 'progress counts students');
select pg_temp.login(2);
select is((select count(*)::int from public.learning_grading_queue((select id from y), null, null, null, 10)), 0, 'students get no queue');
reset role;

-- Ports and jobs --------------------------------------------------------------------------------------------------
set local role service_role;
select is((select count(*)::int from ops.learning_assignment_audience(pg_temp.i(2), (select id from s))), 2, 'audience = enrolled students');
select is(ops.learning_describe_assignment(pg_temp.u(2), pg_temp.i(2)), (select id from y), 'describe: enrolled student may read');
select is(ops.learning_describe_assignment(pg_temp.u(4), pg_temp.i(2)), null, 'describe: non-enrolled member may not');
reset role;
create temp table j as select payload from public.background_jobs where job_type = 'learning.assignment_due_soon';
grant select on j to public;
set local role service_role;
select is(ops.learning_notify_due_soon(pg_temp.i(2), ((select payload from j)->>'dueAt')::timestamptz), 0,
  'due-soon: students who already submitted are not reminded');
reset role;
delete from public.background_jobs;
select pg_temp.login(1);
set local role authenticated;
insert into public.assignments (id, academic_year_id, subject_id, title, max_score, due_at)
values (pg_temp.i(3), (select id from y), (select id from s), 'A2', 10, date_trunc('milliseconds', now()) + interval '2 hours');
update public.assignments set status = 'published' where id = pg_temp.i(3);
reset role;
create temp table j2 as select payload from public.background_jobs where job_type = 'learning.assignment_due_soon';
grant select on j2 to public;
set local role service_role;
select is(ops.learning_notify_due_soon(pg_temp.i(3), ((select payload from j2)->>'dueAt')::timestamptz), 2, 'due-soon notifies both students');
select is(ops.learning_notify_due_soon(pg_temp.i(3), ((select payload from j2)->>'dueAt')::timestamptz), 0, 'and is idempotent');
select is(ops.learning_notify_due_soon(pg_temp.i(3), now() + interval '9 days'), 0, 'a changed due date makes the old job a no-op');
reset role;

-- Archived year: history readable, nothing writable -------------------------------------------------------------------
update public.academic_years set status = 'archived', archived_at = now(), archived_by = pg_temp.u(1) where id = (select id from y);
set local role authenticated;
select pg_temp.login(2);
select is((select count(*)::int from public.assignments), 2, 'former/current member still reads an archived year');
select is((select count(*)::int from public.grades), 1, 'and their released grade');
select pg_temp.login(6);
select is((select count(*)::int from public.assignments), 0, 'a non-member still sees nothing');
select pg_temp.login(1);
update public.lessons set title = 'changed' where id = pg_temp.i(1);
select is((select title from public.lessons where id = pg_temp.i(1)), 'L1', 'staff cannot edit an archived lesson');
reset role;
set local role service_role;
select is(ops.learning_append_version(pg_temp.u(3), pg_temp.i(2), pg_temp.i(40), pg_temp.i(41), 1, 'late', '{}', pg_temp.i(600), 'fp')->>'code',
  'ARCHIVE_READ_ONLY', 'no submission into an archived year');
select is(ops.learning_append_revision(pg_temp.u(1), pg_temp.i(42), pg_temp.i(17), 0, 5, null, null)->>'code', 'ARCHIVE_READ_ONLY', 'no grading');
select is(ops.learning_release_grade(pg_temp.u(1), pg_temp.i(20), 2)->>'code', 'ARCHIVE_READ_ONLY', 'no release');
reset role;
select throws_ok(format($$update public.lessons set title = 'x' where id = %L$$, pg_temp.i(1)), '55000', null,
  'the freeze trigger binds even the table owner');

select * from finish();
rollback;
