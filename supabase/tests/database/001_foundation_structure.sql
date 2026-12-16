-- Structural security checks (RLS_POLICY_DESIGN.md §9 (h), (g)). Written for pgTAP; run with `supabase test db`.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'every public table has RLS enabled');

select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0, 'anon holds no privilege on any public table');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
      and c.relname not in ('system_state', 'idempotency_keys', 'background_jobs', 'conversation_counters', 'message_revisions', 'drive_objects', 'upload_sessions', 'archive_runs', 'backup_runs', 'archive_manifests', 'backup_verifications', 'restore_tests', 'archive_retention', 'deletion_approvals', 'drive_connections', 'personal_drive_connections')),
  0, 'every policy-less public table is on the intentional server-only allow-list');

select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and table_name in ('system_state', 'idempotency_keys', 'background_jobs')),
  0, 'server-only tables have no authenticated grants');

select ok(not has_table_privilege('authenticated', 'public.profiles', 'INSERT'), 'authenticated cannot INSERT profiles');
select ok(not has_table_privilege('authenticated', 'public.profiles', 'DELETE'), 'authenticated cannot DELETE profiles');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'), 'role is not client-writable');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'account_status', 'UPDATE'), 'account_status is not client-writable');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'approved_by', 'UPDATE'), 'approved_by is not client-writable');
select ok(has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE'), 'display_name is client-writable');

select ok(not has_table_privilege('service_role', 'public.audit_events', 'UPDATE'), 'service_role cannot UPDATE audit_events');
select ok(not has_table_privilege('service_role', 'public.audit_events', 'DELETE'), 'service_role cannot DELETE audit_events');
select ok(not has_table_privilege('authenticated', 'public.audit_events', 'INSERT'), 'authenticated cannot INSERT audit_events');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('private', 'ops', 'public')
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%')),
  0, 'every SECURITY DEFINER function pins search_path');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'ops' and (has_function_privilege('anon', p.oid, 'EXECUTE')
                              or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  0, 'no ops function is executable by anon/authenticated');

select ok(not has_function_privilege('service_role', 'ops.bootstrap_owner(uuid)', 'EXECUTE'),
  'service_role cannot call ops.bootstrap_owner');
select ok(not has_function_privilege('authenticated', 'ops.bootstrap_owner(uuid)', 'EXECUTE'),
  'authenticated cannot call ops.bootstrap_owner');
select ok(has_function_privilege('service_role', 'ops.set_account_status(uuid,uuid,public.account_status,text,text)', 'EXECUTE'),
  'service_role can call ops.set_account_status');

select is((select count(*)::int from public.permission_catalog), 35, 'permission catalog has 35 keys (34 foundation + announcements.manage, migration 0010)');
select is((select count(*)::int from public.classroom), 1, 'exactly one classroom row');
select throws_ok($$insert into public.classroom (id, name) values (2, 'second')$$, '23514', null, 'a second classroom is impossible');


-- No function in the project schemas may be executable by anon (explicit REVOKE is the control; see migration 0009).
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'ops', 'public')
      and has_function_privilege('anon', p.oid, 'EXECUTE')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  0, 'anon can execute no function in private/ops/public');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'ops', 'public')
      and p.proacl is null
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  0, 'no project function keeps the implicit PUBLIC EXECUTE default');
-- 0009 restored the global default so extensions installed later (pgTAP) stay callable by other roles.
select is(
  (select count(*)::int from pg_default_acl a where a.defaclnamespace = 0 and a.defaclobjtype = 'f'
     and not exists (select 1 from aclexplode(a.defaclacl) x where x.grantee = 0 and x.privilege_type = 'EXECUTE')),
  0, 'no global default ACL strips PUBLIC EXECUTE from future functions');

select * from finish();
rollback;
