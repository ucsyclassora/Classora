-- 0016 — Files: folders, files, versions, resumable upload sessions, grants. (Part B / B1)
-- Preconditions: 0006 (private.is_approved/has_permission, files.* permissions), 0008 (years, memberships, block_if_year_archived).
-- Row-count impact: creates six empty tables; no data is touched.
-- Verification: supabase/tests/database/014_files.sql.
-- Model: the TypeScript policy (src/modules/files/domain/access.ts) is the authority for the application. The SQL functions
-- private.can_read_file / private.can_read_folder mirror its READ rules as defense in depth for direct (PostgREST) reads;
-- they intentionally do NOT implement the consumer 'reference' path (chat attachments etc. are resolved in TypeScript through
-- ops.* lookups), so they are never more permissive than the service. All writes and all id-addressed lookups go through
-- ops.files_* (service role). Drive ids and upload-session URIs live in server-only tables (no policy, no grant).
-- Cross-part references: none. Consumers add `file_id -> files(id)` FKs in 20261214000021_cross_module_fks.sql.
-- Forward-recovery: additive only; to change a rule add a new migration, never edit this one.

create table public.folders (
  id                  uuid primary key default gen_random_uuid(),
  parent_id           uuid null references public.folders (id) on delete restrict,
  academic_year_id    uuid null references public.academic_years (id) on delete restrict,
  owner_id            uuid not null references public.profiles (id) on delete restrict,
  name                text not null check (char_length(name) between 1 and 255),
  visibility          text not null check (visibility in ('private', 'shared', 'class', 'admin_only')),
  inherit_permissions boolean not null default false,
  created_at          timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  deleted_at          timestamptz null,
  constraint folders_not_own_parent check (parent_id is distinct from id)
);
create unique index folders_sibling_name_idx on public.folders (
  coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(academic_year_id, '00000000-0000-0000-0000-000000000000'::uuid),
  lower(name)
) where deleted_at is null;
create index folders_parent_idx on public.folders (parent_id) where deleted_at is null;
select private.harden_table('public.folders');

create table public.files (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.profiles (id) on delete restrict,
  folder_id        uuid null references public.folders (id) on delete restrict,
  academic_year_id uuid null references public.academic_years (id) on delete restrict,
  purpose          text not null check (purpose in ('avatar', 'library', 'lesson_resource', 'assignment_resource', 'submission', 'note_attachment', 'message_attachment')),
  display_name     text not null check (char_length(display_name) between 1 and 255),
  visibility       text not null check (visibility in ('private', 'shared', 'class', 'admin_only')),
  storage_target   text not null default 'owner_drive' check (storage_target in ('owner_drive', 'personal_drive')),
  created_at       timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  updated_at       timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  deleted_at       timestamptz null,
  deleted_by       uuid null references public.profiles (id) on delete restrict,
  constraint files_deleted_pair check ((deleted_at is null) = (deleted_by is null))
);
create index files_feed_idx on public.files (created_at desc, id desc);
create index files_owner_feed_idx on public.files (owner_id, created_at desc, id desc);
create index files_folder_idx on public.files (folder_id) where deleted_at is null;
create index files_year_idx on public.files (academic_year_id) where academic_year_id is not null;
select private.harden_table('public.files');

create table public.file_versions (
  id           uuid primary key default gen_random_uuid(),
  file_id      uuid not null references public.files (id) on delete restrict,
  version_no   integer not null check (version_no > 0),
  mime_type    text not null check (char_length(mime_type) between 1 and 255),
  size_bytes   bigint not null check (size_bytes >= 0),
  upload_state text not null check (upload_state in ('pending', 'uploading', 'verifying', 'complete', 'failed', 'quarantined')),
  created_by   uuid not null references public.profiles (id) on delete restrict,
  created_at   timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  constraint file_versions_no_key unique (file_id, version_no)
);
select private.harden_table('public.file_versions');

