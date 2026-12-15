-- 021 — ops.get_notification_preferences (migration 0023): a server can read ANOTHER user's opt-outs; clients cannot call it.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.mkuser(n integer) returns uuid language plpgsql as $$
declare v uuid := ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user' || n || '@example.test', '',
          now(), '{}'::jsonb, jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return v;
end $$;
select pg_temp.mkuser(1);
select pg_temp.mkuser(2);
insert into public.notification_preferences (user_id, category, channel, enabled)
values ('00000000-0000-4000-8000-000000000002', 'message.new', 'in_app', false);

set local role service_role;
select is(jsonb_array_length(ops.get_notification_preferences('00000000-0000-4000-8000-000000000002')), 1, 'the server reads another user''s saved opt-out');
select is((ops.get_notification_preferences('00000000-0000-4000-8000-000000000002') -> 0 ->> 'enabled')::boolean, false, 'the opt-out is reported as disabled');
select is(ops.get_notification_preferences('00000000-0000-4000-8000-000000000001'), '[]'::jsonb, 'a user with no saved preferences gets an empty list');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$select ops.get_notification_preferences('00000000-0000-4000-8000-000000000002')$$, '42501', null, 'clients cannot execute it');
reset role;

select * from finish();
rollback;
