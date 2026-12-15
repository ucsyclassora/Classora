-- 012 — chat (migration 0014): provisioning, atomic find-or-create, idempotent send, ordering, edit/delete, monotonic read state,
-- window-aware read access, forbidden columns, server-only writes. NOT YET EXECUTED (needs `tools/local-db-verify.sh` on a real Postgres).
-- Not covered here: the archived-year read window (D-028) — there is no archive ops function yet; add it with the archive module.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n integer) returns uuid language sql as
$$ select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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

-- 1 owner (no membership), 2/3/4/5 members, 6 pending, 7 approved but never a member.
-- 2 and 4 are enrolled in Math; 3 is not; 5's membership ends before any message is read.
select pg_temp.mkuser(i) from generate_series(1, 7) i;
-- Since migration 0021 an attachment must point at a real file.
insert into public.files (id, owner_id, purpose, display_name, visibility) values
  (pg_temp.m(900), pg_temp.u(2), 'message_attachment', 'a.pdf', 'private'),
  (pg_temp.m(901), pg_temp.u(3), 'message_attachment', 'b.pdf', 'private');
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 5) i;
select ops.set_account_status(pg_temp.u(1), pg_temp.u(7), 'approved');

select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(2, 5) i;

insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
create temp table s as select id from public.subjects where name = 'Math';
grant select on s to public;
insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
select (select id from y), (select id from s), m.id, m.user_id, pg_temp.u(1)
from public.academic_year_memberships m where m.user_id in (pg_temp.u(2), pg_temp.u(4));

-- Provisioning happened through the triggers (activation, then subject creation).
select is((select count(*)::int from public.conversations where type = 'class' and academic_year_id = (select id from y)), 1,
  'activating a year provisions its class conversation');
select is((select count(*)::int from public.conversations where type = 'subject' and subject_id = (select id from s)), 1,
  'creating a subject in an active year provisions its conversation');
select is((select ops.provision_year_conversations((select id from y))), 0, 'provisioning again creates nothing (idempotent)');
create temp table c as select id from public.conversations where type = 'class';
create temp table sc as select id from public.conversations where type = 'subject';
grant select on c, sc to public;

-- Server side (service role) ---------------------------------------------------------------------------------------
set local role service_role;
select is((ops.find_or_create_conversation(gen_random_uuid(), 'private', (select id from y), null, pg_temp.u(2), pg_temp.u(3))->>'created')::boolean,
  true, 'first private conversation between 2 and 3 is created');
select is((ops.find_or_create_conversation(gen_random_uuid(), 'private', (select id from y), null, pg_temp.u(2), pg_temp.u(3))->>'created')::boolean,
  false, 'the same pair returns the existing conversation');
select throws_ok(format($$select ops.find_or_create_conversation(gen_random_uuid(), 'private', %L, null, %L, %L)$$, (select id from y), pg_temp.u(3), pg_temp.u(2)),
  '23514', null, 'user_low must sort before user_high (one canonical row per pair)');
select throws_ok(format($$select ops.find_or_create_conversation(gen_random_uuid(), 'class', %L, %L, null, null)$$, (select id from y), (select id from s)),
  '23514', null, 'a class conversation cannot carry a subject');
reset role;
create temp table p as select id from public.conversations where type = 'private';
grant select on p to public;

set local role service_role;
select is((ops.insert_message(pg_temp.m(1), (select id from p), pg_temp.u(2), 'a1', 'fp-a', 'hello', array[pg_temp.m(900)], now())->>'created')::boolean,
  true, 'first send creates the message');
select is((ops.insert_message(pg_temp.m(99), (select id from p), pg_temp.u(2), 'a1', 'fp-a', 'hello', array[pg_temp.m(900)], now())->'message'->>'id'),
  pg_temp.m(1)::text, 'a retry with the same client id returns the stored message');
select is((ops.insert_message(pg_temp.m(98), (select id from p), pg_temp.u(2), 'a1', 'fp-a', 'hello', array[pg_temp.m(900)], now())->>'created')::boolean,
  false, 'the retry is reported as not created');
select is((ops.insert_message(pg_temp.m(2), (select id from p), pg_temp.u(3), 'b1', 'fp-b', 'hi back', '{}', now())->'message'->>'seq')::int,
  2, 'seq increases per conversation');
select ops.insert_message(pg_temp.m(3), (select id from c), pg_temp.u(3), 'c1', 'fp-c', 'class hello', '{}', now());
select ops.insert_message(pg_temp.m(4), (select id from c), pg_temp.u(3), 'd1', 'fp-d', 'to be removed', array[pg_temp.m(901)], now());
select ops.insert_message(pg_temp.m(5), (select id from sc), pg_temp.u(4), 's1', 'fp-s', 'math talk', '{}', now());
-- A caller-supplied timestamp in the past still gets a strictly increasing created_at (ordering guarantee).
select ok((ops.insert_message(pg_temp.m(6), (select id from p), pg_temp.u(2), 'a2', 'fp-a2', 'later', '{}', now() - interval '1 hour')->'message'->>'created_at')::timestamptz
          > (ops.get_message(pg_temp.m(2))->>'created_at')::timestamptz,
  'created_at never goes backwards inside a conversation');
select throws_ok(format($$select ops.insert_message(gen_random_uuid(), %L, %L, 'x', 'fp', 'orphan', '{}', now())$$, gen_random_uuid(), pg_temp.u(2)),
  'P0002', null, 'sending into an unknown conversation fails');

