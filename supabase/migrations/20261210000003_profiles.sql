-- 0003 — profiles (role + status live here), registration trigger, guards.
-- Preconditions: 0001, 0002. Row-count impact: none. Verification: tests 002/003.
-- NOTE: the audit row for registration is added in 0004 (handle_new_user is replaced there).
-- NOTE: profiles.avatar_file_id has no FK yet; it is added in the files migration (0009).

create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete restrict,
  display_name       text not null check (char_length(display_name) between 1 and 80),
  preferred_locale   text not null default 'en' check (preferred_locale in ('en', 'my')),
  theme_preference   text not null default 'system' check (theme_preference in ('light', 'dark', 'system')),
  avatar_file_id     uuid null,
  role               public.app_role not null default 'member',
  account_status     public.account_status not null default 'pending',
  status_reason      text null check (status_reason is null or char_length(status_reason) <= 500),
  status_changed_at  timestamptz null,
  status_changed_by  uuid null references public.profiles (id) on delete restrict,
  approved_at        timestamptz null,
  approved_by        uuid null references public.profiles (id) on delete restrict,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  anonymized_at      timestamptz null,
  constraint profiles_approved_pair check ((approved_at is null) = (approved_by is null)),
  constraint profiles_approved_has_timestamp check (account_status <> 'approved' or approved_at is not null)
);

create index profiles_account_status_idx on public.profiles (account_status);
create index profiles_role_idx on public.profiles (role);
create index profiles_display_name_lower_idx on public.profiles (lower(display_name));
-- At most one Owner, race-safe (INV-01). A constant expression index keyed on role = 'owner'.
create unique index profiles_one_owner_idx on public.profiles ((true)) where role = 'owner';

select private.harden_table('public.profiles');
grant select on public.profiles to authenticated, service_role;
-- Column privileges: role, account_status and every *_by/*_at column are never client-writable.
grant update (display_name, preferred_locale, theme_preference, avatar_file_id) on public.profiles to authenticated;

-- Guard: privileged columns change only inside ops.* functions; the Owner can never become non-approved.
create or replace function private.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.created_at is distinct from old.created_at then
    raise exception 'profiles.id and created_at are immutable' using errcode = '42501';
  end if;
  if not private.is_ops_context() then
    if new.role is distinct from old.role
       or new.account_status is distinct from old.account_status
       or new.status_reason is distinct from old.status_reason
       or new.status_changed_at is distinct from old.status_changed_at
       or new.status_changed_by is distinct from old.status_changed_by
       or new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by
       or new.anonymized_at is distinct from old.anonymized_at then
      raise exception 'role/status columns can only be changed through ops functions' using errcode = '42501';
    end if;
  end if;
  if old.role = 'owner' and new.role = 'owner'
     and (new.account_status <> 'approved' or new.anonymized_at is not null) then
    raise exception 'The Owner account must remain approved and non-anonymized' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated, service_role;

create or replace function private.profiles_block_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'owner' then
    raise exception 'The Owner profile can never be deleted' using errcode = '23514';
  end if;
  if not private.is_ops_context() then
    raise exception 'profiles are never hard-deleted by clients' using errcode = '42501';
  end if;
  return old;
end
$$;
revoke all on function private.profiles_block_delete() from public, anon, authenticated, service_role;

create trigger profiles_a_guard_update before update on public.profiles
  for each row execute function private.profiles_guard();
create trigger profiles_b_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger profiles_guard_delete before delete on public.profiles
  for each row execute function private.profiles_block_delete();

-- Registration: every new auth user becomes a PENDING MEMBER. Only `display_name` is read from
-- raw_user_meta_data (length-capped); role/status keys in metadata are ignored (mass-assignment guard).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := nullif(btrim(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80)), '');
  insert into public.profiles (id, display_name, role, account_status)
  values (new.id, coalesce(v_name, 'New member'), 'member', 'pending');
  return new;
end
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- RLS: own row always readable (onboarding/status pages work for every status); own safe columns
-- updatable while pending/approved. No INSERT/DELETE policy exists. (accounts.view policy: 0006.)
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and account_status in ('pending', 'approved'))
  with check (id = (select auth.uid()) and account_status in ('pending', 'approved'));
