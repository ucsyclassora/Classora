-- 018 — archive (migration 0020): ops.archive_year, server-only tables, run state machine, evidence immutability,
-- retention window, Owner-only approval/execution, hold on a later failure.
-- Users: 1 owner (not a year member); 2 senior admin (archive.view + archive.operate by default); 3,4 members; 5 approved non-member.
-- Elapsed retention is simulated by back-dating the window with its guard disabled (the clock cannot be moved).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(n integer) returns uuid language sql as
$$ select ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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

select pg_temp.mkuser(i) from generate_series(1, 5) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from unnest(array[2, 3, 4, 5]) i;
update public.profiles set role = 'senior_admin' where id = pg_temp.u(2);
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
select ops.create_year(pg_temp.u(1), '2027-28', '2027-06-01', '2028-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
create temp table y2 as select id from public.academic_years where label = '2027-28';
grant select on y, y2 to public;

select is(ops.archive_year(pg_temp.u(1), (select id from y))->>'code', 'CONFLICT', 'a planned year cannot be archived');
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(3, 4) i;

insert into public.files (id, owner_id, academic_year_id, purpose, display_name, visibility)
values (pg_temp.i(900), pg_temp.u(3), (select id from y), 'library', 'a.pdf', 'class');
insert into public.file_versions (id, file_id, version_no, mime_type, size_bytes, upload_state, created_by)
values (pg_temp.i(901), pg_temp.i(900), 1, 'application/pdf', 10, 'complete', pg_temp.u(3));
insert into public.drive_objects (file_version_id, drive_file_id, drive_md5, drive_size_bytes, verified_at)
values (pg_temp.i(901), 'drive-object-1', 'd41d8cd98f00b204e9800998ecf8427e', 10, now());
insert into public.notes (id, owner_id, academic_year_id, title) values (pg_temp.i(910), pg_temp.u(3), (select id from y), 'n');

-- C-4: archive ---------------------------------------------------------------------------------------------------
select is(ops.archive_year(pg_temp.u(3), (select id from y))->>'code', 'FORBIDDEN', 'a student cannot archive');
select is(ops.archive_year(pg_temp.u(2), (select id from y))->>'code', 'FORBIDDEN', 'a senior admin cannot archive');
select is((select status from public.academic_years where id = (select id from y)), 'active', 'refused calls change nothing');
select is((ops.archive_year(pg_temp.u(1), (select id from y), 'req-1')->>'ok')::boolean, true, 'the Owner archives');
select is((select status from public.academic_years where id = (select id from y)), 'archived', 'year is archived');
select is((select archived_by from public.academic_years where id = (select id from y)), pg_temp.u(1), 'archived_by recorded');
create temp table run as select id from public.archive_runs where academic_year_id = (select id from y);
grant select on run to public;
select is((select state from public.archive_runs where id = (select id from run)), 'frozen', 'a frozen run exists');
select is((select count(*)::int from public.academic_year_member_snapshots where academic_year_id = (select id from y)), 4,
  'snapshot holds members plus Owner and senior admin');
select is((select was_member from public.academic_year_member_snapshots where academic_year_id = (select id from y) and user_id = pg_temp.u(1)),
  false, 'the Owner is recorded as not a member');
select ok((select 'archive.operate' = any (permissions) from public.academic_year_member_snapshots
            where academic_year_id = (select id from y) and user_id = pg_temp.u(2)), 'staff permissions are captured');
select is((select count(*)::int from public.audit_events where academic_year_id = (select id from y)
            and action in ('year.archived', 'archive.frozen')), 2, 'both audit events recorded');
select is(ops.archive_year(pg_temp.u(1), (select id from y))->>'code', 'ARCHIVE_READ_ONLY', 'cannot archive twice');
select throws_ok(format($$insert into public.notes (owner_id, academic_year_id, title) values (%L, %L, 'late')$$,
  pg_temp.u(3), (select id from y)), '55000', null, 'year-scoped tables are frozen');

-- Server-only ----------------------------------------------------------------------------------------------------
select ok(not has_table_privilege(r, 'public.' || t, 'SELECT') and not has_table_privilege(r, 'public.' || t, 'INSERT'),
          r || ' has no direct access to ' || t)
  from unnest(array['authenticated', 'service_role']) r,
       unnest(array['archive_runs', 'backup_runs', 'archive_manifests', 'backup_verifications', 'restore_tests',
                    'archive_retention', 'deletion_approvals']) t;
select ok(has_function_privilege('service_role', 'ops.archive_year(uuid,uuid,text)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'ops.archive_year(uuid,uuid,text)', 'EXECUTE'),
          'archive_year is server-only');

-- Inventory ------------------------------------------------------------------------------------------------------
select is((ops.archive_live_row_counts((select id from y))->>'notes')::int, 1, 'row counts include year tables');
select is((ops.archive_live_row_counts((select id from y))->>'file_versions')::int, 1, 'row counts include child tables');
select ok(not ops.archive_live_row_counts((select id from y)) ?| array['audit_events', 'archive_runs'],
  'growing bookkeeping tables are excluded');
select is(jsonb_array_length(ops.archive_list_drive_files((select id from y))), 1, 'one stored file version listed');

-- State machine and evidence --------------------------------------------------------------------------------------
select is(ops.archive_transition_run((select id from run), 'failed', 'backing_up'), false, 'compare-and-set loses quietly');
select throws_ok(format($$select ops.archive_transition_run(%L, 'frozen', 'verifying')$$, (select id from run)),
  '23514', null, 'steps cannot be skipped');
select is(ops.archive_transition_run((select id from run), 'frozen', 'backing_up'), true, 'frozen -> backing_up');
select throws_ok(format($$select ops.archive_insert_backup_run(%L::jsonb)$$, jsonb_build_object('id', pg_temp.i(3),
  'archive_run_id', (select id from run), 'attempt', 1, 'kind', 'database', 'state', 'completed', 'started_at', now())),
  '23514', null, 'a backup cannot be inserted as already completed');
select throws_ok(format($$select ops.archive_insert_backup_run(%L::jsonb)$$, jsonb_build_object('id', pg_temp.i(3),
  'archive_run_id', (select id from run), 'attempt', 7, 'kind', 'database', 'state', 'running', 'started_at', now())),
  '23514', null, 'attempt numbers cannot be skipped');
select ops.archive_insert_backup_run(jsonb_build_object('id', pg_temp.i(k.n), 'archive_run_id', (select id from run),
  'attempt', 1, 'kind', k.kind, 'state', 'running', 'started_at', now()))
  from (values (1, 'database'), (2, 'drive')) k(n, kind);
select throws_ok(format($$select ops.archive_update_backup_run(%L, '{"state":"completed"}')$$, pg_temp.i(1)),
  '55000', null, 'completing a backup needs a finish time');
select ops.archive_update_backup_run(pg_temp.i(1), '{"state":"completed","finished_at":"2027-01-01T00:00:00Z","location_ref":"x","row_counts":{"notes":1}}');
select throws_ok(format($$select ops.archive_transition_run(%L, 'backing_up', 'verifying')$$, (select id from run)),
  '23514', null, 'verifying needs both backups');
select ops.archive_update_backup_run(pg_temp.i(2), '{"state":"completed","finished_at":"2027-01-01T00:00:00Z","file_count":1,"total_bytes":10}');
select throws_ok(format($$select ops.archive_update_backup_run(%L, '{"state":"failed"}')$$, pg_temp.i(2)),
  '55000', null, 'a finished backup is evidence');
select ops.archive_save_manifest((select id from run), 1, '{"version":1,"entries":[]}');
select throws_ok($$update public.archive_manifests set manifest = '{}'$$, '55000', null, 'manifests are immutable');
select is(ops.archive_transition_run((select id from run), 'backing_up', 'verifying'), true, 'backing_up -> verifying');
select throws_ok(format($$select ops.archive_transition_run(%L, 'verifying', 'restore_testing')$$, (select id from run)),
  '23514', null, 'restore testing needs a passed verification');
select ops.archive_insert_verification(jsonb_build_object('id', pg_temp.i(10), 'archive_run_id', (select id from run),
  'attempt', 1, 'state', 'passed', 'checks', '[]'::jsonb, 'verified_at', '2000-01-01', 'verified_by', pg_temp.u(2)));
select ok((select verified_at > now() - interval '1 hour' from public.backup_verifications where id = pg_temp.i(10)),
  'the database clock stamps evidence, not the caller');
select throws_ok($$update public.backup_verifications set state = 'failed'$$, '55000', null, 'verifications are immutable');
select is(ops.archive_transition_run((select id from run), 'verifying', 'restore_testing'), true, 'verifying -> restore_testing');
select throws_ok(format($$select ops.archive_insert_verification(%L::jsonb)$$, jsonb_build_object('id', pg_temp.i(11),
  'archive_run_id', (select id from run), 'attempt', 1, 'state', 'passed', 'checks', '[]'::jsonb)),
  '23514', null, 'a pass cannot be recorded outside its step');
select ops.archive_insert_restore_test(jsonb_build_object('id', pg_temp.i(20), 'archive_run_id', (select id from run),
  'attempt', 1, 'state', 'passed', 'checks', '[]'::jsonb, 'evidence_sha256', repeat('a', 64), 'tested_by', pg_temp.u(2)));
select is(ops.archive_transition_run((select id from run), 'restore_testing', 'retention_pending'), true,
  'restore_testing -> retention_pending');

create temp table w as
  select greatest((select verified_at from public.backup_verifications where id = pg_temp.i(10)),
                  (select tested_at from public.restore_tests where id = pg_temp.i(20))) as s;
create function pg_temp.ret(p_run uuid, p_v uuid, p_t uuid, p_start timestamptz, p_end timestamptz) returns jsonb language sql as
$$ select jsonb_build_object('archive_run_id', p_run, 'verification_id', p_v, 'restore_test_id', p_t,
                             'started_at', p_start, 'expires_at', p_end, 'state', 'running') $$;
select throws_ok(format($$select ops.archive_insert_retention(%L::jsonb)$$,
  pg_temp.ret((select id from run), pg_temp.i(10), pg_temp.i(20), (select s from w), (select s + interval '1 month' from w))),
  '23514', null, 'a window shorter than two months is refused');
select ops.archive_insert_retention(pg_temp.ret((select id from run), pg_temp.i(10), pg_temp.i(20), (select s from w),
  (select ((s at time zone 'UTC') + interval '2 months') at time zone 'UTC' from w)));
select is(ops.archive_transition_run((select id from run), 'retention_pending', 'retention_running'), true, 'retention runs');
select throws_ok(format($$select ops.archive_transition_run(%L, 'retention_running', 'retention_expired')$$, (select id from run)),
  '23514', null, 'the window cannot end early');
select throws_ok(format($$select ops.archive_set_retention_state(%L, 'expired')$$, (select id from run)),
  '23514', null, 'nor can the label');
select throws_ok($$update public.archive_retention set expires_at = now()$$, '55000', null, 'the window is immutable');
create function pg_temp.del(p_id uuid, p_run uuid) returns jsonb language sql as
$$ select jsonb_build_object('id', p_id, 'archive_run_id', p_run, 'requested_by', pg_temp.u(2), 'requested_at', now(),
                             'scope_sha256', repeat('b', 64), 'state', 'requested') $$;
select throws_ok(format($$select ops.archive_insert_deletion(%L::jsonb)$$, pg_temp.del(pg_temp.i(30), (select id from run))),
  '23514', null, 'no deletion request while retention runs');

-- Elapsed retention -----------------------------------------------------------------------------------------------
alter table public.archive_retention disable trigger archive_retention_guard;
update public.archive_retention set started_at = now() - interval '3 months', expires_at = now() - interval '1 day';
alter table public.archive_retention enable trigger archive_retention_guard;
select is(ops.archive_transition_run((select id from run), 'retention_running', 'retention_expired'), true, 'window elapsed');
select ops.archive_set_retention_state((select id from run), 'expired');
select ops.archive_insert_deletion(pg_temp.del(pg_temp.i(30), (select id from run)));
select throws_ok(format($$select ops.archive_insert_deletion(%L::jsonb)$$, pg_temp.del(pg_temp.i(31), (select id from run))),
  '23505', null, 'one open request per run');
create function pg_temp.approve(p_by uuid, p_days integer) returns jsonb language sql as
$$ select jsonb_build_object('state', 'approved', 'approved_by', p_by, 'approved_at', now(), 'approval_reauth_at', now(),
     'approval_confirmation_sha256', repeat('c', 64), 'approval_request_id', 'req-2',
     'approval_valid_until', now() + make_interval(days => p_days)) $$;
select throws_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(30), pg_temp.approve(pg_temp.u(1), 7)),
  '23514', null, 'approval requires the run to be in deletion_approved');
