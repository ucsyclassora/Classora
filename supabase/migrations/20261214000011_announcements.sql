-- 0011 — Home-feed announcements (D-V2-001): table, year-freeze trigger, RLS.
-- Preconditions: 0008 (academic_years, subjects, private.* helpers), 0010 (`announcements.manage` in the permission catalog).
-- Row-count impact: none (new empty table). Verification: supabase/tests/database/009_announcements.sql.
-- Writes go through the caller's user-scoped client; RLS (permission `announcements.manage` + active year) is the authority.
-- Not here (later): the `notify_members` fan-out needs the notifications tables.
-- Forward-recovery: additive only; to change a rule add a new migration, never edit this one.

create table public.announcements (
  id               uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years (id) on delete restrict,
  author_id        uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  title            text not null check (char_length(title) between 1 and 200),
  body             text not null check (char_length(body) between 1 and 10000),
  audience         text not null default 'class' check (audience in ('class', 'subject')),
  subject_id       uuid null,
  tags             text[] not null default '{}' check (cardinality(tags) <= 5),
  pinned           boolean not null default false,
  publish_at       timestamptz not null default now(),
  expires_at       timestamptz null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- The database guarantees the subject belongs to the same year.
  constraint announcements_subject_fk foreign key (subject_id, academic_year_id)
    references public.subjects (id, academic_year_id) on delete restrict,
  constraint announcements_audience_subject check ((audience = 'subject') = (subject_id is not null)),
  constraint announcements_expiry check (expires_at is null or expires_at > publish_at)
);
create index announcements_feed_idx on public.announcements (academic_year_id, pinned desc, publish_at desc, id desc);
create index announcements_subject_idx on public.announcements (subject_id) where subject_id is not null;
select private.harden_table('public.announcements');

create trigger announcements_touch before update on public.announcements
  for each row execute function private.touch_updated_at();
create trigger announcements_year_freeze before insert or update or delete on public.announcements
  for each row execute function private.block_if_year_archived();

-- Policies. Approved accounts only (restrictive); content is visible to current members (historical members for archived years).
create policy b_approved on public.announcements as restrictive for all to authenticated
  using (private.is_approved((select auth.uid()))) with check (private.is_approved((select auth.uid())));

create policy announcements_select on public.announcements for select to authenticated
  using (
    private.can_view_year_content((select auth.uid()), academic_year_id)
    and (
      private.has_permission((select auth.uid()), 'announcements.manage')
      or (
        publish_at <= now()
        and (audience = 'class' or private.is_enrolled((select auth.uid()), subject_id))
      )
    )
  );

create policy announcements_insert on public.announcements for insert to authenticated
  with check (
    private.has_permission((select auth.uid()), 'announcements.manage')
    and private.year_is_active(academic_year_id)
    and author_id = (select auth.uid())
  );

create policy announcements_update on public.announcements for update to authenticated
  using (private.has_permission((select auth.uid()), 'announcements.manage') and private.year_is_active(academic_year_id))
  with check (private.has_permission((select auth.uid()), 'announcements.manage') and private.year_is_active(academic_year_id));

create policy announcements_delete on public.announcements for delete to authenticated
  using (private.has_permission((select auth.uid()), 'announcements.manage') and private.year_is_active(academic_year_id));

grant select, delete on public.announcements to authenticated;
grant insert (academic_year_id, author_id, title, body, audience, subject_id, tags, pinned, publish_at, expires_at)
  on public.announcements to authenticated;
grant update (title, body, audience, subject_id, tags, pinned, publish_at, expires_at)
  on public.announcements to authenticated;
