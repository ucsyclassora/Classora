-- 0006 — permission catalog, Admin grants, policy helper functions, account/role/permission ops.
-- Preconditions: 0005. Row-count impact: 34 reference rows. Verification: tests 006/007/008.
-- The catalog seed below is REFERENCE DATA; src/shared/contracts/auth.ts must equal it exactly
-- (enforced by src/shared/contracts/permission-catalog.parity.test.ts).

create table public.permission_catalog (
  key                  text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module               text not null,
  description          text not null,
  owner_only           boolean not null default false,
  senior_admin_default boolean not null default false,
  delegable_to_admin   boolean not null default false,
  constraint permission_catalog_owner_only_exclusive
    check (not (owner_only and (senior_admin_default or delegable_to_admin)))
);
select private.harden_table('public.permission_catalog');
grant select on public.permission_catalog to authenticated;

-- (key, module, description, owner_only, senior_admin_default, delegable_to_admin)
insert into public.permission_catalog (key, module, description, owner_only, senior_admin_default, delegable_to_admin) values
('accounts.view', 'identity', 'List and see account records (status, role; no secrets)', false, true, true),
('accounts.approve', 'identity', 'Approve a pending account', false, true, true),
('accounts.reject', 'identity', 'Reject a pending account', false, true, true),
('accounts.suspend', 'identity', 'Suspend an approved account', false, true, true),
('accounts.reactivate', 'identity', 'Reactivate a suspended account', false, true, true),
('accounts.disable', 'identity', 'Disable an account / re-enable a disabled account', false, true, false),
('roles.appoint_admin', 'identity', 'Appoint an Admin (member to admin)', false, true, false),
('roles.remove_admin', 'identity', 'Remove an Admin (admin to member)', false, true, false),
('roles.appoint_senior_admin', 'identity', 'Appoint a Senior Admin', true, false, false),
('roles.remove_senior_admin', 'identity', 'Remove a Senior Admin', true, false, false),
('admins.manage_permissions', 'identity', 'Grant or revoke delegable Admin permissions', false, true, false),
('ownership.transfer', 'identity', 'Transfer the Owner role', true, false, false),
('audit.view', 'platform', 'Read audit events', false, true, false),
('classroom.manage', 'classroom', 'Edit classroom name, description and defaults', false, true, false),
('years.manage', 'classroom', 'Create, edit and activate academic years', false, true, false),
('years.archive', 'classroom', 'Archive an academic year', true, false, false),
('memberships.manage', 'classroom', 'Add or end year memberships', false, true, true),
('subjects.manage', 'classroom', 'Create and edit subjects', false, true, true),
('enrollments.manage', 'classroom', 'Manage subject enrollments', false, true, true),
('lessons.manage', 'learning', 'Create, edit and publish lessons', false, true, true),
('assignments.manage', 'learning', 'Create, publish and close assignments', false, true, true),
('submissions.view_all', 'learning', 'View all submissions for grading', false, true, true),
('grades.manage', 'learning', 'Grade and revise grades', false, true, true),
('grades.release', 'learning', 'Release grades to students', false, true, true),
('files.view_admin_only', 'files', 'Read admin-only files', false, true, true),
('files.manage_library', 'files', 'Manage class-visible library files and folders', false, true, true),
('files.moderate', 'files', 'Remove class-visible files uploaded by others', false, true, true),
('drive.manage_connection', 'files', 'Connect or disconnect Google Drive', true, false, false),
('archive.view', 'archive', 'See archive and backup status', false, true, false),
('archive.operate', 'archive', 'Run backup, verification, restore tests; request deletion', false, true, false),
('archive.approve_deletion', 'archive', 'Approve and execute permanent deletion', true, false, false),
('chat.moderate', 'communication', 'Delete messages in class and subject chats only', false, true, true),
('events.manage', 'schedule', 'Create, edit and cancel class events', false, true, true),
('notifications.broadcast', 'notifications', 'Send class announcements', false, true, true);

create table public.admin_permission_grants (
  id             uuid primary key default gen_random_uuid(),
  admin_user_id  uuid not null references public.profiles (id) on delete restrict,
  permission_key text not null references public.permission_catalog (key) on delete restrict,
  granted_by     uuid not null references public.profiles (id) on delete restrict,
  granted_at     timestamptz not null default now(),
  revoked_at     timestamptz null,
  revoked_by     uuid null references public.profiles (id) on delete restrict,
  constraint admin_grants_revoked_pair check ((revoked_at is null) = (revoked_by is null))
);
create unique index admin_grants_one_active_idx
  on public.admin_permission_grants (admin_user_id, permission_key) where revoked_at is null;