select ops.archive_update_deletion(pg_temp.i(30), '{"state":"cancelled"}');
select throws_ok(format($$select ops.archive_transition_run(%L, 'retention_expired', 'deletion_approved')$$, (select id from run)),
  '23514', null, 'deletion_approved needs an open request');
select ops.archive_insert_deletion(pg_temp.del(pg_temp.i(32), (select id from run)));
select is(ops.archive_transition_run((select id from run), 'retention_expired', 'deletion_approved'), true, 'approval step');
select throws_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(32), pg_temp.approve(pg_temp.u(2), 7)),
  '23514', null, 'a senior admin cannot approve');
select throws_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(32), pg_temp.approve(pg_temp.u(1), 30)),
  '23514', null, 'an approval cannot last 30 days');
select throws_ok(format($$select ops.archive_transition_run(%L, 'deletion_approved', 'deleted')$$, (select id from run)),
  '23514', null, 'deleted needs an executed approval');
select throws_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(32),
  jsonb_build_object('state', 'executed', 'executed_at', now(), 'executed_by', pg_temp.u(1))),
  '23514', null, 'a request cannot jump straight to executed');
select ops.archive_update_deletion(pg_temp.i(32), pg_temp.approve(pg_temp.u(1), 7));
select throws_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(32),
  jsonb_build_object('state', 'executed', 'executed_at', now(), 'executed_by', pg_temp.u(2))),
  '23514', null, 'only the Owner executes');
