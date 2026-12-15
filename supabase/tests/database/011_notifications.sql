-- 011 — notifications (migration 0013): owner-only reads, read_at-only updates, server-only inserts, idempotent ops insert.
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

-- 1 owner, 2-3 approved members, 4 pending
select pg_temp.mkuser(i) from generate_series(1, 4) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 3) i;

-- Server side (service role) creates notifications through the ops function.
set local role service_role;
select is(ops.insert_notification(gen_random_uuid(), pg_temp.u(2), 'announcement', null, null,
  '{"title":"t","body":"b"}'::jsonb, 'ann:1', now()), true, 'first insert creates the row');
select is(ops.insert_notification(gen_random_uuid(), pg_temp.u(2), 'announcement', null, null,
  '{"title":"t","body":"b"}'::jsonb, 'ann:1', now()), false, 'same (recipient, dedupe_key) is a no-op');
select is(ops.insert_notification(gen_random_uuid(), pg_temp.u(3), 'announcement', null, null,
  '{"title":"t","body":"b"}'::jsonb, 'ann:1', now()), true, 'the same dedupe key for another recipient is allowed');
select throws_ok(format($$select ops.insert_notification(gen_random_uuid(), %L, 'announcement', null, null, jsonb_build_object('x', repeat('y', 3000)), 'big', now())$$, pg_temp.u(2)),
  '23514', null, 'oversize payload is rejected');
select throws_ok(format($$select ops.insert_notification(gen_random_uuid(), %L, 'not.a.type', null, null, '{}'::jsonb, 'bad', now())$$, pg_temp.u(2)),
  '23514', null, 'unknown notification type is rejected');
reset role;

-- A member sees only their own, cannot insert, cannot call the ops function, and may only change read_at.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.notifications), 1, 'a member reads only their own notifications');
select throws_ok(format($$insert into public.notifications (recipient_id, type, dedupe_key) values (%L, 'announcement', 'spoof')$$, pg_temp.u(2)),
  '42501', null, 'clients cannot insert notifications');
select throws_ok($$select ops.insert_notification(gen_random_uuid(), auth.uid(), 'announcement', null, null, '{}'::jsonb, 'x', now())$$,
  '42501', null, 'clients cannot execute ops.insert_notification');
select throws_ok($$update public.notifications set type = 'event.created'$$, '42501', null, 'only read_at is updatable');
select lives_ok($$update public.notifications set read_at = now()$$, 'the owner marks their notification read');
select is((select count(*)::int from public.notifications where read_at is not null), 1, 'read_at was set');
select lives_ok(format($$insert into public.notification_preferences (user_id, category, channel, enabled) values (%L, 'announcement', 'in_app', false)$$, pg_temp.u(2)),
  'a member stores their own preference');
select throws_ok(format($$insert into public.notification_preferences (user_id, category, channel, enabled) values (%L, 'announcement', 'in_app', false)$$, pg_temp.u(3)),
  '42501', null, 'a member cannot store a preference for someone else');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.u(2)), 0, 'another member cannot read it');
update public.notifications set read_at = now() where recipient_id = pg_temp.u(2);
select is((select count(*)::int from public.notification_preferences), 0, 'another member cannot read the preference');
reset role;
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.u(2) and read_at is not null), 1, 'only the owner changed read state (the other attempt changed nothing new)');

-- A pending account sees nothing even for its own rows (restrictive approved policy).
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.notifications), 0, 'a pending account reads nothing');
reset role;

select * from finish();
rollback;