create index admin_grants_active_by_admin_idx
  on public.admin_permission_grants (admin_user_id) where revoked_at is null;
select private.harden_table('public.admin_permission_grants');
grant select on public.admin_permission_grants to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Policy helper functions (SECURITY DEFINER, STABLE, search_path pinned). They never read JWT claims.
create or replace function private.is_approved(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user and p.account_status = 'approved' and p.anonymized_at is null
  )
$$;

create or replace function private.role_of(p_user uuid)
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$ select p.role from public.profiles p where p.id = p_user $$;

-- Effective permissions: Owner => all; Senior Admin => catalog defaults; Admin => active delegable grants;
-- Member => none. Non-approved or anonymized accounts hold NOTHING.
create or replace function private.effective_permissions(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case p.role
      when 'owner' then
        (select array_agg(c.key order by c.key) from public.permission_catalog c)
      when 'senior_admin' then
        (select array_agg(c.key order by c.key) from public.permission_catalog c where c.senior_admin_default)
      when 'admin' then
        (select array_agg(g.permission_key order by g.permission_key)
           from public.admin_permission_grants g
           join public.permission_catalog c on c.key = g.permission_key
          where g.admin_user_id = p.id and g.revoked_at is null
            and c.delegable_to_admin and not c.owner_only)
      else null
    end
    from public.profiles p
    where p.id = p_user and p.account_status = 'approved' and p.anonymized_at is null
  ), '{}'::text[])
$$;