select lives_ok(format($$select ops.archive_update_deletion(%L, %L::jsonb)$$, pg_temp.i(32),
  jsonb_build_object('state', 'executed', 'executed_at', now(), 'executed_by', pg_temp.u(1))), 'Owner executes');
select ok((select executed_at > now() - interval '1 hour' and executed_at >= approved_at from public.deletion_approvals where id = pg_temp.i(32)),
  'execution time is the database clock, not the caller''s');
select is(ops.archive_transition_run((select id from run), 'deletion_approved', 'deleted'), true, 'run ends as deleted');
select throws_ok($$delete from public.archive_runs$$, '55000', null, 'run records are never deleted');
select throws_ok($$delete from public.deletion_approvals$$, '55000', null, 'approval records are never deleted');

-- A later failure puts retention on hold (D-033) ------------------------------------------------------------------
select ops.activate_year(pg_temp.u(1), (select id from y2));
select ops.archive_year(pg_temp.u(1), (select id from y2));
create temp table run2 as select id from public.archive_runs where academic_year_id = (select id from y2);
select ops.archive_transition_run((select id from run2), 'frozen', 'backing_up');
select ops.archive_insert_backup_run(jsonb_build_object('id', pg_temp.i(k.n), 'archive_run_id', (select id from run2),
  'attempt', 1, 'kind', k.kind, 'state', 'running', 'started_at', now()))
  from (values (41, 'database'), (42, 'drive')) k(n, kind);
