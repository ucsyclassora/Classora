-- 0019 — Notes (Part C2): notes, named shares, attachment links. Owner / named recipient / class visibility, no admin path.
-- Preconditions: 0006 (private.is_approved), 0008 (years, memberships, subjects, block_if_year_archived).
-- Row-count impact: none (new empty tables). Verification: supabase/tests/database/017_notes.sql.
-- Forward-recovery: additive only; to change a rule add a new migration.
--
-- Write model: the caller's user-scoped client; RLS + triggers are the authority. There is NO role or permission
-- based read path to notes (D-016): Owner and admins see exactly what any other user would.
-- note_attachments.file_id is a plain uuid here; its FK and the file-ownership guard are in 0022.

create table public.notes (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  subject_id       uuid null,
  title            text not null check (char_length(title) between 1 and 200),
  body             text not null default '' check (char_length(body) <= 50000),
  visibility       text not null default 'private' check (visibility in ('private', 'shared', 'class')),
  created_at       timestamptz(3) not null default now(),
  updated_at       timestamptz(3) not null default now(),
  deleted_at       timestamptz(3) null,
  constraint notes_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint notes_year_key unique (id, academic_year_id)
);
create index notes_owner_idx on public.notes (owner_id, academic_year_id, created_at desc, id desc) where deleted_at is null;
create index notes_class_idx on public.notes (academic_year_id, created_at desc, id desc)
  where deleted_at is null and visibility = 'class';

create table public.note_shares (
  note_id          uuid not null,
  user_id          uuid not null references public.profiles (id) on delete restrict,
  academic_year_id uuid not null,
  created_at       timestamptz(3) not null default now(),
  primary key (note_id, user_id),
  constraint note_shares_note_fk foreign key (note_id, academic_year_id)
    references public.notes (id, academic_year_id) on delete restrict
);
create index note_shares_user_idx on public.note_shares (user_id, note_id);

create table public.note_attachments (
  id               uuid primary key default gen_random_uuid(),
  note_id          uuid not null,
  academic_year_id uuid not null,
  file_id          uuid not null,
  attached_by      uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  attached_at      timestamptz(3) not null default now(),
  removed_at       timestamptz(3) null,
  constraint note_attachments_note_fk foreign key (note_id, academic_year_id)
    references public.notes (id, academic_year_id) on delete restrict
);
create unique index note_attachments_active_uq on public.note_attachments (note_id, file_id) where removed_at is null;
create index note_attachments_file_idx on public.note_attachments (file_id) where removed_at is null;

select private.harden_table('public.notes');
select private.harden_table('public.note_shares');
select private.harden_table('public.note_attachments');

