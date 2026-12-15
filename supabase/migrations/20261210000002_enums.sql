-- 0002 — security-critical enums (the only native enums; everything else is text + CHECK).
-- Preconditions: 0001. Row-count impact: none. Forward-recovery: new values via ALTER TYPE ... ADD VALUE only.
create type public.app_role as enum ('owner', 'senior_admin', 'admin', 'member');
create type public.account_status as enum ('pending', 'approved', 'rejected', 'suspended', 'disabled');

-- Rank used by the strict "actor outranks target" rule (INV-06).
create or replace function private.role_rank(p_role public.app_role)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_role
    when 'owner' then 4
    when 'senior_admin' then 3
    when 'admin' then 2
    else 1
  end
$$;
revoke all on function private.role_rank(public.app_role) from public, anon;
grant execute on function private.role_rank(public.app_role) to authenticated, service_role;