select ops.archive_update_backup_run(pg_temp.i(n), '{"state":"completed","finished_at":"2027-01-01T00:00:00Z"}') from unnest(array[41, 42]) n;
select ops.archive_transition_run((select id from run2), 'backing_up', 'verifying');
select ops.archive_insert_verification(jsonb_build_object('id', pg_temp.i(50), 'archive_run_id', (select id from run2),
  'attempt', 1, 'state', 'passed', 'checks', '[]'::jsonb));
select ops.archive_transition_run((select id from run2), 'verifying', 'restore_testing');
select ops.archive_insert_restore_test(jsonb_build_object('id', pg_temp.i(60), 'archive_run_id', (select id from run2),
  'attempt', 1, 'state', 'passed', 'checks', '[]'::jsonb, 'evidence_sha256', repeat('a', 64)));
select ops.archive_transition_run((select id from run2), 'restore_testing', 'retention_pending');
select ops.archive_insert_retention(pg_temp.ret((select id from run2), pg_temp.i(50), pg_temp.i(60), s,
  ((s at time zone 'UTC') + interval '2 months') at time zone 'UTC'))
  from (select greatest((select verified_at from public.backup_verifications where id = pg_temp.i(50)),
                        (select tested_at from public.restore_tests where id = pg_temp.i(60))) as s) x;
select ops.archive_transition_run((select id from run2), 'retention_pending', 'retention_running');
select ops.archive_insert_verification(jsonb_build_object('id', pg_temp.i(51), 'archive_run_id', (select id from run2),
  'attempt', 1, 'state', 'failed', 'checks', '[]'::jsonb));
select is((select state from public.archive_retention where archive_run_id = (select id from run2)), 'held',
  'a failed re-check holds retention');
alter table public.archive_retention disable trigger archive_retention_guard;
update public.archive_retention set started_at = now() - interval '3 months', expires_at = now() - interval '1 day'
  where archive_run_id = (select id from run2);
alter table public.archive_retention enable trigger archive_retention_guard;
select throws_ok(format($$select ops.archive_transition_run(%L, 'retention_running', 'retention_expired')$$, (select id from run2)),
  '23514', null, 'a held run never becomes eligible for deletion');

