-- 0005 — system_state, one-Owner invariants, one-time bootstrap, ownership transfer.
-- Preconditions: 0004. Row-count impact: 1 singleton row. Verification: tests 005.
-- Owner bootstrap is an OPERATOR RUNBOOK STEP (docs/runbooks/owner-bootstrap.md), not a migration:
-- no identity is stored in Git, and there is no public HTTP path to it.

create table public.system_state (
  id                    smallint primary key default 1 check (id = 1),
  owner_bootstrapped_at timestamptz null,
  owner_bootstrapped_by uuid null references public.profiles (id) on delete restrict,
  schema_release        text not null,
  created_at            timestamptz not null default now(),
  constraint system_state_bootstrap_pair check ((owner_bootstrapped_at is null) = (owner_bootstrapped_by is null))
);
-- RLS on, no policy, no client privilege: only ops.* (definer) touches it. Also the lock row for ownership ops.
select private.harden_table('public.system_state');
insert into public.system_state (id, schema_release) values (1, '0.1.0-foundation');

-- Before bootstrap: no Owner may exist. After: exactly one approved, non-anonymized Owner at COMMIT.
-- SECURITY DEFINER because it reads system_state, which client roles cannot read.
create or replace function private.profiles_owner_invariant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boot  timestamptz;
  v_total integer;
  v_ok    integer;
begin
  select s.owner_bootstrapped_at into v_boot from public.system_state s where s.id = 1;
  select count(*) filter (where p.role = 'owner'),
         count(*) filter (where p.role = 'owner' and p.account_status = 'approved' and p.anonymized_at is null)
    into v_total, v_ok
  from public.profiles p;
  if v_boot is null then
    if v_total <> 0 then
      raise exception 'An Owner can only be established by ops.bootstrap_owner' using errcode = '23514';
    end if;
  elsif v_total <> 1 or v_ok <> 1 then
    raise exception 'Exactly one approved Owner must exist' using errcode = '23514';
  end if;
  return null;
end
$$;
revoke all on function private.profiles_owner_invariant() from public, anon, authenticated, service_role;

create constraint trigger profiles_one_owner_check
  after insert or delete or update of role, account_status, anonymized_at on public.profiles
  deferrable initially deferred
  for each row execute function private.profiles_owner_invariant();

-- ---------------------------------------------------------------------------------------------
-- ops.bootstrap_owner(p_user): ONE-TIME, OPERATOR-RUN. Callable only by the schema owner role
-- (e.g. via psql as the migration/postgres role). EXECUTE is revoked from service_role too, so a
-- leaked service key still cannot call it; it is not reachable through the Data API.
create or replace function ops.bootstrap_owner(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boot      timestamptz;
  v_confirmed timestamptz;
  v_profile   public.profiles;
begin
  select s.owner_bootstrapped_at into v_boot from public.system_state s where s.id = 1 for update;
  if v_boot is not null then
    raise exception 'Owner has already been bootstrapped; use ops.transfer_ownership' using errcode = '55000';
  end if;
  if exists (select 1 from public.profiles where role = 'owner') then
    raise exception 'An Owner already exists' using errcode = '55000';
  end if;

  select u.email_confirmed_at into v_confirmed from auth.users u where u.id = p_user;
  if not found then
    raise exception 'auth user % does not exist (register first)', p_user using errcode = 'P0002';
  end if;
  if v_confirmed is null then
    raise exception 'email of user % is not confirmed (confirm email first)', p_user using errcode = '55000';
  end if;

  select * into v_profile from public.profiles p where p.id = p_user for update;
  if v_profile.id is null then
    raise exception 'profile for user % is missing', p_user using errcode = 'P0002';
  end if;
  if v_profile.anonymized_at is not null then
    raise exception 'profile of user % is anonymized', p_user using errcode = '55000';
  end if;

  update public.profiles
     set role = 'owner',
         account_status = 'approved',
         status_reason = null,
         status_changed_at = now(),
         status_changed_by = p_user,
         approved_at = coalesce(approved_at, now()),
         approved_by = coalesce(approved_by, p_user)
   where id = p_user;

  update public.system_state
     set owner_bootstrapped_at = now(), owner_bootstrapped_by = p_user
   where id = 1;

  perform private.record_audit(null, 'ownership.bootstrapped', 'profile', p_user::text,
                               null, 'success', null, jsonb_build_object('user_id', p_user));
end
$$;
revoke all on function ops.bootstrap_owner(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- ops.transfer_ownership: Owner -> approved Senior Admin, atomically (demote first: unique index).
-- p_reauth_at = time of the actor's last real authentication, verified server-side (<= 10 minutes).
create or replace function ops.transfer_ownership(
  p_actor      uuid,
  p_new_owner  uuid,
  p_reauth_at  timestamptz,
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
begin
  perform 1 from public.system_state s where s.id = 1 for update;
  perform 1 from public.profiles p where p.id in (p_actor, p_new_owner) order by p.id for update;
  select * into v_actor from public.profiles p where p.id = p_actor;
  select * into v_target from public.profiles p where p.id = p_new_owner;

  if v_actor.id is null or v_actor.role <> 'owner' or v_actor.account_status <> 'approved' then
    perform private.record_audit(p_actor, 'authz.denied.role_change', 'profile', p_new_owner::text, null,
                                 'denied', 'only the Owner can transfer ownership',
                                 jsonb_build_object('attempted', 'ownership.transfer'), p_request_id);
    return private.ops_fail('FORBIDDEN', 'Only the Owner can transfer ownership');
  end if;
  if p_actor = p_new_owner then
    return private.ops_fail('CONFLICT', 'Ownership cannot be transferred to yourself');
  end if;
  if p_reauth_at is null or p_reauth_at < now() - interval '10 minutes' or p_reauth_at > now() + interval '1 minute' then
    return private.ops_fail('REAUTH_REQUIRED', 'Recent re-authentication is required');
  end if;
  if v_target.id is null or v_target.role <> 'senior_admin' or v_target.account_status <> 'approved'
     or v_target.anonymized_at is not null then
    return private.ops_fail('PRECONDITION_FAILED', 'The new Owner must be an approved Senior Admin');
  end if;

  update public.profiles set role = 'senior_admin', status_changed_at = now(), status_changed_by = p_actor
   where id = p_actor;
  update public.profiles set role = 'owner', status_changed_at = now(), status_changed_by = p_actor
   where id = p_new_owner;

  perform private.record_audit(p_actor, 'ownership.transferred', 'profile', p_new_owner::text, null, 'success', null,
                               jsonb_build_object('from_user', p_actor, 'to_user', p_new_owner), p_request_id);
  return private.ops_ok(jsonb_build_object('previousOwnerId', p_actor, 'newOwnerId', p_new_owner));
end
$$;
revoke all on function ops.transfer_ownership(uuid, uuid, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function ops.transfer_ownership(uuid, uuid, timestamptz, text) to service_role;
