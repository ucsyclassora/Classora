-- 017 — notes (migrations 0019 + 0022): owner / recipient / class visibility, no admin path, member and pending
-- boundaries, forbidden columns, attachment guard, file-reference reads (notes + learning), archived read-only.
-- Users: 1 owner (NOT a year member); 2,3,4 members; 5 pending; 6 approved, never a member.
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
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(2, 4) i;
insert into public.files (id, owner_id, purpose, display_name, visibility) values
  (pg_temp.i(900), pg_temp.u(2), 'note_attachment', 'mine-shared.pdf', 'shared'),
  (pg_temp.i(901), pg_temp.u(2), 'note_attachment', 'mine-private.pdf', 'private'),
  (pg_temp.i(902), pg_temp.u(3), 'note_attachment', 'theirs.pdf', 'private'),
  (pg_temp.i(903), pg_temp.u(2), 'submission', 'wrong-purpose.pdf', 'private'),
  (pg_temp.i(904), pg_temp.u(3), 'note_attachment', 'recipients-own.pdf', 'shared');

-- Authoring ------------------------------------------------------------------------------------------------------
select pg_temp.login(2);
set local role authenticated;
select lives_ok(format($$insert into public.notes (id, academic_year_id, title, body) values (%L, %L, 'private one', 'secret')$$,
  pg_temp.i(1), (select id from y)), 'member creates a private note');
select lives_ok(format($$insert into public.notes (id, academic_year_id, title, visibility) values (%L, %L, 'shared one', 'shared')$$,
  pg_temp.i(2), (select id from y)), 'member creates a shared note');
select lives_ok(format($$insert into public.notes (id, academic_year_id, title, visibility) values (%L, %L, 'class one', 'class')$$,
  pg_temp.i(3), (select id from y)), 'member creates a class note');
select is((select owner_id from public.notes where id = pg_temp.i(1)), pg_temp.u(2), 'owner comes from the session');
select throws_ok(format($$insert into public.notes (academic_year_id, owner_id, title) values (%L, %L, 'x')$$,
  (select id from y), pg_temp.u(3)), '42501', null, 'owner_id cannot be supplied');
select throws_ok(format($$update public.notes set owner_id = %L where id = %L$$, pg_temp.u(3), pg_temp.i(1)),
  '42501', null, 'owner_id cannot be changed');
select throws_ok(format($$delete from public.notes where id = %L$$, pg_temp.i(1)), '42501', null, 'no hard delete');

select is(public.notes_save(pg_temp.i(2), 'shared one', 'hello', 'shared', false, array[pg_temp.u(3)]), true,
  'owner shares with a current member');
select throws_ok(format($$select public.notes_save(%L, 't', '', 'shared', false, array[%L]::uuid[])$$,
  pg_temp.i(2), pg_temp.u(6)), '42501', null, 'a non-member cannot be a recipient');
select throws_ok(format($$select public.notes_save(%L, 't', '', 'shared', false, array[%L]::uuid[])$$,
  pg_temp.i(2), pg_temp.u(2)), '42501', null, 'the owner is not a recipient');
select is((select title from public.notes where id = pg_temp.i(2)), 'shared one', 'a rejected save changes nothing');
select is((select count(*)::int from public.note_shares where note_id = pg_temp.i(2)), 1, 'owner sees the recipient list');
select is((select count(*)::int from public.notes_share_candidates((select id from y))), 3, 'picker lists current members');

-- Visibility -----------------------------------------------------------------------------------------------------
select pg_temp.login(3);
select is((select count(*)::int from public.notes), 2, 'recipient sees the shared and class notes, not the private one');
select is((select count(*)::int from public.note_shares), 1, 'recipient sees their own share row');
select is(public.notes_save(pg_temp.i(2), 'hacked', '', 'class', false, '{}'), false, 'recipient cannot save the note');
update public.notes set title = 'hacked' where id = pg_temp.i(2);
select is((select title from public.notes where id = pg_temp.i(2)), 'shared one', 'recipient update changes nothing');
select throws_ok(format($$insert into public.note_shares (note_id, user_id, academic_year_id) values (%L, %L, %L)$$,
  pg_temp.i(2), pg_temp.u(4), (select id from y)), '42501', null, 'recipient cannot re-share');
select pg_temp.login(4);
select is((select count(*)::int from public.notes), 1, 'another member sees only the class note');
select is((select count(*)::int from public.note_shares), 0, 'and no share rows');
select pg_temp.login(1);
select is((select count(*)::int from public.notes), 0, 'the Owner has no path to notes (not a member; D-016)');
select pg_temp.login(5);
select is((select count(*)::int from public.notes), 0, 'pending account sees nothing');
select is((select count(*)::int from public.notes_share_candidates((select id from y))), 0, 'pending gets no directory');
select pg_temp.login(6);
select is((select count(*)::int from public.notes), 0, 'non-member sees nothing');
select is((select count(*)::int from public.notes_share_candidates((select id from y))), 0, 'non-member gets no directory');
select throws_ok(format($$insert into public.notes (academic_year_id, title) values (%L, 'x')$$, (select id from y)),
  '42501', null, 'non-member cannot create a note');

