-- Part B2 — drive: server-only Google Drive connections (Owner/platform Drive + personal Drives).
-- Refresh tokens are stored ONLY as AES-GCM ciphertext (key = GOOGLE_TOKEN_ENCRYPTION_KEY, key id kept alongside).
-- Both tables are server-only: RLS on, no policy, no grant to any client role. All access is through ops.drive_* /
-- ops.personal_drive_* (security definer, service_role only). A revoked connection never keeps its ciphertext.
-- No dependency on any other part: the only FKs point at foundation `profiles`.

create table public.drive_connections (
  id                      uuid primary key,
  provider                text not null default 'google_drive' check (provider = 'google_drive'),
  account_label           text not null check (char_length(account_label) between 1 and 200),
  root_folder_drive_id    text not null check (char_length(root_folder_drive_id) between 1 and 200),
  scopes                  text[] not null check (cardinality(scopes) between 1 and 10),
  refresh_token_ciphertext text null check (refresh_token_ciphertext is null or char_length(refresh_token_ciphertext) between 1 and 8192),
  key_id                  text not null check (char_length(key_id) between 1 and 100),
  status                  text not null check (status in ('active', 'revoked', 'error')),
  connected_by            uuid not null references public.profiles (id) on delete restrict,
  connected_at            timestamptz not null,
  revoked_at              timestamptz null,
  updated_at              timestamptz not null default now(),
  constraint drive_connections_active_has_token check (status <> 'active' or refresh_token_ciphertext is not null),
  constraint drive_connections_revoked_no_token check (status <> 'revoked' or (refresh_token_ciphertext is null and revoked_at is not null))
);
-- At most one live (active or error) Owner connection at any time.
create unique index drive_connections_one_live_idx on public.drive_connections ((true)) where status <> 'revoked';
select private.harden_table('public.drive_connections');
create trigger drive_connections_touch before update on public.drive_connections
  for each row execute function private.touch_updated_at();

create table public.personal_drive_connections (
  user_id                 uuid primary key references public.profiles (id) on delete cascade,
  account_label           text not null check (char_length(account_label) between 1 and 200),
  root_folder_drive_id    text null check (root_folder_drive_id is null or char_length(root_folder_drive_id) between 1 and 200),
  scopes                  text[] not null check (cardinality(scopes) between 1 and 10),
  refresh_token_ciphertext text null check (refresh_token_ciphertext is null or char_length(refresh_token_ciphertext) between 1 and 8192),
  key_id                  text not null check (char_length(key_id) between 1 and 100),
  status                  text not null check (status in ('active', 'revoked', 'error')),
  connected_at            timestamptz not null,
  revoked_at              timestamptz null,
  updated_at              timestamptz not null default now(),
  constraint personal_drive_active_has_token check (status <> 'active' or refresh_token_ciphertext is not null),
  constraint personal_drive_revoked_no_token check (status <> 'revoked' or (refresh_token_ciphertext is null and revoked_at is not null))
);
select private.harden_table('public.personal_drive_connections');
create trigger personal_drive_connections_touch before update on public.personal_drive_connections
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Owner (platform) Drive connection
-- ---------------------------------------------------------------------------------------------------------------

-- The live (non-revoked) connection INCLUDING ciphertext: used only by the token provider / disconnect, inside the server.
create or replace function ops.drive_get_connection()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(c) from public.drive_connections c where c.status <> 'revoked' limit 1);
end
$$;
revoke all on function ops.drive_get_connection() from public, anon, authenticated, service_role;
grant execute on function ops.drive_get_connection() to service_role;

-- Status-only view: never carries ciphertext, key id, scopes or the root folder id.
create or replace function ops.drive_connection_summary()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (
    select jsonb_build_object('status', c.status, 'account_label', c.account_label, 'connected_at', c.connected_at)
    from public.drive_connections c where c.status <> 'revoked' limit 1
  );
end
$$;
revoke all on function ops.drive_connection_summary() from public, anon, authenticated, service_role;
grant execute on function ops.drive_connection_summary() to service_role;

