-- 0014 — Chat: conversations (class / subject / private), messages, read state, attachments.
-- Preconditions: 0006 (private.is_approved), 0008 (years, memberships, subjects, enrollments, block_if_year_archived).
-- Row-count impact: creates one class conversation (+ one per subject) for an already ACTIVE year; otherwise none.
-- Verification: supabase/tests/database/012_chat.sql (NOT YET EXECUTED against a real Postgres in the authoring session).
-- Writes are server-side only: every mutation goes through an ops.* function (service role). Clients can only READ what
-- private.can_access_conversation allows (D-028 windows). Owner and admins have NO read path into conversations.
-- Ordering: messages.seq / created_at are assigned under a per-conversation counter row lock, so commit order equals
-- (created_at, id) order — a client that fetched "latest" can never miss a row that commits later with an earlier key.
-- Forward-recovery: additive only; to change a rule add a new migration, never edit this one.

create table public.conversations (
  id               uuid primary key default gen_random_uuid(),
  type             text not null check (type in ('class', 'subject', 'private')),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  subject_id       uuid null,
  user_low         uuid null references public.profiles (id) on delete restrict,
  user_high        uuid null references public.profiles (id) on delete restrict,
  created_at       timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  constraint conversations_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint conversations_id_year_key unique (id, academic_year_id),
  constraint conversations_shape check (
    (type = 'class' and subject_id is null and user_low is null and user_high is null)
    or (type = 'subject' and subject_id is not null and user_low is null and user_high is null)
    or (type = 'private' and subject_id is null and user_low is not null and user_high is not null and user_low < user_high)
  )
);
-- Natural keys: findOrCreate is atomic because the database refuses a second row.
create unique index conversations_class_idx on public.conversations (academic_year_id) where type = 'class';
create unique index conversations_subject_idx on public.conversations (subject_id) where type = 'subject';
create unique index conversations_private_idx on public.conversations (academic_year_id, user_low, user_high) where type = 'private';
create index conversations_private_high_idx on public.conversations (user_high, academic_year_id) where type = 'private';
select private.harden_table('public.conversations');

-- Server-only: per-conversation sequence and last timestamp (row lock = ordering guarantee).
create table public.conversation_counters (
  conversation_id uuid primary key references public.conversations (id) on delete restrict,
  last_seq        bigint not null check (last_seq >= 0),
  last_created_at timestamptz not null
);
select private.harden_table('public.conversation_counters');

create table public.messages (
  id                  uuid primary key default gen_random_uuid(),
  conversation_id     uuid not null,
  academic_year_id    uuid not null,
  sender_id           uuid not null references public.profiles (id) on delete restrict,
  client_message_id   text not null check (char_length(client_message_id) between 1 and 100),
  payload_fingerprint text not null check (char_length(payload_fingerprint) between 1 and 200),
  body                text not null check (char_length(body) <= 4000),
  seq                 bigint not null check (seq > 0),
  created_at          timestamptz not null,
  edited_at           timestamptz null,
  deleted_at          timestamptz null,
  deleted_by          uuid null references public.profiles (id) on delete restrict,
  constraint messages_conversation_fk foreign key (conversation_id, academic_year_id)
    references public.conversations (id, academic_year_id) on delete restrict,
  constraint messages_client_key unique (conversation_id, sender_id, client_message_id),
  constraint messages_seq_key unique (conversation_id, seq),
  constraint messages_deleted_pair check ((deleted_at is null) = (deleted_by is null)),
  constraint messages_deleted_body check (deleted_at is null or body = '[deleted]')
);
create index messages_feed_idx on public.messages (conversation_id, created_at desc, id desc);
select private.harden_table('public.messages');

-- Server-only: previous bodies of edited messages (D-017: revisions are never shown to clients).
create table public.message_revisions (
  id            uuid primary key default gen_random_uuid(),
  message_id    uuid not null references public.messages (id) on delete restrict,
  previous_body text not null,
  revised_by    uuid not null references public.profiles (id) on delete restrict,
  revised_at    timestamptz not null
);
create index message_revisions_message_idx on public.message_revisions (message_id);
select private.harden_table('public.message_revisions');