-- Server-only: where the bytes live. Never selectable by a client role.
create table public.drive_objects (
  file_version_id  uuid primary key references public.file_versions (id) on delete restrict,
  drive_file_id    text not null check (char_length(drive_file_id) between 1 and 200),
  drive_md5        text null,
  drive_size_bytes bigint not null check (drive_size_bytes >= 0),
  verified_at      timestamptz not null
);
select private.harden_table('public.drive_objects');

-- Server-only: resumable upload sessions. The session URI is stored encrypted (key_id names the key) and never logged.
create table public.upload_sessions (
  id                     uuid primary key,
  file_version_id        uuid not null references public.file_versions (id) on delete restrict,
  file_id                uuid not null references public.files (id) on delete restrict,
  created_by             uuid not null references public.profiles (id) on delete restrict,
  session_uri_ciphertext text not null,
  key_id                 text not null,
  expected_size_bytes    bigint not null check (expected_size_bytes >= 0),
  expected_mime_type     text not null,
  state                  text not null check (state in ('open', 'completed', 'cancelled', 'expired', 'failed')),
  expires_at             timestamptz not null,
  created_at             timestamptz not null default date_trunc('milliseconds', clock_timestamp())
);
create unique index upload_sessions_one_open_idx on public.upload_sessions (file_version_id) where state = 'open';
create index upload_sessions_user_open_idx on public.upload_sessions (created_by) where state = 'open';
select private.harden_table('public.upload_sessions');

create table public.file_permissions (
  id              uuid primary key default gen_random_uuid(),
  file_id         uuid null references public.files (id) on delete restrict,
  folder_id       uuid null references public.folders (id) on delete restrict,
  grantee_user_id uuid not null references public.profiles (id) on delete restrict,
  access          text not null check (access in ('read', 'write')),
  granted_by      uuid not null references public.profiles (id) on delete restrict,
  granted_at      timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  expires_at      timestamptz null,
  revoked_at      timestamptz null,
  constraint file_permissions_one_target check ((file_id is null) <> (folder_id is null))
);
create unique index file_permissions_file_active_idx on public.file_permissions (file_id, grantee_user_id)
  where file_id is not null and revoked_at is null;
create unique index file_permissions_folder_active_idx on public.file_permissions (folder_id, grantee_user_id)
  where folder_id is not null and revoked_at is null;
create index file_permissions_grantee_idx on public.file_permissions (grantee_user_id) where revoked_at is null;
select private.harden_table('public.file_permissions');

create trigger files_touch before update on public.files
  for each row execute function private.touch_updated_at();
create trigger files_year_freeze before insert or update or delete on public.files
  for each row execute function private.block_if_year_archived();
create trigger folders_year_freeze before insert or update or delete on public.folders
  for each row execute function private.block_if_year_archived();

