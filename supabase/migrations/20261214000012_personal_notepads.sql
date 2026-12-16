-- 0012 — personal notepad: one private text per user, optimistic versioning.
-- Preconditions: 0003 (profiles), 0006 (private.is_approved). Row-count impact: none (new empty table).
-- Verification: supabase/tests/database/010_personal_notepads.sql.
-- Privacy: only the owner can read or write a row. No role-based exception exists (not Owner, not Admin); service_role is never used for this table.
-- Concurrency: `version` is maintained by a trigger (client cannot set it); the application updates `where version = expected`.
-- Forward-recovery: additive only.

create table public.personal_notepads (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  content    text not null default '' check (char_length(content) <= 20000),
  version    integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.harden_table('public.personal_notepads');

create or replace function private.personal_notepads_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'a notepad cannot change owner' using errcode = '55000';
  end if;
  new.version := old.version + 1;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.personal_notepads_guard() from public, anon, authenticated, service_role;
create trigger personal_notepads_guard before insert or update on public.personal_notepads
  for each row execute function private.personal_notepads_guard();

create policy b_approved on public.personal_notepads as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy personal_notepads_select on public.personal_notepads for select to authenticated
  using (user_id = (select auth.uid()));
create policy personal_notepads_insert on public.personal_notepads for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy personal_notepads_update on public.personal_notepads for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.personal_notepads to authenticated;
grant insert (user_id, content) on public.personal_notepads to authenticated;
grant update (content) on public.personal_notepads to authenticated;
