-- 008 — `announcements.manage` (migration 0010, D-V2-001): Owner + Senior Admin by default, Admin only by explicit grant, Member never.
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

-- 1 owner, 2 senior admin, 3 admin, 4 member
select pg_temp.mkuser(i) from generate_series(1, 4) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(2), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(3), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(4), 'approved');
select ops.change_role(pg_temp.u(1), pg_temp.u(2), 'senior_admin');
select ops.change_role(pg_temp.u(2), pg_temp.u(3), 'admin');

select is((select module from public.permission_catalog where key = 'announcements.manage'), 'feed', 'catalog row exists in module feed');
select is((select (owner_only, senior_admin_default, delegable_to_admin)::text from public.permission_catalog where key = 'announcements.manage'),
          '(f,t,t)', 'flags: not owner-only, Senior Admin default, delegable');
select ok('announcements.manage' = any (private.effective_permissions(pg_temp.u(1))), 'Owner holds it');
select ok('announcements.manage' = any (private.effective_permissions(pg_temp.u(2))), 'Senior Admin holds it by default');
select ok(not ('announcements.manage' = any (private.effective_permissions(pg_temp.u(3)))), 'Admin does not hold it without a grant');
select ok(not private.has_permission(pg_temp.u(4), 'announcements.manage'), 'Member never holds it');
select is((ops.set_admin_permission(pg_temp.u(4), pg_temp.u(3), 'announcements.manage', true) ->> 'code'), 'FORBIDDEN', 'a Member cannot grant it');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'announcements.manage', true) ->> 'ok'), 'true', 'Senior Admin delegates it to an Admin (D-007)');
select ok('announcements.manage' = any (private.effective_permissions(pg_temp.u(3))), 'Admin holds it after the grant');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'announcements.manage', false) ->> 'ok'), 'true', 'grant can be revoked');
select ok(not ('announcements.manage' = any (private.effective_permissions(pg_temp.u(3)))), 'revoked grant is no longer effective');

select * from finish();
rollback;