-- Attachments ----------------------------------------------------------------------------------------------------
select pg_temp.login(2);
select lives_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(2), (select id from y), pg_temp.i(900)), 'owner attaches an own shared file');
select lives_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(1), (select id from y), pg_temp.i(901)), 'a private note takes a private file');
select throws_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(2), (select id from y), pg_temp.i(901)), '23514', null, 'a shared note never takes a private file');
select throws_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(2), (select id from y), pg_temp.i(902)), '23514', null, 'somebody else''s file cannot be referenced');
select throws_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(1), (select id from y), pg_temp.i(903)), '23514', null, 'wrong purpose is rejected');
select pg_temp.login(3);
select is((select count(*)::int from public.note_attachments), 1, 'recipient sees the attachment of the shared note only');
select throws_ok(format($$insert into public.note_attachments (note_id, academic_year_id, file_id) values (%L, %L, %L)$$,
  pg_temp.i(2), (select id from y), pg_temp.i(904)), '42501', null, 'recipient cannot attach, even an own valid file');
select throws_ok('select ops.notes_file_readable(gen_random_uuid(), gen_random_uuid())', '42501', null,
  'the reference check is server-only');
reset role;
select is(ops.notes_file_readable(pg_temp.u(3), pg_temp.i(900)), true, 'recipient reads the file through the note');
select is(ops.notes_file_readable(pg_temp.u(4), pg_temp.i(900)), false, 'a non-recipient does not');
select is(ops.notes_file_readable(pg_temp.u(1), pg_temp.i(900)), false, 'nor does the Owner');
select is(ops.notes_file_readable(pg_temp.u(3), pg_temp.i(901)), false, 'a private note grants nothing');

-- Revocation is immediate.
select pg_temp.login(2);
set local role authenticated;
select public.notes_save(pg_temp.i(2), 'shared one', 'hello', 'private', false, '{}');
select is((select count(*)::int from public.note_shares where note_id = pg_temp.i(2)), 0, 'leaving shared drops recipients');
reset role;
select is(ops.notes_file_readable(pg_temp.u(3), pg_temp.i(900)), false, 'and the file reference');

-- Detach + delete
set local role authenticated;
select lives_ok($$update public.note_attachments set removed_at = now() where file_id = '20000000-0000-4000-8000-000000000901'$$,
  'owner removes an attachment');
select is(public.notes_save(pg_temp.i(3), 'class one', '', 'class', true, '{}'), true, 'owner soft-deletes');
select pg_temp.login(3);
select is((select count(*)::int from public.notes where id = pg_temp.i(3)), 0, 'a deleted class note disappears for others');

-- Learning file references (0022) ----------------------------------------------------------------------------------
reset role;
insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
select (select id from y), s.id, m.id, m.user_id, pg_temp.u(1)
  from public.academic_year_memberships m cross join public.subjects s where m.user_id = pg_temp.u(3);
insert into public.files (id, owner_id, purpose, display_name, visibility) values
  (pg_temp.i(910), pg_temp.u(1), 'lesson_resource', 'lesson.pdf', 'shared'),
  (pg_temp.i(911), pg_temp.u(2), 'library', 'someone-private.pdf', 'private');
insert into public.lessons (id, academic_year_id, subject_id, title, status, published_at, created_by)
select pg_temp.i(50), (select id from y), s.id, 'L', 'published', now(), pg_temp.u(1) from public.subjects s;
insert into public.lesson_resources (lesson_id, position, academic_year_id, kind, file_id, title) values
  (pg_temp.i(50), 0, (select id from y), 'file', pg_temp.i(910), 'ok'),
  (pg_temp.i(50), 1, (select id from y), 'file', pg_temp.i(911), 'smuggled');
select is(ops.learning_file_readable(pg_temp.u(3), 'lesson_resource', pg_temp.i(910)), true, 'enrolled student reads a lesson file');
select is(ops.learning_file_readable(pg_temp.u(4), 'lesson_resource', pg_temp.i(910)), false, 'not enrolled: no');
select is(ops.learning_file_readable(pg_temp.u(1), 'lesson_resource', pg_temp.i(911)), false,
  'a reference never opens somebody else''s private file');
select is(ops.learning_file_readable(pg_temp.u(3), 'assignment_resource', pg_temp.i(910)), false, 'no assignment file storage: closed');

-- Archived year: readable, frozen -----------------------------------------------------------------------------------
alter table public.academic_years disable trigger academic_years_a_guard;
update public.academic_years set status = 'archived', archived_at = now(), archived_by = pg_temp.u(1) where id = (select id from y);
alter table public.academic_years enable trigger academic_years_a_guard;
select pg_temp.login(2);
set local role authenticated;
select is((select count(*)::int from public.notes where deleted_at is null), 2, 'owner still reads notes of an archived year');
select is(public.notes_save(pg_temp.i(1), 'x', '', 'private', false, '{}'), false, 'but cannot save them');
select throws_ok(format($$insert into public.notes (academic_year_id, title) values (%L, 'late')$$, (select id from y)),
  '55000', null, 'no new note in an archived year');

select * from finish();
rollback;