-- Review findings: a closed window and stale evidence never lead to deletion --------------------------------------------
create function pg_temp.to_pending(p_run uuid, p_base integer) returns void language plpgsql as $f$
begin
  perform ops.archive_transition_run(p_run, 'frozen', 'backing_up');
  perform ops.archive_insert_backup_run(jsonb_build_object('id', pg_temp.i(p_base + k), 'archive_run_id', p_run, 'attempt', 1,
    'kind', case k when 1 then 'database' else 'drive' end, 'state', 'running', 'started_at', now())) from generate_series(1, 2) k;
  perform ops.archive_update_backup_run(pg_temp.i(p_base + k), '{"state":"completed","finished_at":"2027-01-01T00:00:00Z"}') from generate_series(1, 2) k;
  perform ops.archive_transition_run(p_run, 'backing_up', 'verifying');
  perform ops.archive_insert_verification(jsonb_build_object('id', pg_temp.i(p_base + 3), 'archive_run_id', p_run, 'attempt', 1,
    'state', 'passed', 'checks', '[]'::jsonb));
  perform ops.archive_transition_run(p_run, 'verifying', 'restore_testing');
  perform ops.archive_insert_restore_test(jsonb_build_object('id', pg_temp.i(p_base + 4), 'archive_run_id', p_run, 'attempt', 1,
    'state', 'passed', 'checks', '[]'::jsonb, 'evidence_sha256', repeat('a', 64)));
  perform ops.archive_transition_run(p_run, 'restore_testing', 'retention_pending');
end $f$;
select ops.create_year(pg_temp.u(1), '2028-29', '2028-06-01', '2029-03-31');
select ops.activate_year(pg_temp.u(1), (select id from public.academic_years where label = '2028-29'));
select ops.archive_year(pg_temp.u(1), (select id from public.academic_years where label = '2028-29'));
create temp table run3 as select id from public.archive_runs where academic_year_id = (select id from public.academic_years where label = '2028-29');
select pg_temp.to_pending((select id from run3), 70);
select ops.archive_insert_retention(pg_temp.ret((select id from run3), pg_temp.i(73), pg_temp.i(74), s,
  ((s at time zone 'UTC') + interval '2 months') at time zone 'UTC'))
  from (select greatest((select verified_at from public.backup_verifications where id = pg_temp.i(73)),
                        (select tested_at from public.restore_tests where id = pg_temp.i(74))) as s) x;
select ops.archive_transition_run((select id from run3), 'retention_pending', 'retention_running');
select ops.archive_set_retention_state((select id from run3), 'closed');
alter table public.archive_retention disable trigger archive_retention_guard;
update public.archive_retention set started_at = now() - interval '3 months', expires_at = now() - interval '1 day'
  where archive_run_id = (select id from run3);
alter table public.archive_retention enable trigger archive_retention_guard;
select throws_ok(format($$select ops.archive_transition_run(%L, 'retention_running', 'retention_expired')$$, (select id from run3)),
  '23514', null, 'a closed window never becomes eligible for deletion');

select ops.create_year(pg_temp.u(1), '2029-30', '2029-06-01', '2030-03-31');
select ops.activate_year(pg_temp.u(1), (select id from public.academic_years where label = '2029-30'));
select ops.archive_year(pg_temp.u(1), (select id from public.academic_years where label = '2029-30'));
create temp table run4 as select id from public.archive_runs where academic_year_id = (select id from public.academic_years where label = '2029-30');
select pg_temp.to_pending((select id from run4), 80);
select ops.archive_insert_restore_test(jsonb_build_object('id', pg_temp.i(85), 'archive_run_id', (select id from run4), 'attempt', 1,
  'state', 'failed', 'checks', '[]'::jsonb, 'evidence_sha256', repeat('a', 64)));
select throws_ok(format($$select ops.archive_insert_retention(%L::jsonb)$$,
  pg_temp.ret((select id from run4), pg_temp.i(83), pg_temp.i(84),
    greatest((select verified_at from public.backup_verifications where id = pg_temp.i(83)),
             (select tested_at from public.restore_tests where id = pg_temp.i(84))),
    greatest((select verified_at from public.backup_verifications where id = pg_temp.i(83)),
             (select tested_at from public.restore_tests where id = pg_temp.i(84))) + interval '70 days')),
  '23514', null, 'retention cannot cite evidence that a later failed check has superseded');

-- (4 runs from here)
select is(jsonb_array_length(ops.archive_list_runs(10)), 4, 'all runs listed');
select is(jsonb_array_length(ops.archive_list_runs(10, null, null, 'deleted')), 1, 'state filter works');

select * from finish();
rollback;
