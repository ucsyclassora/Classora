-- 0013 — In-app notifications and per-user preferences.
-- Preconditions: 0006 (private.is_approved), 0007 (ops schema conventions).
-- Row-count impact: none (new empty tables). Verification: supabase/tests/database/011_notifications.sql.
-- Rows are INSERTED only by the server through ops.insert_notification (service role, idempotent on (recipient, dedupe_key)).
-- Clients may read their own rows and set `read_at` on them; nothing else. Payloads are metadata only (D-024): < 2048 bytes.
-- Forward-recovery: additive only; to change a rule add a new migration, never edit this one.

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  type         text not null check (type in (
    'account.approved', 'account.rejected', 'account.suspended', 'assignment.published', 'assignment.due_soon',
    'grade.released', 'event.created', 'event.reminder', 'message.new', 'announcement')),
  entity_type  text null check (entity_type is null or char_length(entity_type) <= 40),
  entity_id    uuid null,
  payload      jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) < 2048),
  dedupe_key   text not null check (char_length(dedupe_key) between 1 and 200),
  read_at      timestamptz null,
  -- Millisecond precision: the API cursor is an ISO-8601 (ms) instant, so keyset paging must not compare µs against ms.
  created_at   timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  constraint notifications_dedupe unique (recipient_id, dedupe_key)
);
create index notifications_feed_idx on public.notifications (recipient_id, created_at desc, id desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;
select private.harden_table('public.notifications');

create policy b_approved on public.notifications as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy notifications_select_own on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create table public.notification_preferences (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  category   text not null check (category in (
    'account.approved', 'account.rejected', 'account.suspended', 'assignment.published', 'assignment.due_soon',
    'grade.released', 'event.created', 'event.reminder', 'message.new', 'announcement')),
  channel    text not null check (channel in ('in_app', 'email', 'push')),
  enabled    boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, category, channel)
);
select private.harden_table('public.notification_preferences');
create trigger notification_preferences_touch before update on public.notification_preferences
  for each row execute function private.touch_updated_at();

create policy b_approved on public.notification_preferences as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy notification_preferences_own on public.notification_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert (user_id, category, channel, enabled), update (enabled), delete on public.notification_preferences to authenticated;

-- Server-only, idempotent insert. Returns true when a row was created, false when (recipient, dedupe_key) already existed.
create or replace function ops.insert_notification(
  p_id uuid, p_recipient uuid, p_type text, p_entity_type text, p_entity_id uuid,
  p_payload jsonb, p_dedupe_key text, p_created_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.notifications (id, recipient_id, type, entity_type, entity_id, payload, dedupe_key, created_at)
  values (p_id, p_recipient, p_type, p_entity_type, p_entity_id, coalesce(p_payload, '{}'::jsonb), p_dedupe_key,
          date_trunc('milliseconds', coalesce(p_created_at, clock_timestamp())))
  on conflict (recipient_id, dedupe_key) do nothing
  returning id into v_id;
  return v_id is not null;
end
$$;
revoke all on function ops.insert_notification(uuid, uuid, text, text, uuid, jsonb, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function ops.insert_notification(uuid, uuid, text, text, uuid, jsonb, text, timestamptz) to service_role;