-- file_id has no foreign key yet: the files tables arrive in a later migration, which adds the constraint.
create table public.message_attachments (
  message_id uuid not null references public.messages (id) on delete restrict,
  file_id    uuid not null,
  position   smallint not null default 0 check (position >= 0),
  primary key (message_id, file_id)
);
create index message_attachments_file_idx on public.message_attachments (file_id);
select private.harden_table('public.message_attachments');

create table public.conversation_user_state (
  conversation_id      uuid not null references public.conversations (id) on delete restrict,
  user_id              uuid not null references public.profiles (id) on delete restrict,
  last_read_message_id uuid not null references public.messages (id) on delete restrict,
  last_read_seq        bigint not null check (last_read_seq > 0),
  last_read_message_at timestamptz not null,
  last_read_at         timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
select private.harden_table('public.conversation_user_state');

-- Archived years are read-only for EVERY caller, including the service role (ADR-016).
create trigger conversations_year_freeze before insert or update or delete on public.conversations
  for each row execute function private.block_if_year_archived();
create trigger messages_year_freeze before insert or update or delete on public.messages
  for each row execute function private.block_if_year_archived();

-- ---------------------------------------------------------------------------------------------
-- The single access rule (mirrors src/modules/communication/access.ts). p_created_at limits a MESSAGE read to the
-- member's window in an archived year (D-028): nothing created after they (or their enrolment) ended is visible.
create or replace function private.can_access_conversation(p_user uuid, p_conversation uuid, p_created_at timestamptz default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c        public.conversations%rowtype;
  v_status text;
  v_has    boolean;
  v_open   boolean;
  v_end    timestamptz;
  v_cut    timestamptz;
  v_e_cut  timestamptz;
begin
  select * into c from public.conversations where id = p_conversation;
  if not found then
    return false;
  end if;
  if c.type = 'private' and p_user is distinct from c.user_low and p_user is distinct from c.user_high then
    return false;
  end if;
  v_status := private.year_status(c.academic_year_id);
  if v_status is null or v_status = 'planned' then
    return false;
  end if;
  if v_status = 'active' then
    if not private.is_year_member(p_user, c.academic_year_id) then
      return false;
    end if;
    if c.type = 'subject' and not private.is_enrolled(p_user, c.subject_id) then
      return false;
    end if;
    return true;
  end if;

  -- archived: historical members only, limited to their window
  select count(*) > 0, coalesce(bool_or(m.ended_at is null), false), max(m.ended_at)
    into v_has, v_open, v_end
    from public.academic_year_memberships m
   where m.user_id = p_user and m.academic_year_id = c.academic_year_id;
  if not v_has then
    return false;
  end if;
  v_cut := case when v_open then null else v_end end;
  if c.type = 'subject' then
    select count(*) > 0, coalesce(bool_or(e.ended_at is null), false), max(e.ended_at)
      into v_has, v_open, v_end
      from public.subject_enrollments e
     where e.user_id = p_user and e.subject_id = c.subject_id;
    if not v_has then
      return false;
    end if;
    v_e_cut := case when v_open then null else v_end end;
    v_cut := least(v_cut, v_e_cut); -- LEAST ignores NULL (= "no limit")
  end if;
  return p_created_at is null or v_cut is null or p_created_at <= v_cut;
end
$$;
revoke all on function private.can_access_conversation(uuid, uuid, timestamptz) from public, anon;
grant execute on function private.can_access_conversation(uuid, uuid, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- RLS: restrictive approved gate + read-only, window-aware visibility. No client write privilege exists.
create policy b_approved on public.conversations as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy conversations_select on public.conversations for select to authenticated
  using (private.can_access_conversation((select auth.uid()), id));
grant select on public.conversations to authenticated;

create policy b_approved on public.messages as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy messages_select on public.messages for select to authenticated
  using (private.can_access_conversation((select auth.uid()), conversation_id, created_at));
-- payload_fingerprint is deliberately not selectable.
grant select (id, conversation_id, academic_year_id, sender_id, client_message_id, body, seq, created_at, edited_at, deleted_at, deleted_by)
  on public.messages to authenticated;

create policy b_approved on public.message_attachments as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
-- The subquery runs under the caller's own messages policy, so it inherits the window rule.
create policy message_attachments_select on public.message_attachments for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_attachments.message_id));
grant select on public.message_attachments to authenticated;

create policy b_approved on public.conversation_user_state as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));
create policy conversation_user_state_select on public.conversation_user_state for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.conversation_user_state to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row -> jsonb helpers (server side only).
create or replace function private.message_json(p_id uuid, p_created boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'created', p_created,
    'message', jsonb_build_object(
      'id', m.id, 'conversation_id', m.conversation_id, 'sender_id', m.sender_id,
      'client_message_id', m.client_message_id, 'payload_fingerprint', m.payload_fingerprint, 'body', m.body,
      'seq', m.seq, 'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted_at', m.deleted_at,
      'deleted_by', m.deleted_by,
      'attachment_file_ids', coalesce(
        (select jsonb_agg(a.file_id order by a.position) from public.message_attachments a where a.message_id = m.id),
        '[]'::jsonb)
    )
  )
  from public.messages m where m.id = p_id