select is((ops.edit_message(pg_temp.m(2), 'hi back (edited)', now())->>'body'), 'hi back (edited)', 'edit replaces the body');
select is((ops.soft_delete_message(pg_temp.m(4), now(), pg_temp.u(3))->>'body'), '[deleted]', 'delete turns the body into a tombstone');
select is((ops.soft_delete_message(pg_temp.m(4), now(), pg_temp.u(1))->>'deleted_by'), pg_temp.u(3)::text, 'a second delete changes nothing (idempotent)');
select is(ops.edit_message(pg_temp.m(4), 'revive', now()), null, 'a deleted message cannot be edited');
select is(jsonb_array_length(ops.get_message(pg_temp.m(4))->'attachment_file_ids'), 0, 'a deleted message keeps no attachment link');

select is((ops.get_message(pg_temp.m(1))->>'body'), 'hello', 'ops.get_message returns the stored row');
select is(ops.get_message(pg_temp.m(777)), null, 'ops.get_message returns null for an unknown id');
select is((ops.get_conversation((select id from p))->>'type'), 'private', 'ops.get_conversation returns the conversation');
select is((ops.find_message_by_client_id((select id from p), pg_temp.u(3), 'b1')->>'id'), pg_temp.m(2)::text, 'a message is found by its client id');
select is(jsonb_array_length(ops.find_messages_by_attachment(pg_temp.m(900))), 1, 'a live attachment is found through its message');
select is(jsonb_array_length(ops.find_messages_by_attachment(pg_temp.m(901))), 0, 'a deleted message no longer references its attachment');

select is((ops.advance_read_state((select id from p), pg_temp.u(3), pg_temp.m(6), now())->>'last_read_message_id'), pg_temp.m(6)::text,
  'the read pointer advances');
select is((ops.advance_read_state((select id from p), pg_temp.u(3), pg_temp.m(1), now())->>'last_read_message_id'), pg_temp.m(6)::text,
  'the read pointer never moves backwards');
select throws_ok(format($$select ops.advance_read_state(%L, %L, %L, now())$$, (select id from c), pg_temp.u(3), pg_temp.m(1)),
  '23503', null, 'a message from another conversation cannot move the pointer');
reset role;

select is((select count(*)::int from public.message_revisions where message_id = pg_temp.m(2)), 1, 'the previous body is kept as a server-only revision');

-- Member 5 leaves the class: from now on nothing in this year is readable for them.
select ops.end_membership(pg_temp.u(1), (select id from public.academic_year_memberships where user_id = pg_temp.u(5)), 'left');

-- Reads (RLS) --------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations), 3, 'member 2 sees class, enrolled subject and own private conversation');
select is((select count(*)::int from public.messages), 6, 'member 2 reads private (3) + class (2, incl. the tombstone) + enrolled subject (1) messages');
select is((select body from public.messages where id = pg_temp.m(4)), '[deleted]', 'a deleted message is visible only as a tombstone');
select is((select count(*)::int from public.message_attachments), 1, 'member 2 sees the attachment link of a live message');
select throws_ok($$select payload_fingerprint from public.messages$$, '42501', null, 'the payload fingerprint is not readable');
select throws_ok(format($$insert into public.messages (id, conversation_id, academic_year_id, sender_id, client_message_id, payload_fingerprint, body, seq, created_at) values (gen_random_uuid(), %L, %L, %L, 'x', 'fp', 'spoof', 99, now())$$,
  (select id from p), (select id from y), pg_temp.u(2)), '42501', null, 'clients cannot insert messages');
select throws_ok($$update public.messages set body = 'tampered'$$, '42501', null, 'clients cannot update messages');
select throws_ok($$delete from public.messages$$, '42501', null, 'clients cannot delete messages');
select throws_ok($$insert into public.conversations (type, academic_year_id) values ('class', (select id from y))$$, '42501', null, 'clients cannot create conversations');
select throws_ok($$select * from public.conversation_counters$$, '42501', null, 'the sequence counters are server-only');
select throws_ok($$select * from public.message_revisions$$, '42501', null, 'edit history is server-only');
select throws_ok($$select ops.insert_message(gen_random_uuid(), (select id from c), auth.uid(), 'z', 'fp', 'x', '{}', now())$$, '42501', null,
  'clients cannot execute ops.insert_message');
select throws_ok($$select ops.get_message(gen_random_uuid())$$, '42501', null, 'clients cannot execute the ops lookups either');
select is((select count(*)::int from public.conversation_user_state), 0, 'member 2 has no read pointer of their own yet');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations), 2, 'member 3 (not enrolled in Math) sees class and private only');
select is((select count(*)::int from public.messages where conversation_id = (select id from sc)), 0, 'member 3 cannot read the subject conversation');
select is((select count(*)::int from public.conversation_user_state), 1, 'member 3 sees their own read pointer');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations), 2, 'member 4 sees class and the enrolled subject conversation');
select is((select count(*)::int from public.messages where conversation_id = (select id from p)), 0, 'another member cannot read a private conversation');
select is((select count(*)::int from public.message_attachments), 0, 'attachment links follow message visibility');
select is((select count(*)::int from public.conversation_user_state), 0, 'member 4 cannot see another user''s read pointer');
reset role;

-- Owner has no administrative read path; ended members, non-members and pending accounts read nothing.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations) + (select count(*)::int from public.messages), 0, 'the Owner is not a participant and reads nothing');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations) + (select count(*)::int from public.messages), 0, 'a member whose membership ended reads nothing in an active year');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(7)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations) + (select count(*)::int from public.messages), 0, 'an approved non-member reads nothing');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(6)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.conversations) + (select count(*)::int from public.messages), 0, 'a pending account reads nothing');
reset role;

select * from finish();
rollback;
