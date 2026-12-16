-- 009 — announcements (migration 0011): who can write, who can read, year freeze. NOT YET EXECUTED (needs `npm run db:reset && npm run db:test`).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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

-- 1 owner, 2 senior admin (announcements.manage by default), 3 member, 4 member enrolled in the subject, 5 approved but no membership, 6 pending
select pg_temp.mkuser(i) from generate_series(1, 6) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 5) i;
select ops.change_role(pg_temp.u(1), pg_temp.u(2), 'senior_admin');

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
from public.academic_year_memberships m where m.user_id = pg_temp.u(4);

-- Writes ---------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body) values (%L, %L, 'Welcome', 'Hello class')$$, (select id from y), pg_temp.u(2)),
  'a holder of announcements.manage posts a class announcement');
select lives_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body, audience, subject_id, pinned) values (%L, %L, 'Math only', 'Quiz', 'subject', %L, true)$$, (select id from y), pg_temp.u(2), (select id from s)),
  'a subject-audience announcement is accepted');
select lives_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body, publish_at) values (%L, %L, 'Later', 'Not yet', now() + interval '3 days')$$, (select id from y), pg_temp.u(2)),
  'a scheduled announcement is accepted');
select throws_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body) values (%L, %L, 'Forged', 'x')$$, (select id from y), pg_temp.u(3)),
  '42501', null, 'author_id must be the caller');
select throws_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body, audience) values (%L, %L, 'Bad', 'x', 'subject')$$, (select id from y), pg_temp.u(2)),
  '23514', null, 'a subject audience needs a subject');
select throws_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body, expires_at) values (%L, %L, 'Bad', 'x', now() - interval '1 day')$$, (select id from y), pg_temp.u(2)),
  '23514', null, 'expiry must be after publish time');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(format($$insert into public.announcements (academic_year_id, author_id, title, body) values (%L, %L, 'Nope', 'x')$$, (select id from y), pg_temp.u(3)),
  '42501', null, 'a plain member cannot post');
-- Reads: member 3 (not enrolled) sees only the published class announcement.
select is((select count(*)::int from public.announcements), 1, 'member sees published class announcements only (no scheduled, no other-subject)');
update public.announcements set title = 'Hacked';
delete from public.announcements;
reset role;
select is((select count(*)::int from public.announcements where title = 'Hacked'), 0, 'a member cannot update announcements');
select is((select count(*)::int from public.announcements), 3, 'a member cannot delete announcements');

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.announcements), 2, 'an enrolled member also sees the subject announcement');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.announcements), 0, 'an approved account without membership sees nothing');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(6)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.announcements), 0, 'a pending account sees nothing');
reset role;

-- Managers see scheduled items too, and can edit/delete while the year is active.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.announcements), 3, 'a manager sees scheduled and subject announcements');
select lives_ok($$update public.announcements set pinned = true where title = 'Welcome'$$, 'a manager edits');
select is((select count(*)::int from public.announcements where title = 'Welcome' and pinned), 1, 'the edit applied');
reset role;
select is((select count(*)::int from public.announcements where updated_at >= created_at), 3, 'updated_at is maintained');

-- (Year-freeze behaviour of announcements is the shared trigger private.block_if_year_archived, covered once archiving exists: ops.archive_year is not built yet.)

select * from finish();
rollback;
