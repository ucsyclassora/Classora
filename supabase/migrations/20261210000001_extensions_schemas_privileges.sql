-- 0001 — extensions, schemas, default-privilege lockdown, shared helper functions.
-- Owner: Account 1 (Member 1). Local/dev only. Never run against production without Owner review.
-- Preconditions : fresh Supabase database (supabase db reset). Roles anon/authenticated/service_role exist.
-- Row-count impact: none (no data).
-- Verification  : supabase/tests/database/001_foundation_structure.sql
-- Forward-recovery: functions are CREATE OR REPLACE; schemas/extensions use IF NOT EXISTS.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- `private`: SECURITY DEFINER helpers used by policies/triggers. NOT in the exposed API schema list.
-- `ops`    : named, audited, server-only functions. EXECUTE is granted to service_role only.
create schema if not exists private;
create schema if not exists ops;

revoke all on schema private from public, anon, authenticated, service_role;
revoke all on schema ops from public, anon, authenticated, service_role;
-- RLS policy expressions run with the caller's privileges, so policy helpers need USAGE on `private`.
grant usage on schema private to authenticated, service_role;
grant usage on schema ops to service_role;

-- Do not rely on Supabase default privileges (D-036): new objects start with NO client access.
alter default privileges revoke execute on functions from public;
do $$
begin
  alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
  alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
  alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
exception when insufficient_privilege then
  raise warning 'could not alter default privileges for the current role; every migration also revokes explicitly per object';
end $$;
do $$
begin
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated, service_role;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated, service_role;
  alter default privileges for role supabase_admin in schema public revoke all on functions from anon, authenticated, service_role;
exception when others then
  raise notice 'supabase_admin default privileges not altered (%): per-object revokes still apply', sqlerrm;
end $$;

-- Belt and braces for anything that already exists in public (nothing on a fresh DB).
revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Helper: every public table is created through this so RLS is on and no client privilege exists
-- until a migration grants the minimum explicitly (deny-all until policies exist).
create or replace function private.harden_table(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format('alter table %s enable row level security', p_table);
  execute format('revoke all on table %s from public, anon, authenticated, service_role', p_table);
end
$$;
revoke all on function private.harden_table(regclass) from public, anon, authenticated, service_role;

-- Generic updated_at maintenance.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.touch_updated_at() from public, anon, authenticated, service_role;

-- Append-only / immutable rows (UPDATE, DELETE and TRUNCATE all rejected for every role).
create or replace function private.immutable_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only (% rejected)', tg_table_name, tg_op using errcode = '55000';
end
$$;
revoke all on function private.immutable_row() from public, anon, authenticated, service_role;

-- True only while executing inside a SECURITY DEFINER function owned by the owner of schema `ops`.
-- Trigger functions that guard privileged columns are SECURITY INVOKER, so `current_user` is the role
-- that issued the statement: `authenticated`/`service_role` => false; an ops.* function => true.
create or replace function private.is_ops_context()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user = (
    select pg_catalog.pg_get_userbyid(n.nspowner)
    from pg_catalog.pg_namespace n
    where n.nspname = 'ops'
  )
$$;
revoke all on function private.is_ops_context() from public, anon;
grant execute on function private.is_ops_context() to authenticated, service_role;

-- Uniform result envelope returned by ops.* functions (mapped to Result<T, AppError> in TypeScript).
create or replace function private.ops_ok(p_data jsonb default '{}'::jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('ok', true, 'data', p_data) $$;

create or replace function private.ops_fail(p_code text, p_message text)
returns jsonb
language sql
immutable
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('ok', false, 'code', p_code, 'message', p_message) $$;
revoke all on function private.ops_ok(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.ops_fail(text, text) from public, anon, authenticated, service_role;
