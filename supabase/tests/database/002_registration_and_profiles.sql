begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.mkuser(n integer, p_name text default 'Test User', p_meta jsonb default '{}'::jsonb)
returns uuid language plpgsql as $$
declare v uuid := ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'user' || n || '@example.test', '', now(), '{}'::jsonb,
          jsonb_build_object('display_name', p_name) || p_meta, now(), now(), '', '', '', '');
  return v;
end $$;

-- Mass-assignment guard: metadata role/status keys are ignored.
select pg_temp.mkuser(1, 'Alice', '{"role":"owner","account_status":"approved","status":"approved"}'::jsonb);
select is((select role::text from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'member', 'signup creates a member');
select is((select account_status::text from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'pending', 'signup creates a pending account');
select is((select display_name from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'Alice', 'display name is taken from metadata');

select pg_temp.mkuser(2, '   ');
select is((select display_name from public.profiles where id = '00000000-0000-4000-8000-000000000002'), 'New member', 'blank display name falls back');
select pg_temp.mkuser(3, repeat('x', 200));
select is((select char_length(display_name) from public.profiles where id = '00000000-0000-4000-8000-000000000003'), 80, 'display name is capped at 80');

select is((select count(*)::int from public.audit_events where action = 'identity.registration.created'), 3, 'registration is audited');
select is((select actor_type from public.audit_events where action = 'identity.registration.created' limit 1), 'system', 'registration audit actor is system');

-- A pending user acting through the Data API.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.profiles), 1, 'pending user sees only their own profile row');
select lives_ok($$update public.profiles set display_name = 'Alice B' where id = '00000000-0000-4000-8000-000000000001'$$, 'own display name is editable');
select throws_ok($$update public.profiles set role = 'owner' where id = '00000000-0000-4000-8000-000000000001'$$, '42501', null, 'role is not client-writable');
select throws_ok($$update public.profiles set account_status = 'approved' where id = '00000000-0000-4000-8000-000000000001'$$, '42501', null, 'status is not client-writable');
select is((select count(*)::int from public.audit_events), 0, 'a pending user reads no audit events');
select is((select count(*)::int from public.permission_catalog), 0, 'a pending user reads no permission catalog');
select is((select count(*)::int from public.academic_years), 0, 'a pending user reads no academic years');
select is((select count(*) from public.get_classroom_public()), 1::bigint, 'a pending user can read minimal classroom info');
select is((select array_length(permissions, 1) from public.get_my_auth_context()), null::integer, 'a pending user holds no permissions');
reset role;

-- anon has nothing.
set local role anon;
select throws_ok($$select * from public.profiles$$, '42501', null, 'anon cannot read profiles');
reset role;

select * from finish();
rollback;