-- Make `p` the one live connection. Any previous live connection is revoked and its token wiped. Idempotent per id.
create or replace function ops.drive_save_connection(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_at timestamptz := (p->>'connected_at')::timestamptz;
begin
  if not exists (select 1 from public.drive_connections where id = v_id) then
    update public.drive_connections
       set status = 'revoked', refresh_token_ciphertext = null, revoked_at = v_at
     where status <> 'revoked';
    insert into public.drive_connections (id, account_label, root_folder_drive_id, scopes, refresh_token_ciphertext, key_id,
                                          status, connected_by, connected_at)
    values (v_id, p->>'account_label', p->>'root_folder_drive_id',
            array(select jsonb_array_elements_text(p->'scopes')),
            p->>'refresh_token_ciphertext', p->>'key_id', 'active', (p->>'connected_by')::uuid, v_at);
  end if;
  return (select to_jsonb(c) from public.drive_connections c where c.id = v_id);
end
$$;
revoke all on function ops.drive_save_connection(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.drive_save_connection(jsonb) to service_role;

-- Only `error` and `revoked` are reachable this way (a connection becomes active again only through a new consent).
-- `revoked` wipes the ciphertext. A revoked connection never changes again (idempotent).
create or replace function ops.drive_set_connection_status(p_id uuid, p_status text, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('error', 'revoked') then
    raise exception 'drive_set_connection_status: status % not allowed', p_status using errcode = '22023';
  end if;
  update public.drive_connections
     set status = p_status,
         refresh_token_ciphertext = case when p_status = 'revoked' then null else refresh_token_ciphertext end,
         revoked_at = case when p_status = 'revoked' then p_at else revoked_at end
   where id = p_id and status <> 'revoked';
end
$$;
revoke all on function ops.drive_set_connection_status(uuid, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.drive_set_connection_status(uuid, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Personal Drive connections (one row per user)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function ops.personal_drive_get(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(c) from public.personal_drive_connections c where c.user_id = p_user);
end
$$;
revoke all on function ops.personal_drive_get(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.personal_drive_get(uuid) to service_role;

create or replace function ops.personal_drive_summary(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (
    select jsonb_build_object('status', c.status, 'account_label', c.account_label, 'connected_at', c.connected_at)
    from public.personal_drive_connections c where c.user_id = p_user
  );
end
$$;
revoke all on function ops.personal_drive_summary(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.personal_drive_summary(uuid) to service_role;

-- Connect or re-connect: replaces any previous row of the user (new token, status active). Idempotent for the same payload.
create or replace function ops.personal_drive_save(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (p->>'user_id')::uuid;
begin
  insert into public.personal_drive_connections (user_id, account_label, root_folder_drive_id, scopes, refresh_token_ciphertext,
                                                 key_id, status, connected_at, revoked_at)
  values (v_user, p->>'account_label', p->>'root_folder_drive_id',
          array(select jsonb_array_elements_text(p->'scopes')),
          p->>'refresh_token_ciphertext', p->>'key_id', 'active', (p->>'connected_at')::timestamptz, null)
  on conflict (user_id) do update
     set account_label = excluded.account_label,
         root_folder_drive_id = excluded.root_folder_drive_id,
         scopes = excluded.scopes,
         refresh_token_ciphertext = excluded.refresh_token_ciphertext,
         key_id = excluded.key_id,
         status = 'active',
         connected_at = excluded.connected_at,
         revoked_at = null;
  return (select to_jsonb(c) from public.personal_drive_connections c where c.user_id = v_user);
end
$$;
revoke all on function ops.personal_drive_save(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.personal_drive_save(jsonb) to service_role;

-- `revoked` (disconnect) wipes the ciphertext; `error` keeps it (a restored key may make it usable again). Idempotent.
create or replace function ops.personal_drive_set_status(p_user uuid, p_status text, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('error', 'revoked') then
    raise exception 'personal_drive_set_status: status % not allowed', p_status using errcode = '22023';
  end if;
  update public.personal_drive_connections
     set status = p_status,
         refresh_token_ciphertext = case when p_status = 'revoked' then null else refresh_token_ciphertext end,
         revoked_at = case when p_status = 'revoked' then p_at else revoked_at end
   where user_id = p_user and status <> 'revoked';
end
$$;
revoke all on function ops.personal_drive_set_status(uuid, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.personal_drive_set_status(uuid, text, timestamptz) to service_role;
