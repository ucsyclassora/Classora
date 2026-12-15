-- 0004 — append-only audit log + private.record_audit; registration is audited from here on.
-- Preconditions: 0003. Row-count impact: none. Verification: tests 004.
-- academic_year_id FK is added in 0008 (academic_years does not exist yet).

create table public.audit_events (
  id               bigint generated always as identity primary key,
  occurred_at      timestamptz not null default now(),
  actor_type       text not null check (actor_type in ('user', 'system')),
  actor_id         uuid null references public.profiles (id) on delete restrict,
  actor_role       text null,
  action           text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$' and char_length(action) <= 100),
  target_type      text null check (target_type is null or char_length(target_type) <= 100),
  target_id        text null check (target_id is null or char_length(target_id) <= 200),
  academic_year_id uuid null,
  outcome          text not null check (outcome in ('success', 'denied', 'failed')),
  reason           text null check (reason is null or char_length(reason) <= 500),
  metadata         jsonb not null default '{}'::jsonb check (pg_column_size(metadata) < 8192),
  request_id       text null check (request_id is null or char_length(request_id) <= 100),
  constraint audit_actor_consistent check ((actor_type = 'user') = (actor_id is not null))
);

create index audit_events_occurred_idx on public.audit_events (occurred_at desc);
create index audit_events_actor_idx on public.audit_events (actor_id, occurred_at desc);
create index audit_events_target_idx on public.audit_events (target_type, target_id, occurred_at desc);
create index audit_events_action_idx on public.audit_events (action, occurred_at desc);

select private.harden_table('public.audit_events');
-- SELECT is policy-gated on `audit.view` (policy added in 0006). No INSERT/UPDATE/DELETE/TRUNCATE for any role.
grant select on public.audit_events to authenticated;

create trigger audit_events_immutable_rows before update or delete on public.audit_events
  for each row execute function private.immutable_row();
create trigger audit_events_immutable_truncate before truncate on public.audit_events
  for each statement execute function private.immutable_row();

-- Redact by key name (defence in depth; TypeScript redacts as well). Non-objects collapse to {}.
create or replace function private.redact_metadata(p_meta jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_meta is null or pg_catalog.jsonb_typeof(p_meta) <> 'object' then '{}'::jsonb
    else coalesce((
      select pg_catalog.jsonb_object_agg(
        t.k,
        case
          when t.k ~* '(password|passwd|token|secret|authorization|cookie|api_?key|email|drive_file_id|session_uri|refresh)'
            then pg_catalog.to_jsonb('[redacted]'::text)
          else t.v
        end)
      from pg_catalog.jsonb_each(p_meta) as t(k, v)
    ), '{}'::jsonb)
  end
$$;
revoke all on function private.redact_metadata(jsonb) from public, anon, authenticated, service_role;

-- The ONLY insert path into audit_events. Called by ops.* functions/triggers in the same transaction
-- as the change they describe, so the audit row and the change commit (or roll back) together.
create or replace function private.record_audit(
  p_actor_id         uuid,
  p_action           text,
  p_target_type      text default null,
  p_target_id        text default null,
  p_academic_year_id uuid default null,
  p_outcome          text default 'success',
  p_reason           text default null,
  p_metadata         jsonb default '{}'::jsonb,
  p_request_id       text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_id   bigint;
begin
  if p_actor_id is not null then
    select p.role::text into v_role from public.profiles p where p.id = p_actor_id;
  end if;
  insert into public.audit_events
    (actor_type, actor_id, actor_role, action, target_type, target_id, academic_year_id,
     outcome, reason, metadata, request_id)
  values
    (case when p_actor_id is null then 'system' else 'user' end, p_actor_id, v_role, p_action,
     p_target_type, p_target_id, p_academic_year_id, p_outcome, p_reason,
     private.redact_metadata(p_metadata), p_request_id)
  returning id into v_id;
  return v_id;
end
$$;
revoke all on function private.record_audit(uuid, text, text, text, uuid, text, text, jsonb, text)
  from public, anon, authenticated, service_role;

-- Application-layer audit (module services). Same insert path; callable by service_role only.
create or replace function ops.record_app_audit(
  p_actor_id         uuid,
  p_action           text,
  p_target_type      text default null,
  p_target_id        text default null,
  p_academic_year_id uuid default null,
  p_outcome          text default 'success',
  p_reason           text default null,
  p_metadata         jsonb default '{}'::jsonb,
  p_request_id       text default null
)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select private.record_audit(p_actor_id, p_action, p_target_type, p_target_id, p_academic_year_id,
                              p_outcome, p_reason, p_metadata, p_request_id)
$$;
revoke all on function ops.record_app_audit(uuid, text, text, text, uuid, text, text, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function ops.record_app_audit(uuid, text, text, text, uuid, text, text, jsonb, text)
  to service_role;

-- Replace the registration trigger function so signup is audited (system actor, user id only).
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
  perform private.record_audit(null, 'identity.registration.created', 'profile', new.id::text);
  return new;
end
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated, service_role;