$$;
revoke all on function private.message_json(uuid, boolean) from public, anon, authenticated, service_role;

create or replace function private.conversation_json(p_id uuid, p_created boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'created', p_created,
    'conversation', jsonb_build_object(
      'id', c.id, 'type', c.type, 'academic_year_id', c.academic_year_id, 'subject_id', c.subject_id,
      'user_low', c.user_low, 'user_high', c.user_high, 'created_at', c.created_at)
  )
  from public.conversations c where c.id = p_id
$$;
revoke all on function private.conversation_json(uuid, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- ops: atomic find-or-create on the natural key (the partial unique indexes decide the race).
create or replace function ops.find_or_create_conversation(
  p_id uuid, p_type text, p_year uuid, p_subject uuid, p_low uuid, p_high uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.conversations (id, type, academic_year_id, subject_id, user_low, user_high)
  values (p_id, p_type, p_year, p_subject, p_low, p_high)
  on conflict do nothing
  returning id into v_id;
  if v_id is not null then
    return private.conversation_json(v_id, true);
  end if;
  select c.id into v_id from public.conversations c
   where c.type = p_type
     and ((p_type = 'class' and c.academic_year_id = p_year)
       or (p_type = 'subject' and c.subject_id = p_subject)
       or (p_type = 'private' and c.academic_year_id = p_year and c.user_low = p_low and c.user_high = p_high));
  if v_id is null then
    raise exception 'conversation could not be created' using errcode = '23514';
  end if;
  return private.conversation_json(v_id, false);
end
$$;
revoke all on function ops.find_or_create_conversation(uuid, text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function ops.find_or_create_conversation(uuid, text, uuid, uuid, uuid, uuid) to service_role;

-- ops: idempotent send. A retry (same conversation, sender, client_message_id) returns the stored row with created=false.
create or replace function ops.insert_message(
  p_id uuid, p_conversation uuid, p_sender uuid, p_client_message_id text, p_fingerprint text,
  p_body text, p_attachments uuid[], p_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year     uuid;
  v_existing uuid;
  v_seq      bigint;
  v_at       timestamptz;
  v_inserted uuid;
  i          integer;
begin
  select c.academic_year_id into v_year from public.conversations c where c.id = p_conversation;
  if v_year is null then
    raise exception 'conversation not found' using errcode = 'P0002';
  end if;

  select m.id into v_existing from public.messages m
   where m.conversation_id = p_conversation and m.sender_id = p_sender and m.client_message_id = p_client_message_id;
  if v_existing is not null then
    return private.message_json(v_existing, false);
  end if;

  -- The counter row lock is held until commit: concurrent sends in one conversation serialise here.
  v_at := date_trunc('milliseconds', coalesce(p_created_at, clock_timestamp()));
  insert into public.conversation_counters as k (conversation_id, last_seq, last_created_at)
  values (p_conversation, 1, v_at)
  on conflict (conversation_id) do update
    set last_seq = k.last_seq + 1,
        last_created_at = greatest(excluded.last_created_at, k.last_created_at + interval '1 millisecond')
  returning k.last_seq, k.last_created_at into v_seq, v_at;

  insert into public.messages (id, conversation_id, academic_year_id, sender_id, client_message_id, payload_fingerprint, body, seq, created_at)
  values (p_id, p_conversation, v_year, p_sender, p_client_message_id, p_fingerprint, p_body, v_seq, v_at)
  on conflict (conversation_id, sender_id, client_message_id) do nothing
  returning id into v_inserted;
  if v_inserted is null then
    select m.id into v_inserted from public.messages m
     where m.conversation_id = p_conversation and m.sender_id = p_sender and m.client_message_id = p_client_message_id;
    return private.message_json(v_inserted, false);
  end if;

  for i in 1 .. coalesce(array_length(p_attachments, 1), 0) loop
    insert into public.message_attachments (message_id, file_id, position)
    values (v_inserted, p_attachments[i], i - 1)
    on conflict do nothing;
  end loop;
  return private.message_json(v_inserted, true);
end
$$;
revoke all on function ops.insert_message(uuid, uuid, uuid, text, text, text, uuid[], timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function ops.insert_message(uuid, uuid, uuid, text, text, text, uuid[], timestamptz) to service_role;

-- ops: edit keeps the previous body as a server-only revision. Returns null when missing or deleted.
create or replace function ops.edit_message(p_id uuid, p_body text, p_edited_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old    text;
  v_sender uuid;
begin
  select m.body, m.sender_id into v_old, v_sender
    from public.messages m where m.id = p_id and m.deleted_at is null for update;
  if not found then
    return null;
  end if;
  insert into public.message_revisions (message_id, previous_body, revised_by, revised_at)
  values (p_id, v_old, v_sender, p_edited_at);
  update public.messages set body = p_body, edited_at = p_edited_at where id = p_id;
  return private.message_json(p_id, false) -> 'message';
end
$$;
revoke all on function ops.edit_message(uuid, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.edit_message(uuid, text, timestamptz) to service_role;

-- ops: tombstone. Idempotent; attachment links are removed so a deleted message grants no file access.
-- (v1 keeps no revision for deletes — SCHEMA_PROPOSAL item 3 is an open owner decision.)
create or replace function ops.soft_delete_message(p_id uuid, p_deleted_at timestamptz, p_by uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.messages m where m.id = p_id) then
    return null;
  end if;
  update public.messages
     set body = '[deleted]', deleted_at = p_deleted_at, deleted_by = p_by
   where id = p_id and deleted_at is null;
  delete from public.message_attachments where message_id = p_id;
  return private.message_json(p_id, false) -> 'message';
end
$$;
revoke all on function ops.soft_delete_message(uuid, timestamptz, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.soft_delete_message(uuid, timestamptz, uuid) to service_role;

-- ops: monotonic read pointer in ONE statement (never moves backwards).
create or replace function ops.advance_read_state(p_conversation uuid, p_user uuid, p_message uuid, p_read_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq bigint;
  v_at  timestamptz;
begin
  select m.seq, m.created_at into v_seq, v_at
    from public.messages m where m.id = p_message and m.conversation_id = p_conversation;
  if not found then
    raise exception 'message is not part of this conversation' using errcode = '23503';
  end if;
  insert into public.conversation_user_state as s
    (conversation_id, user_id, last_read_message_id, last_read_seq, last_read_message_at, last_read_at)
  values (p_conversation, p_user, p_message, v_seq, v_at, p_read_at)
  on conflict (conversation_id, user_id) do update
    set last_read_message_id = excluded.last_read_message_id,
        last_read_seq = excluded.last_read_seq,
        last_read_message_at = excluded.last_read_message_at,
        last_read_at = excluded.last_read_at
    where s.last_read_seq < excluded.last_read_seq;
  return (
    select jsonb_build_object(
      'conversation_id', s.conversation_id, 'user_id', s.user_id, 'last_read_message_id', s.last_read_message_id,
      'last_read_message_at', s.last_read_message_at, 'last_read_at', s.last_read_at)
    from public.conversation_user_state s where s.conversation_id = p_conversation and s.user_id = p_user
  );
end
$$;
revoke all on function ops.advance_read_state(uuid, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function ops.advance_read_state(uuid, uuid, uuid, timestamptz) to service_role;

-- ops: id-addressed lookups for the SERVICE layer (which decides access before any content reaches a client).
-- Needed because moderation must find messages of conversations the moderator is not a member of, and because a
-- retry / attachment check starts from an id, not from a visible row. They return rows only; they grant nothing.
create or replace function ops.get_conversation(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select private.conversation_json(p_id, false) -> 'conversation' $$;
revoke all on function ops.get_conversation(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.get_conversation(uuid) to service_role;

create or replace function ops.get_message(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select private.message_json(p_id, false) -> 'message' $$;
revoke all on function ops.get_message(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.get_message(uuid) to service_role;

create or replace function ops.find_message_by_client_id(p_conversation uuid, p_sender uuid, p_client_message_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.message_json(m.id, false) -> 'message'
    from public.messages m
   where m.conversation_id = p_conversation and m.sender_id = p_sender and m.client_message_id = p_client_message_id
$$;
revoke all on function ops.find_message_by_client_id(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function ops.find_message_by_client_id(uuid, uuid, text) to service_role;

create or replace function ops.find_messages_by_attachment(p_file uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.message_json(a.message_id, false) -> 'message'), '[]'::jsonb)
    from public.message_attachments a
   where a.file_id = p_file
$$;
revoke all on function ops.find_messages_by_attachment(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.find_messages_by_attachment(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Year provisioning: the class conversation and one per subject, only for an ACTIVE year. Idempotent.
create or replace function private.provision_year_conversations(p_year uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
  v_c integer;
begin
  if private.year_status(p_year) is distinct from 'active' then
    return 0;
  end if;
  insert into public.conversations (type, academic_year_id) values ('class', p_year) on conflict do nothing;
  get diagnostics v_c = row_count;
  v_n := v_n + v_c;
  insert into public.conversations (type, academic_year_id, subject_id)
  select 'subject', s.academic_year_id, s.id from public.subjects s where s.academic_year_id = p_year
  on conflict do nothing;
  get diagnostics v_c = row_count;
  return v_n + v_c;
end
$$;
revoke all on function private.provision_year_conversations(uuid) from public, anon, authenticated, service_role;

create or replace function ops.provision_year_conversations(p_year uuid)
returns integer
language sql
security definer
set search_path = ''
as $$ select private.provision_year_conversations(p_year) $$;
revoke all on function ops.provision_year_conversations(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.provision_year_conversations(uuid) to service_role;

create or replace function private.academic_years_provision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active' and old.status is distinct from 'active' then
    perform private.provision_year_conversations(new.id);
  end if;
  return new;
end
$$;
revoke all on function private.academic_years_provision() from public, anon, authenticated, service_role;
create trigger academic_years_z_provision after update on public.academic_years
  for each row execute function private.academic_years_provision();

create or replace function private.subjects_provision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.provision_year_conversations(new.academic_year_id);
  return new;
end
$$;
revoke all on function private.subjects_provision() from public, anon, authenticated, service_role;
create trigger subjects_z_provision after insert on public.subjects
  for each row execute function private.subjects_provision();

-- Backfill for a year that is already active when this migration runs.
select private.provision_year_conversations(y.id) from public.academic_years y where y.status = 'active';

-- ---------------------------------------------------------------------------------------------
-- Realtime: signal-only broadcasts on the private channel conv:<id> (payload never carries a body).
-- Guarded so the local verification shim (which has no realtime schema) still applies this migration.
create or replace function private.messages_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
begin
  if tg_op = 'UPDATE' and new.body is not distinct from old.body and new.deleted_at is not distinct from old.deleted_at then
    return new;
  end if;
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return new;
  end if;
  v_payload := jsonb_build_object(
    'type', case when tg_op = 'INSERT' then 'message.created' else 'message.updated' end,
    'conversationId', new.conversation_id,
    'messageId', new.id,
    'createdAt', to_char(new.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  execute 'select realtime.send($1, $2, $3, true)'
    using v_payload, v_payload ->> 'type', 'conv:' || new.conversation_id::text;
  return new;
end
$$;
revoke all on function private.messages_signal() from public, anon, authenticated, service_role;
create trigger messages_z_signal after insert or update on public.messages
  for each row execute function private.messages_signal();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if to_regclass('realtime.messages') is not null then
    -- Only members who may open the conversation can join its private channel.
    execute $p$
      create policy chat_channel_select on realtime.messages for select to authenticated
      using (
        extension = 'broadcast'
        and case
              when realtime.topic() ~ '^conv:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then private.is_approved((select auth.uid()))
                     and private.can_access_conversation((select auth.uid()), substring(realtime.topic() from 6)::uuid)
              else false
            end
      )
    $p$;
  end if;
end $$;