-- ---------------------------------------------------------------------------------------------
-- READ rules (mirror of access.ts for view/download, without the consumer 'reference' path).
create or replace function private.folder_chain_grant(p_user uuid, p_folder uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cur    uuid := p_folder;
  v_inherit boolean := true;
  v_depth  integer := 0;
  fo       public.folders%rowtype;
begin
  while v_cur is not null and v_depth <= 20 loop
    select * into fo from public.folders where id = v_cur;
    if not found or fo.deleted_at is not null then
      return false;
    end if;
    if v_inherit and exists (
      select 1 from public.file_permissions g
       where g.folder_id = fo.id and g.grantee_user_id = p_user and g.revoked_at is null
         and (g.expires_at is null or g.expires_at > clock_timestamp())
    ) then
      return true;
    end if;
    v_inherit := v_inherit and fo.inherit_permissions;
    v_cur := fo.parent_id;
    v_depth := v_depth + 1;
  end loop;
  return false;
end
$$;
revoke all on function private.folder_chain_grant(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function private.can_read_file(p_user uuid, p_file uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f          public.files%rowtype;
  v_status   text;
  v_servable boolean;
  v_eligible boolean;
begin
  if p_user is null or not private.is_approved(p_user) then
    return false;
  end if;
  select * into f from public.files where id = p_file;
  if not found or f.deleted_at is not null then
    return false;
  end if;
  if f.academic_year_id is not null then
    v_status := private.year_status(f.academic_year_id);
    if v_status is null then
      return false;
    end if;
  end if;
  if f.owner_id = p_user then
    if v_status = 'archived' and not private.was_year_member(p_user, f.academic_year_id) then
      return false;
    end if;
    return true;
  end if;
  select exists (select 1 from public.file_versions v where v.file_id = f.id and v.upload_state = 'complete') into v_servable;
  if not v_servable then
    return false;
  end if;
  if f.visibility = 'admin_only' then
    return private.has_permission(p_user, 'files.view_admin_only');
  end if;
  v_eligible := f.academic_year_id is null
    or (v_status = 'archived' and private.was_year_member(p_user, f.academic_year_id))
    or (v_status is distinct from 'archived' and private.is_year_member(p_user, f.academic_year_id));
  if not v_eligible then
    return false;
  end if;
  if exists (
    select 1 from public.file_permissions g
     where g.file_id = f.id and g.grantee_user_id = p_user and g.revoked_at is null
       and (g.expires_at is null or g.expires_at > clock_timestamp())
  ) then
    return true;
  end if;
  if f.visibility = 'shared' and f.folder_id is not null and private.folder_chain_grant(p_user, f.folder_id) then
    return true;
  end if;
  return f.visibility = 'class';
end
$$;
revoke all on function private.can_read_file(uuid, uuid) from public, anon;
grant execute on function private.can_read_file(uuid, uuid) to authenticated, service_role;

create or replace function private.can_read_folder(p_user uuid, p_folder uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  fo         public.folders%rowtype;
  v_status   text;
  v_eligible boolean;
begin
  if p_user is null or not private.is_approved(p_user) then
    return false;
  end if;
  select * into fo from public.folders where id = p_folder;
  if not found or fo.deleted_at is not null then
    return false;
  end if;
  if fo.academic_year_id is not null then
    v_status := private.year_status(fo.academic_year_id);
    if v_status is null then
      return false;
    end if;
  end if;
  if fo.owner_id = p_user then
    return true;
  end if;
  if fo.visibility = 'admin_only' then
    return private.has_permission(p_user, 'files.view_admin_only');
  end if;
  if fo.visibility = 'private' then
    return false;
  end if;
  v_eligible := fo.academic_year_id is null
    or (v_status = 'archived' and private.was_year_member(p_user, fo.academic_year_id))
    or (v_status is distinct from 'archived' and private.is_year_member(p_user, fo.academic_year_id));
  if not v_eligible then
    return false;
  end if;
  if fo.visibility = 'class' then
    return true;
  end if;
  return private.folder_chain_grant(p_user, fo.id);
end
$$;
revoke all on function private.can_read_folder(uuid, uuid) from public, anon;
grant execute on function private.can_read_folder(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Policies: clients may only READ. No insert/update/delete grant exists for any client role.
create policy b_approved on public.folders as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy folders_read on public.folders for select to authenticated
  using (private.can_read_folder((select auth.uid()), id));
grant select (id, parent_id, academic_year_id, owner_id, name, visibility, inherit_permissions, created_at, deleted_at)
  on public.folders to authenticated;

create policy b_approved on public.files as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy files_read on public.files for select to authenticated
  using (private.can_read_file((select auth.uid()), id));
grant select (id, owner_id, folder_id, academic_year_id, purpose, display_name, visibility, storage_target, created_at, updated_at, deleted_at, deleted_by)
  on public.files to authenticated;

create policy b_approved on public.file_versions as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy file_versions_read on public.file_versions for select to authenticated
  using (private.can_read_file((select auth.uid()), file_id)
         and (upload_state = 'complete' or created_by = (select auth.uid())));
grant select (id, file_id, version_no, mime_type, size_bytes, upload_state, created_by, created_at)
  on public.file_versions to authenticated;

create policy b_approved on public.file_permissions as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy file_permissions_read on public.file_permissions for select to authenticated
  using (grantee_user_id = (select auth.uid()) or granted_by = (select auth.uid()));
grant select (id, file_id, folder_id, grantee_user_id, access, granted_by, granted_at, expires_at, revoked_at)
  on public.file_permissions to authenticated;

-- drive_objects and upload_sessions: RLS on, no policy, no grant => server-only (ops.* / service role only).

create or replace function private.grant_json(g public.file_permissions)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', g.id,
    'kind', case when g.file_id is not null then 'file' else 'folder' end,
    'target_id', coalesce(g.file_id, g.folder_id),
    'grantee_user_id', g.grantee_user_id,
    'access', g.access,
    'granted_by', g.granted_by,
    'granted_at', g.granted_at,
    'expires_at', g.expires_at,
    'revoked_at', g.revoked_at
  )
$$;
revoke all on function private.grant_json(public.file_permissions) from public, anon, authenticated, service_role;


-- ---------------------------------------------------------------------------------------------
-- ops.files_*: the only write path (and the policy-authoritative lookups). Service role only.

create or replace function ops.files_insert_file(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.files (id, owner_id, folder_id, academic_year_id, purpose, display_name, visibility, storage_target, created_at, updated_at)
  values ((p->>'id')::uuid, (p->>'owner_id')::uuid, nullif(p->>'folder_id', '')::uuid, nullif(p->>'academic_year_id', '')::uuid,
          p->>'purpose', p->>'display_name', p->>'visibility', coalesce(p->>'storage_target', 'owner_drive'),
          nullif(p->>'created_at', '')::timestamptz, nullif(p->>'updated_at', '')::timestamptz)
  on conflict (id) do nothing;
  return (select to_jsonb(f) from public.files f where f.id = (p->>'id')::uuid);
end
$$;
revoke all on function ops.files_insert_file(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_insert_file(jsonb) to service_role;

create or replace function ops.files_get_file(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(f) from public.files f where f.id = p_id);
end
$$;
revoke all on function ops.files_get_file(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_file(uuid) to service_role;

create or replace function ops.files_update_file(p_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.files f set
    display_name = case when p_patch ? 'display_name' then p_patch->>'display_name' else f.display_name end,
    folder_id    = case when p_patch ? 'folder_id' then nullif(p_patch->>'folder_id', '')::uuid else f.folder_id end,
    visibility   = case when p_patch ? 'visibility' then p_patch->>'visibility' else f.visibility end,
    deleted_at   = case when p_patch ? 'deleted_at' then nullif(p_patch->>'deleted_at', '')::timestamptz else f.deleted_at end,
    deleted_by   = case when p_patch ? 'deleted_by' then nullif(p_patch->>'deleted_by', '')::uuid else f.deleted_by end
   where f.id = p_id;
  if not found then
    raise exception 'file not found' using errcode = 'P0002';
  end if;
end
$$;
revoke all on function ops.files_update_file(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_update_file(uuid, jsonb) to service_role;

create or replace function ops.files_count_in_folder(p_folder uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select count(*) from public.files f where f.folder_id = p_folder and f.deleted_at is null);
end
$$;
revoke all on function ops.files_count_in_folder(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_count_in_folder(uuid) to service_role;

create or replace function ops.files_insert_version(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year uuid;
begin
  select f.academic_year_id into v_year from public.files f where f.id = (p->>'file_id')::uuid;
  if v_year is not null and private.year_status(v_year) = 'archived' then
    raise exception 'ARCHIVE_READ_ONLY: academic year is archived' using errcode = '55000';
  end if;
  insert into public.file_versions (id, file_id, version_no, mime_type, size_bytes, upload_state, created_by, created_at)
  values ((p->>'id')::uuid, (p->>'file_id')::uuid, (p->>'version_no')::integer, p->>'mime_type', (p->>'size_bytes')::bigint,
          p->>'upload_state', (p->>'created_by')::uuid, nullif(p->>'created_at', '')::timestamptz)
  on conflict (id) do nothing;
  return (select to_jsonb(v) from public.file_versions v where v.id = (p->>'id')::uuid);
end
$$;
revoke all on function ops.files_insert_version(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_insert_version(jsonb) to service_role;

create or replace function ops.files_get_version(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(v) from public.file_versions v where v.id = p_id);
end
$$;
revoke all on function ops.files_get_version(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_version(uuid) to service_role;

create or replace function ops.files_list_versions(p_file uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((select jsonb_agg(to_jsonb(v) order by v.version_no) from public.file_versions v where v.file_id = p_file), '[]'::jsonb);
end
$$;
revoke all on function ops.files_list_versions(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_list_versions(uuid) to service_role;

create or replace function ops.files_update_version(p_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.file_versions v set
    upload_state = case when p_patch ? 'upload_state' then p_patch->>'upload_state' else v.upload_state end,
    mime_type    = case when p_patch ? 'mime_type' then p_patch->>'mime_type' else v.mime_type end,
    size_bytes   = case when p_patch ? 'size_bytes' then (p_patch->>'size_bytes')::bigint else v.size_bytes end
   where v.id = p_id;
  if not found then
    raise exception 'file version not found' using errcode = 'P0002';
  end if;
end
$$;
revoke all on function ops.files_update_version(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_update_version(uuid, jsonb) to service_role;

create or replace function ops.files_get_drive_object(p_version uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(d) from public.drive_objects d where d.file_version_id = p_version);
end
$$;
revoke all on function ops.files_get_drive_object(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_drive_object(uuid) to service_role;

create or replace function ops.files_sum_complete_bytes(p_user uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select sum(v.size_bytes) from public.file_versions v join public.files f on f.id = v.file_id
     where f.owner_id = p_user and f.deleted_at is null and v.upload_state = 'complete'
  ), 0);
end
$$;
revoke all on function ops.files_sum_complete_bytes(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_sum_complete_bytes(uuid) to service_role;

create or replace function ops.files_commit_verified_upload(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_file uuid;
begin
  update public.file_versions v set
    upload_state = 'complete', mime_type = p->>'detected_mime_type', size_bytes = (p->>'size_bytes')::bigint
   where v.id = (p->>'version_id')::uuid
  returning v.file_id into v_file;
  if v_file is null then
    raise exception 'file version not found' using errcode = 'P0002';
  end if;
  insert into public.drive_objects (file_version_id, drive_file_id, drive_md5, drive_size_bytes, verified_at)
  values ((p->>'version_id')::uuid, p->>'drive_file_id', nullif(p->>'drive_md5', ''), (p->>'drive_size_bytes')::bigint,
          nullif(p->>'verified_at', '')::timestamptz)
  on conflict (file_version_id) do nothing;
  update public.upload_sessions s set state = 'completed' where s.id = (p->>'session_id')::uuid and s.state = 'open';
  update public.files f set updated_at = nullif(p->>'updated_at', '')::timestamptz where f.id = v_file;
end
$$;
revoke all on function ops.files_commit_verified_upload(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_commit_verified_upload(jsonb) to service_role;

create or replace function ops.files_insert_session(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.upload_sessions (id, file_version_id, file_id, created_by, session_uri_ciphertext, key_id,
                                      expected_size_bytes, expected_mime_type, state, expires_at, created_at)
  values ((p->>'id')::uuid, (p->>'file_version_id')::uuid, (p->>'file_id')::uuid, (p->>'created_by')::uuid,
          p->>'session_uri_ciphertext', p->>'key_id', (p->>'expected_size_bytes')::bigint, p->>'expected_mime_type',
          p->>'state', nullif(p->>'expires_at', '')::timestamptz, nullif(p->>'created_at', '')::timestamptz)
  on conflict (id) do nothing;
  return (select to_jsonb(s) from public.upload_sessions s where s.id = (p->>'id')::uuid);
end
$$;
revoke all on function ops.files_insert_session(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_insert_session(jsonb) to service_role;

create or replace function ops.files_get_session(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(s) from public.upload_sessions s where s.id = p_id);
end
$$;
revoke all on function ops.files_get_session(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_session(uuid) to service_role;

create or replace function ops.files_find_open_session(p_version uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(s) from public.upload_sessions s where s.file_version_id = p_version and s.state = 'open');
end
$$;
revoke all on function ops.files_find_open_session(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_find_open_session(uuid) to service_role;

create or replace function ops.files_set_session_state(p_id uuid, p_state text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.upload_sessions s set state = p_state where s.id = p_id;
  if not found then
    raise exception 'upload session not found' using errcode = 'P0002';
  end if;
end
$$;
revoke all on function ops.files_set_session_state(uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.files_set_session_state(uuid, text) to service_role;

create or replace function ops.files_count_open_sessions(p_user uuid, p_now timestamptz)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select count(*) from public.upload_sessions s where s.created_by = p_user and s.state = 'open' and s.expires_at > p_now);
end
$$;
revoke all on function ops.files_count_open_sessions(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.files_count_open_sessions(uuid, timestamptz) to service_role;

create or replace function ops.files_list_expired_sessions(p_now timestamptz, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.expires_at, x.id)
      from (select s.* from public.upload_sessions s where s.state = 'open' and s.expires_at <= p_now
             order by s.expires_at, s.id limit greatest(p_limit, 0)) x
  ), '[]'::jsonb);
end
$$;
revoke all on function ops.files_list_expired_sessions(timestamptz, integer) from public, anon, authenticated, service_role;
grant execute on function ops.files_list_expired_sessions(timestamptz, integer) to service_role;

create or replace function ops.files_insert_folder(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.folders (id, parent_id, academic_year_id, owner_id, name, visibility, inherit_permissions, created_at)
  values ((p->>'id')::uuid, nullif(p->>'parent_id', '')::uuid, nullif(p->>'academic_year_id', '')::uuid, (p->>'owner_id')::uuid,
          p->>'name', p->>'visibility', coalesce((p->>'inherit_permissions')::boolean, false), nullif(p->>'created_at', '')::timestamptz)
  on conflict (id) do nothing;
  return (select to_jsonb(f) from public.folders f where f.id = (p->>'id')::uuid);
end
$$;
revoke all on function ops.files_insert_folder(jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_insert_folder(jsonb) to service_role;

create or replace function ops.files_get_folder(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (select to_jsonb(f) from public.folders f where f.id = p_id);
end
$$;
revoke all on function ops.files_get_folder(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_folder(uuid) to service_role;

create or replace function ops.files_list_children(p_parent uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at, f.id)
                     from public.folders f where f.parent_id = p_parent and f.deleted_at is null), '[]'::jsonb);
end
$$;
revoke all on function ops.files_list_children(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_list_children(uuid) to service_role;

create or replace function ops.files_update_folder(p_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.folders f set
    name                = case when p_patch ? 'name' then p_patch->>'name' else f.name end,
    parent_id           = case when p_patch ? 'parent_id' then nullif(p_patch->>'parent_id', '')::uuid else f.parent_id end,
    visibility          = case when p_patch ? 'visibility' then p_patch->>'visibility' else f.visibility end,
    inherit_permissions = case when p_patch ? 'inherit_permissions' then (p_patch->>'inherit_permissions')::boolean else f.inherit_permissions end,
    deleted_at          = case when p_patch ? 'deleted_at' then nullif(p_patch->>'deleted_at', '')::timestamptz else f.deleted_at end
   where f.id = p_id;
  if not found then
    raise exception 'folder not found' using errcode = 'P0002';
  end if;
end
$$;
revoke all on function ops.files_update_folder(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function ops.files_update_folder(uuid, jsonb) to service_role;

create or replace function ops.files_sibling_name_exists(p_parent uuid, p_year uuid, p_name text, p_exclude uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1 from public.folders f
     where f.deleted_at is null and lower(f.name) = lower(p_name)
       and f.parent_id is not distinct from p_parent
       and f.academic_year_id is not distinct from p_year
       and (p_exclude is null or f.id <> p_exclude)
  );
end
$$;
revoke all on function ops.files_sibling_name_exists(uuid, uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.files_sibling_name_exists(uuid, uuid, text, uuid) to service_role;

create or replace function ops.files_list_active_grants(p_kind text, p_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(private.grant_json(g) order by g.granted_at, g.id) from public.file_permissions g
     where ((p_kind = 'file' and g.file_id = p_id) or (p_kind = 'folder' and g.folder_id = p_id))
       and g.revoked_at is null and (g.expires_at is null or g.expires_at > p_now)
  ), '[]'::jsonb);
end
$$;
revoke all on function ops.files_list_active_grants(text, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.files_list_active_grants(text, uuid, timestamptz) to service_role;

create or replace function ops.files_get_active_grant(p_kind text, p_id uuid, p_user uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return (
    select private.grant_json(g) from public.file_permissions g
     where ((p_kind = 'file' and g.file_id = p_id) or (p_kind = 'folder' and g.folder_id = p_id))
       and g.grantee_user_id = p_user and g.revoked_at is null and (g.expires_at is null or g.expires_at > p_now)
  );
end
$$;
revoke all on function ops.files_get_active_grant(text, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.files_get_active_grant(text, uuid, uuid, timestamptz) to service_role;

create or replace function ops.files_list_granted_targets(p_user uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', case when g.file_id is not null then 'file' else 'folder' end,
                                        'id', coalesce(g.file_id, g.folder_id)) order by g.granted_at, g.id)
      from public.file_permissions g
     where g.grantee_user_id = p_user and g.revoked_at is null and (g.expires_at is null or g.expires_at > p_now)
  ), '[]'::jsonb);
end
$$;
revoke all on function ops.files_list_granted_targets(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.files_list_granted_targets(uuid, timestamptz) to service_role;

create or replace function ops.files_replace_grants(p_kind text, p_id uuid, p_next jsonb, p_revoked_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keep    uuid[];
  v_revoked integer := 0;
  v_added   integer := 0;
  v_row     jsonb;
  v_exist   public.file_permissions%rowtype;
begin
  if p_kind not in ('file', 'folder') then
    raise exception 'bad target kind' using errcode = '22023';
  end if;
  select coalesce(array_agg((e->>'grantee_user_id')::uuid), '{}') into v_keep from jsonb_array_elements(p_next) e;

  select count(*) into v_revoked from public.file_permissions g
   where ((p_kind = 'file' and g.file_id = p_id) or (p_kind = 'folder' and g.folder_id = p_id))
     and g.revoked_at is null and (g.expires_at is null or g.expires_at > p_revoked_at)
     and not (g.grantee_user_id = any (v_keep));

  update public.file_permissions g set revoked_at = p_revoked_at
   where ((p_kind = 'file' and g.file_id = p_id) or (p_kind = 'folder' and g.folder_id = p_id))
     and g.revoked_at is null
     and (not (g.grantee_user_id = any (v_keep)) or (g.expires_at is not null and g.expires_at <= p_revoked_at));

  for v_row in select e from jsonb_array_elements(p_next) e loop
    select * into v_exist from public.file_permissions g
     where ((p_kind = 'file' and g.file_id = p_id) or (p_kind = 'folder' and g.folder_id = p_id))
       and g.grantee_user_id = (v_row->>'grantee_user_id')::uuid and g.revoked_at is null;
    if not found then
      insert into public.file_permissions (id, file_id, folder_id, grantee_user_id, access, granted_by, granted_at, expires_at)
      values (coalesce(nullif(v_row->>'id', '')::uuid, gen_random_uuid()),
              case when p_kind = 'file' then p_id end, case when p_kind = 'folder' then p_id end,
              (v_row->>'grantee_user_id')::uuid, v_row->>'access', (v_row->>'granted_by')::uuid,
              nullif(v_row->>'granted_at', '')::timestamptz, nullif(v_row->>'expires_at', '')::timestamptz);
      v_added := v_added + 1;
    elsif v_exist.access is distinct from v_row->>'access'
       or v_exist.expires_at is distinct from nullif(v_row->>'expires_at', '')::timestamptz then
      update public.file_permissions set access = v_row->>'access', expires_at = nullif(v_row->>'expires_at', '')::timestamptz
       where id = v_exist.id;
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'revoked', v_revoked);
end
$$;
revoke all on function ops.files_replace_grants(text, uuid, jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.files_replace_grants(text, uuid, jsonb, timestamptz) to service_role;