create or replace function private.has_permission(p_user uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select p_key = any (private.effective_permissions(p_user)) $$;

revoke all on function private.is_approved(uuid) from public, anon;
revoke all on function private.role_of(uuid) from public, anon;
revoke all on function private.effective_permissions(uuid) from public, anon;
revoke all on function private.has_permission(uuid, text) from public, anon;
grant execute on function private.is_approved(uuid) to authenticated, service_role;
grant execute on function private.role_of(uuid) to authenticated, service_role;
grant execute on function private.effective_permissions(uuid) to authenticated, service_role;
grant execute on function private.has_permission(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Policies for the tables above (RLS_POLICY_DESIGN.md §5).
-- B-APPROVED: RESTRICTIVE baseline => non-approved users receive nothing from protected tables.
create policy b_approved on public.audit_events as restrictive for all to authenticated
  using (private.is_approved((select auth.uid())))
  with check (private.is_approved((select auth.uid())));
create policy audit_events_select on public.audit_events for select to authenticated
  using (private.has_permission((select auth.uid()), 'audit.view'));

create policy b_approved on public.permission_catalog as restrictive for all to authenticated
  using (private.is_approved((select auth.uid())))
  with check (private.is_approved((select auth.uid())));
create policy permission_catalog_select on public.permission_catalog for select to authenticated
  using (private.role_rank(private.role_of((select auth.uid()))) >= 2);

create policy b_approved on public.admin_permission_grants as restrictive for all to authenticated
  using (private.is_approved((select auth.uid())))
  with check (private.is_approved((select auth.uid())));
create policy admin_grants_select on public.admin_permission_grants for select to authenticated
  using (admin_user_id = (select auth.uid())
         or private.has_permission((select auth.uid()), 'admins.manage_permissions'));

-- Account managers (accounts.view) may list account records (role/status; email lives in auth.users only).
create policy profiles_select_accounts_view on public.profiles for select to authenticated
  using (private.has_permission((select auth.uid()), 'accounts.view'));

-- ---------------------------------------------------------------------------------------------
-- Client-callable context/directory functions (public schema; each reads auth.uid() only).
create or replace function public.get_my_auth_context()
returns table (role public.app_role, account_status public.account_status, permissions text[])
language sql
stable
security definer
set search_path = ''
as $$
  select p.role, p.account_status, private.effective_permissions(p.id)
  from public.profiles p
  where p.id = (select auth.uid())
$$;
revoke all on function public.get_my_auth_context() from public, anon, authenticated, service_role;
grant execute on function public.get_my_auth_context() to authenticated;

-- Directory (D-026 minimal fields: id, display_name, avatar_file_id). Approved callers only.
create or replace function public.member_directory()
returns table (id uuid, display_name text, avatar_file_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_file_id
  from public.profiles p
  where private.is_approved((select auth.uid()))
    and p.account_status = 'approved' and p.anonymized_at is null
$$;
revoke all on function public.member_directory() from public, anon, authenticated, service_role;
grant execute on function public.member_directory() to authenticated;

-- Resolve authors/senders of existing content (including former members). Anonymized => 'Former member'.
create or replace function public.get_profile_summaries(p_ids uuid[])
returns table (id uuid, display_name text, avatar_file_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         case when p.anonymized_at is not null then 'Former member' else p.display_name end,
         case when p.anonymized_at is not null then null else p.avatar_file_id end
  from public.profiles p
  where private.is_approved((select auth.uid()))
    and p.id = any (p_ids)
    and coalesce(array_length(p_ids, 1), 0) <= 200
$$;
revoke all on function public.get_profile_summaries(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_profile_summaries(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Session revocation on suspend/disable/reject. Defence in depth: the DB approved-gate already blocks
-- access; this stops token refresh. Tolerant by design (warning + flag) — verified in spike S-1.
create or replace function private.revoke_user_sessions(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions where user_id = p_user;
  return true;
exception when insufficient_privilege or undefined_table then
  raise warning 'could not revoke sessions for user %', p_user;
  return false;
end
$$;
revoke all on function private.revoke_user_sessions(uuid) from public, anon, authenticated, service_role;

-- ops.set_account_status — returns {ok:true,data} or {ok:false,code,message}.
-- Authorization denials are RETURNED (not raised) so the `denied` audit row commits.
create or replace function ops.set_account_status(
  p_actor      uuid,
  p_user       uuid,
  p_to         public.account_status,
  p_reason     text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    public.profiles;
  v_target   public.profiles;
  v_perm     text;
  v_action   text;
  v_revoked  boolean := false;
begin
  if p_reason is not null and char_length(p_reason) > 500 then
    return private.ops_fail('VALIDATION_FAILED', 'Reason is too long');
  end if;

  perform 1 from public.profiles p where p.id in (p_actor, p_user) order by p.id for update;
  select * into v_actor from public.profiles p where p.id = p_actor;
  select * into v_target from public.profiles p where p.id = p_user;

  if v_actor.id is null or v_actor.account_status <> 'approved' or v_actor.anonymized_at is not null then
    return private.ops_fail('FORBIDDEN', 'Actor is not an approved account');
  end if;
  if v_target.id is null then
    return private.ops_fail('NOT_FOUND', 'Account not found');
  end if;
  if p_actor = p_user then
    perform private.record_audit(p_actor, 'authz.denied.account_status', 'profile', p_user::text, null, 'denied',
                                 'self action', jsonb_build_object('attempted', p_to::text), p_request_id);
    return private.ops_fail('FORBIDDEN', 'You cannot change your own account status');
  end if;
  if v_target.role = 'owner' then
    perform private.record_audit(p_actor, 'authz.denied.owner_protection', 'profile', p_user::text, null, 'denied',
                                 'owner is protected', jsonb_build_object('attempted', p_to::text), p_request_id);
    return private.ops_fail('OWNER_PROTECTED', 'The Owner account is protected');
  end if;

  v_perm := case
    when v_target.account_status = 'pending'   and p_to = 'approved'  then 'accounts.approve'
    when v_target.account_status = 'pending'   and p_to = 'rejected'  then 'accounts.reject'
    when v_target.account_status = 'approved'  and p_to = 'suspended' then 'accounts.suspend'
    when v_target.account_status = 'suspended' and p_to = 'approved'  then 'accounts.reactivate'
    when v_target.account_status in ('approved', 'suspended') and p_to = 'disabled' then 'accounts.disable'
    when v_target.account_status = 'disabled'  and p_to = 'approved'  then 'accounts.disable'
    else null
  end;

  if v_perm is not null then
    if not private.has_permission(p_actor, v_perm)
       or private.role_rank(v_actor.role) <= private.role_rank(v_target.role) then
      perform private.record_audit(p_actor, 'authz.denied.account_status', 'profile', p_user::text, null, 'denied',
                                   'missing permission or insufficient rank',
                                   jsonb_build_object('attempted', p_to::text, 'permission', v_perm), p_request_id);
      return private.ops_fail('FORBIDDEN', 'You are not allowed to perform this action');
    end if;
  else
    -- Not a legal transition. Still require some account-management authority to learn that.
    if private.role_rank(v_actor.role) <= private.role_rank(v_target.role)
       or not private.has_permission(p_actor, 'accounts.view') then
      return private.ops_fail('FORBIDDEN', 'You are not allowed to perform this action');
    end if;
    return private.ops_fail('CONFLICT', 'This status change is not allowed');
  end if;

  update public.profiles
     set account_status    = p_to,
         status_reason     = p_reason,
         status_changed_at = now(),
         status_changed_by = p_actor,
         approved_at       = case when p_to = 'approved' then coalesce(approved_at, now()) else approved_at end,
         approved_by       = case when p_to = 'approved' then coalesce(approved_by, p_actor) else approved_by end
   where id = p_user;

  v_action := case
    when p_to = 'approved' and v_target.account_status = 'pending' then 'account.approved'
    when p_to = 'approved' then 'account.reactivated'
    when p_to = 'rejected' then 'account.rejected'
    when p_to = 'suspended' then 'account.suspended'
    else 'account.disabled'
  end;

  if p_to in ('suspended', 'disabled', 'rejected') then
    v_revoked := private.revoke_user_sessions(p_user);
  end if;

  perform private.record_audit(p_actor, v_action, 'profile', p_user::text, null, 'success', p_reason,
                               jsonb_build_object('from', v_target.account_status::text, 'to', p_to::text),
                               p_request_id);
  return private.ops_ok(jsonb_build_object(
    'userId', p_user, 'from', v_target.account_status::text, 'to', p_to::text, 'sessionsRevoked', v_revoked));
end
$$;
revoke all on function ops.set_account_status(uuid, uuid, public.account_status, text, text)
  from public, anon, authenticated, service_role;
grant execute on function ops.set_account_status(uuid, uuid, public.account_status, text, text) to service_role;

-- ops.change_role — never to/from 'owner'. Owner appoints/removes Senior Admins; Owner and Senior Admins
-- holding roles.appoint_admin / roles.remove_admin appoint/remove Admins (D-006).
create or replace function ops.change_role(
  p_actor      uuid,
  p_user       uuid,
  p_to         public.app_role,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  public.profiles;
  v_target public.profiles;
  v_perm   text;
begin
  perform 1 from public.profiles p where p.id in (p_actor, p_user) order by p.id for update;
  select * into v_actor from public.profiles p where p.id = p_actor;
  select * into v_target from public.profiles p where p.id = p_user;

  if v_actor.id is null or v_actor.account_status <> 'approved' or v_actor.anonymized_at is not null then
    return private.ops_fail('FORBIDDEN', 'Actor is not an approved account');
  end if;
  if v_target.id is null then
    return private.ops_fail('NOT_FOUND', 'Account not found');
  end if;
  if p_to = 'owner' or v_target.role = 'owner' then
    perform private.record_audit(p_actor, 'authz.denied.owner_protection', 'profile', p_user::text, null, 'denied',
                                 'owner role is only changed by ownership operations',
                                 jsonb_build_object('attempted_role', p_to::text), p_request_id);
    return private.ops_fail('OWNER_PROTECTED', 'The Owner role cannot be assigned or removed here');
  end if;
  if p_actor = p_user then
    perform private.record_audit(p_actor, 'authz.denied.role_change', 'profile', p_user::text, null, 'denied',
                                 'self action', jsonb_build_object('attempted_role', p_to::text), p_request_id);
    return private.ops_fail('FORBIDDEN', 'You cannot change your own role');
  end if;

  v_perm := case
    when v_target.role = 'senior_admin' then 'roles.remove_senior_admin'
    when p_to = 'senior_admin' then 'roles.appoint_senior_admin'
    when p_to = 'admin' then 'roles.appoint_admin'
    else 'roles.remove_admin'
  end;

  if not private.has_permission(p_actor, v_perm)
     or private.role_rank(v_actor.role) <= private.role_rank(v_target.role) then
    perform private.record_audit(p_actor, 'authz.denied.role_change', 'profile', p_user::text, null, 'denied',
                                 'missing permission or insufficient rank',
                                 jsonb_build_object('attempted_role', p_to::text, 'permission', v_perm), p_request_id);
    return private.ops_fail('FORBIDDEN', 'You are not allowed to perform this action');
  end if;
  if v_target.role = p_to then
    return private.ops_fail('CONFLICT', 'The account already has this role');
  end if;
  if p_to in ('senior_admin', 'admin') and (v_target.account_status <> 'approved' or v_target.anonymized_at is not null) then
    return private.ops_fail('PRECONDITION_FAILED', 'Only approved accounts can be appointed');
  end if;

  update public.profiles
     set role = p_to, status_changed_at = now(), status_changed_by = p_actor
   where id = p_user;

  -- No dormant grants may resurrect later: grants end when the account leaves the admin role.
  if v_target.role = 'admin' then
    update public.admin_permission_grants
       set revoked_at = now(), revoked_by = p_actor
     where admin_user_id = p_user and revoked_at is null;
  end if;

  perform private.record_audit(p_actor, 'role.changed', 'profile', p_user::text, null, 'success', null,
                               jsonb_build_object('from_role', v_target.role::text, 'to_role', p_to::text), p_request_id);
  return private.ops_ok(jsonb_build_object('userId', p_user, 'from', v_target.role::text, 'to', p_to::text));
end
$$;
revoke all on function ops.change_role(uuid, uuid, public.app_role, text) from public, anon, authenticated, service_role;
grant execute on function ops.change_role(uuid, uuid, public.app_role, text) to service_role;

-- ops.set_admin_permission — bounded authority (D-007): grantee is an Admin; key is delegable and not owner-only;
-- grantor is the Owner or a Senior Admin who themself holds the key; Admins cannot delegate; no self-grant.
create or replace function ops.set_admin_permission(
  p_actor      uuid,
  p_admin      uuid,
  p_key        text,
  p_grant      boolean,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   public.profiles;
  v_target  public.profiles;
  v_cat     public.permission_catalog;
  v_changed integer;
begin
  perform 1 from public.profiles p where p.id in (p_actor, p_admin) order by p.id for update;
  select * into v_actor from public.profiles p where p.id = p_actor;
  select * into v_target from public.profiles p where p.id = p_admin;
  select * into v_cat from public.permission_catalog c where c.key = p_key;

  if v_actor.id is null or v_actor.account_status <> 'approved' or v_actor.anonymized_at is not null then
    return private.ops_fail('FORBIDDEN', 'Actor is not an approved account');
  end if;
  if v_target.id is null then
    return private.ops_fail('NOT_FOUND', 'Account not found');
  end if;
  if v_cat.key is null then
    return private.ops_fail('VALIDATION_FAILED', 'Unknown permission');
  end if;

  if p_actor = p_admin
     or v_actor.role not in ('owner', 'senior_admin')
     or not private.has_permission(p_actor, 'admins.manage_permissions')
     or private.role_rank(v_actor.role) <= private.role_rank(v_target.role) then
    perform private.record_audit(p_actor, 'authz.denied.permission_grant', 'profile', p_admin::text, null, 'denied',
                                 'not allowed to manage permissions',
                                 jsonb_build_object('permission_key', p_key, 'grant', p_grant), p_request_id);
    return private.ops_fail('FORBIDDEN', 'You are not allowed to perform this action');
  end if;
  if v_target.role <> 'admin' then
    return private.ops_fail('PRECONDITION_FAILED', 'Permissions can only be delegated to Admins');
  end if;

  if p_grant then
    if v_cat.owner_only or not v_cat.delegable_to_admin or not private.has_permission(p_actor, p_key) then
      perform private.record_audit(p_actor, 'authz.denied.permission_grant', 'profile', p_admin::text, null, 'denied',
                                   'key not delegable or not held by grantor',
                                   jsonb_build_object('permission_key', p_key), p_request_id);
      return private.ops_fail('FORBIDDEN', 'You cannot grant this permission');
    end if;
    insert into public.admin_permission_grants (admin_user_id, permission_key, granted_by)
    values (p_admin, p_key, p_actor)
    on conflict (admin_user_id, permission_key) where revoked_at is null do nothing;
    get diagnostics v_changed = row_count;
    if v_changed > 0 then
      perform private.record_audit(p_actor, 'admin.permission.granted', 'profile', p_admin::text, null, 'success', null,
                                   jsonb_build_object('permission_key', p_key), p_request_id);
    end if;
  else
    update public.admin_permission_grants
       set revoked_at = now(), revoked_by = p_actor
     where admin_user_id = p_admin and permission_key = p_key and revoked_at is null;
    get diagnostics v_changed = row_count;
    if v_changed > 0 then
      perform private.record_audit(p_actor, 'admin.permission.revoked', 'profile', p_admin::text, null, 'success', null,
                                   jsonb_build_object('permission_key', p_key), p_request_id);
    end if;
  end if;
  return private.ops_ok(jsonb_build_object('adminId', p_admin, 'permission', p_key, 'granted', p_grant, 'changed', v_changed > 0));
end
$$;
revoke all on function ops.set_admin_permission(uuid, uuid, text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function ops.set_admin_permission(uuid, uuid, text, boolean, text) to service_role;