-- ---------------------------------------------------------------------------------------------
-- Read rules (mirror services/notes.ts). SECURITY DEFINER so the policies never recurse into each other.
create or replace function private.notes_year_readable(p_user uuid, p_year uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case private.year_status(p_year)
    when 'active' then private.is_year_member(p_user, p_year)
    when 'archived' then private.was_year_member(p_user, p_year)
    else false
  end
$$;

create or replace function private.note_is_owner(p_note uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.notes n where n.id = p_note and n.owner_id = p_user) $$;

create or replace function private.note_is_recipient(p_note uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.note_shares s where s.note_id = p_note and s.user_id = p_user) $$;

create or replace function private.note_can_read(p_user uuid, p_note uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.notes n
    where n.id = p_note
      and private.is_approved(p_user)
      and private.notes_year_readable(p_user, n.academic_year_id)
      and (n.owner_id = p_user
           or (n.deleted_at is null
               and (n.visibility = 'class'
                    or (n.visibility = 'shared' and private.note_is_recipient(n.id, p_user)))))
  )
$$;

do $$
declare f text;
begin
  foreach f in array array['private.notes_year_readable(uuid, uuid)', 'private.note_is_owner(uuid, uuid)',
                           'private.note_is_recipient(uuid, uuid)', 'private.note_can_read(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
create or replace function private.notes_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id <> old.owner_id or new.academic_year_id <> old.academic_year_id or new.created_at <> old.created_at then
    raise exception 'note owner and year are immutable' using errcode = '23514';
  end if;
  if old.deleted_at is not null then
    raise exception 'a deleted note cannot change' using errcode = '55000';
  end if;
  if new.deleted_at is not null then
    new.deleted_at := now();
  end if;
  -- Access never survives leaving 'shared' implicitly.
  if old.visibility = 'shared' and new.visibility <> 'shared' then
    delete from public.note_shares s where s.note_id = old.id;
  end if;
  return new;
end
$$;
revoke all on function private.notes_guard() from public, anon, authenticated, service_role;

create or replace function private.note_shares_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.note_shares s where s.note_id = new.note_id) >= 50 then
    raise exception 'too many recipients' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.note_shares_guard() from public, anon, authenticated, service_role;

create or replace function private.note_attachments_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- serialise attaches per note so the limit cannot be raced
    perform 1 from public.notes n where n.id = new.note_id and n.deleted_at is null for update;
    if not found then
      raise exception 'the note does not exist' using errcode = '23514';
    end if;
    if (select count(*) from public.note_attachments a where a.note_id = new.note_id and a.removed_at is null) >= 10 then
      raise exception 'too many attachments' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.note_id <> old.note_id or new.file_id <> old.file_id or new.attached_by <> old.attached_by
     or new.academic_year_id <> old.academic_year_id or new.attached_at <> old.attached_at then
    raise exception 'an attachment link is immutable' using errcode = '23514';
  end if;
  if old.removed_at is not null or new.removed_at is null then
    raise exception 'an attachment can only be removed once' using errcode = '55000';
  end if;
  new.removed_at := now();
  return new;
end
$$;
revoke all on function private.note_attachments_guard() from public, anon, authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['notes', 'note_shares', 'note_attachments'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.block_if_year_archived()', t || '_a_year_freeze', t);
    execute format('create policy b_approved on public.%I as restrictive for all to authenticated using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())))', t);
  end loop;
end $$;

create trigger notes_guard before update on public.notes for each row execute function private.notes_guard();
create trigger notes_touch before update on public.notes for each row execute function private.touch_updated_at();
create trigger note_shares_guard before insert on public.note_shares for each row execute function private.note_shares_guard();
create trigger note_attachments_guard before insert or update on public.note_attachments
  for each row execute function private.note_attachments_guard();

-- ---------------------------------------------------------------------------------------------
create policy notes_select on public.notes for select to authenticated
  using (
    private.notes_year_readable((select auth.uid()), academic_year_id)
    and (owner_id = (select auth.uid())
         or (deleted_at is null
             and (visibility = 'class'
                  or (visibility = 'shared' and private.note_is_recipient(id, (select auth.uid()))))))
  );
create policy notes_insert on public.notes for insert to authenticated
  with check (owner_id = (select auth.uid()) and deleted_at is null and private.year_is_active(academic_year_id)
              and private.is_year_member((select auth.uid()), academic_year_id));
create policy notes_update on public.notes for update to authenticated
  using (owner_id = (select auth.uid()) and private.year_is_active(academic_year_id)
         and private.is_year_member((select auth.uid()), academic_year_id))
  with check (owner_id = (select auth.uid()));
grant select on public.notes to authenticated;
grant insert (id, academic_year_id, subject_id, title, body, visibility) on public.notes to authenticated;
grant update (title, body, visibility, deleted_at) on public.notes to authenticated;

-- A recipient sees only their own share row; only the owner sees the full list.
create policy note_shares_select on public.note_shares for select to authenticated
  using (private.note_can_read((select auth.uid()), note_id)
         and (user_id = (select auth.uid()) or private.note_is_owner(note_id, (select auth.uid()))));
create policy note_shares_insert on public.note_shares for insert to authenticated
  with check (private.note_is_owner(note_id, (select auth.uid())) and private.year_is_active(academic_year_id)
              and user_id <> (select auth.uid()) and private.is_approved(user_id)
              and private.is_year_member(user_id, academic_year_id)
              and exists (select 1 from public.notes n where n.id = note_id and n.visibility = 'shared' and n.deleted_at is null));
create policy note_shares_delete on public.note_shares for delete to authenticated
  using (private.note_is_owner(note_id, (select auth.uid())) and private.year_is_active(academic_year_id));
grant select, delete on public.note_shares to authenticated;
grant insert (note_id, user_id, academic_year_id) on public.note_shares to authenticated;

create policy note_attachments_select on public.note_attachments for select to authenticated
  using (private.note_can_read((select auth.uid()), note_id)
         and (removed_at is null or private.note_is_owner(note_id, (select auth.uid()))));
create policy note_attachments_insert on public.note_attachments for insert to authenticated
  with check (attached_by = (select auth.uid()) and removed_at is null
              and private.note_is_owner(note_id, (select auth.uid())) and private.year_is_active(academic_year_id)
              and private.is_year_member((select auth.uid()), academic_year_id));
create policy note_attachments_update on public.note_attachments for update to authenticated
  using (private.note_is_owner(note_id, (select auth.uid())) and private.year_is_active(academic_year_id)
         and private.is_year_member((select auth.uid()), academic_year_id))
  with check (private.note_is_owner(note_id, (select auth.uid())));
grant select on public.note_attachments to authenticated;
grant insert (note_id, academic_year_id, file_id) on public.note_attachments to authenticated;
grant update (removed_at) on public.note_attachments to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Note row + recipient list in ONE transaction. SECURITY INVOKER: every statement is still checked by RLS.
create or replace function public.notes_save(
  p_id uuid, p_title text, p_body text, p_visibility text, p_delete boolean, p_shared_with uuid[])
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare v_year uuid;
begin
  update public.notes
     set title = p_title, body = p_body, visibility = p_visibility,
         deleted_at = case when p_delete then now() else null end
   where id = p_id and owner_id = (select auth.uid()) and deleted_at is null
   returning academic_year_id into v_year;
  if v_year is null then
    return false;
  end if;
  if p_visibility = 'shared' and not p_delete then
    delete from public.note_shares s where s.note_id = p_id and not (s.user_id = any (coalesce(p_shared_with, '{}')));
    insert into public.note_shares (note_id, user_id, academic_year_id)
    select p_id, u.id, v_year
      from (select distinct unnest(coalesce(p_shared_with, '{}')) as id) u
     where not exists (select 1 from public.note_shares s where s.note_id = p_id and s.user_id = u.id);
  end if;
  return true;
end
$$;
revoke all on function public.notes_save(uuid, text, text, text, boolean, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.notes_save(uuid, text, text, text, boolean, uuid[]) to authenticated;

-- Member picker / recipient eligibility: classroom RLS hides OTHER users' memberships, so a narrow definer read
-- returns id + display name of the current approved members of the ACTIVE year, only to a current member of it.
create or replace function public.notes_share_candidates(p_year uuid)
returns table (id uuid, display_name text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.display_name
    from public.academic_year_memberships m
    join public.profiles p on p.id = m.user_id
   where m.academic_year_id = p_year and m.ended_at is null
     and p.account_status = 'approved' and p.anonymized_at is null
     and private.year_is_active(p_year)
     and private.is_approved((select auth.uid()))
     and private.is_year_member((select auth.uid()), p_year)
   order by p.display_name, p.id
   limit 500
$$;
revoke all on function public.notes_share_candidates(uuid) from public, anon, authenticated, service_role;
grant execute on function public.notes_share_candidates(uuid) to authenticated;
