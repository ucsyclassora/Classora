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

-- 1 owner, 2 senior admin, 3 admin, 4 member (approved), 5 pending, 6 pending
select pg_temp.mkuser(i) from generate_series(1, 6) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(2), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(3), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(4), 'approved');

-- Role changes
select is((ops.change_role(pg_temp.u(2), pg_temp.u(3), 'admin') ->> 'code'), 'FORBIDDEN', 'a plain member cannot appoint an admin');
select is((ops.change_role(pg_temp.u(1), pg_temp.u(2), 'senior_admin') ->> 'ok'), 'true', 'Owner appoints a Senior Admin');
select is((ops.change_role(pg_temp.u(2), pg_temp.u(3), 'admin') ->> 'ok'), 'true', 'Senior Admin appoints an Admin (D-006)');
select is((ops.change_role(pg_temp.u(2), pg_temp.u(4), 'senior_admin') ->> 'code'), 'FORBIDDEN', 'Senior Admin cannot appoint a Senior Admin');
select is((ops.change_role(pg_temp.u(2), pg_temp.u(2), 'admin') ->> 'code'), 'FORBIDDEN', 'no self role change');
select is((ops.change_role(pg_temp.u(2), pg_temp.u(1), 'member') ->> 'code'), 'OWNER_PROTECTED', 'Senior Admin cannot touch the Owner');
select is((ops.change_role(pg_temp.u(1), pg_temp.u(4), 'owner') ->> 'code'), 'OWNER_PROTECTED', 'nobody can be made Owner through change_role');
select is((ops.change_role(pg_temp.u(1), pg_temp.u(5), 'admin') ->> 'code'), 'PRECONDITION_FAILED', 'only approved accounts can be appointed');
select ok((select count(*) from public.audit_events where action = 'authz.denied.role_change' and outcome = 'denied') >= 2, 'denied role changes are audited');

-- Status ops: an Admin has no default permissions.
select is((ops.set_account_status(pg_temp.u(3), pg_temp.u(5), 'approved') ->> 'code'), 'FORBIDDEN', 'Admin without grant cannot approve');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'accounts.approve', true) ->> 'ok'), 'true', 'Senior Admin grants a delegable key they hold');
select is((ops.set_account_status(pg_temp.u(3), pg_temp.u(5), 'approved') ->> 'ok'), 'true', 'Admin with grant approves a pending member');
select is((ops.set_account_status(pg_temp.u(3), pg_temp.u(6), 'rejected') ->> 'code'), 'FORBIDDEN', 'Admin lacks accounts.reject');
select is((ops.set_account_status(pg_temp.u(3), pg_temp.u(2), 'suspended') ->> 'code'), 'FORBIDDEN', 'Admin cannot act on a Senior Admin (rank rule)');
select is((ops.set_account_status(pg_temp.u(2), pg_temp.u(1), 'suspended') ->> 'code'), 'OWNER_PROTECTED', 'Senior Admin cannot suspend the Owner');
select is((ops.set_account_status(pg_temp.u(2), pg_temp.u(6), 'approved') ->> 'ok'), 'true', 'Senior Admin approves');
select is((ops.set_account_status(pg_temp.u(2), pg_temp.u(6), 'rejected') ->> 'code'), 'CONFLICT', 'approved -> rejected is not a legal transition');
select is((ops.set_account_status(pg_temp.u(2), pg_temp.u(6), 'suspended', 'test') ->> 'ok'), 'true', 'approved -> suspended');
select is((ops.set_account_status(pg_temp.u(2), pg_temp.u(6), 'approved') ->> 'ok'), 'true', 'suspended -> approved (reactivated)');
select is((select count(*)::int from public.audit_events where action = 'account.reactivated'), 1, 'reactivation uses its own audit action');

-- Bounded authority
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'roles.appoint_admin', true) ->> 'code'), 'FORBIDDEN', 'non-delegable key cannot be granted');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'years.archive', true) ->> 'code'), 'FORBIDDEN', 'owner-only key cannot be granted');
select is((ops.set_admin_permission(pg_temp.u(3), pg_temp.u(3), 'lessons.manage', true) ->> 'code'), 'FORBIDDEN', 'Admins cannot delegate or self-grant');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(4), 'lessons.manage', true) ->> 'code'), 'PRECONDITION_FAILED', 'grantee must be an Admin');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'accounts.approve', true) -> 'data' ->> 'changed'), 'false', 'granting twice is idempotent');
select is((ops.set_admin_permission(pg_temp.u(2), pg_temp.u(3), 'no.such_key', true) ->> 'code'), 'VALIDATION_FAILED', 'unknown key rejected');
select ok('accounts.approve' = any (private.effective_permissions(pg_temp.u(3))), 'grant is effective');
select ok(not ('accounts.disable' = any (private.effective_permissions(pg_temp.u(3)))), 'non-granted keys are not effective');
select is(array_length(private.effective_permissions(pg_temp.u(1)), 1), 35, 'Owner holds every key (34 foundation keys + announcements.manage, migration 0010)');
select is(array_length(private.effective_permissions(pg_temp.u(4)), 1), null::integer, 'Member holds none');

-- Grants die when the account leaves the admin role (no dormant grants).
select is((ops.change_role(pg_temp.u(2), pg_temp.u(3), 'member') ->> 'ok'), 'true', 'Admin removed');
select is((select count(*)::int from public.admin_permission_grants where admin_user_id = pg_temp.u(3) and revoked_at is null), 0, 'active grants revoked on demotion');
select is((ops.change_role(pg_temp.u(2), pg_temp.u(3), 'admin') ->> 'ok'), 'true', 're-appointed');
select ok(not ('accounts.approve' = any (private.effective_permissions(pg_temp.u(3)))), 'old grants do not resurrect');

-- Ownership transfer
select is((ops.transfer_ownership(pg_temp.u(2), pg_temp.u(2), now()) ->> 'code'), 'FORBIDDEN', 'only the Owner can transfer');
select is((ops.transfer_ownership(pg_temp.u(1), pg_temp.u(2), now() - interval '1 hour') ->> 'code'), 'REAUTH_REQUIRED', 'transfer needs fresh re-auth');
select is((ops.transfer_ownership(pg_temp.u(1), pg_temp.u(3), now()) ->> 'code'), 'PRECONDITION_FAILED', 'target must be a Senior Admin');
select is((ops.transfer_ownership(pg_temp.u(1), pg_temp.u(2), now()) ->> 'ok'), 'true', 'Owner transfers to a Senior Admin');
select is((select count(*)::int from public.profiles where role = 'owner'), 1, 'still exactly one Owner');
select is((select role::text from public.profiles where id = pg_temp.u(2)), 'owner', 'new Owner');
select is((select role::text from public.profiles where id = pg_temp.u(1)), 'senior_admin', 'previous Owner is a Senior Admin');

select * from finish();
rollback;
