-- 0022 — Cross-module file references for notes and learning (0021 is already applied and is not edited).
-- Adds: the note_attachments -> files FK, the file-ownership guard for note attachments, and the server-only
--       "may this user read this file through a reference?" functions used by the files module's reference resolvers.
-- Row-count impact: none (note_attachments is new and empty). Verification: supabase/tests/database/017_notes.sql,
--       020_cross_module_fks.sql covers 0021 only. Forward-recovery: additive only.

alter table public.note_attachments
  add constraint note_attachments_file_fk foreign key (file_id) references public.files (id) on delete restrict;

-- A link can only point at the attacher's OWN live note_attachment file; a note others can read never takes a
-- private file. Without this a direct table insert could turn any file id into a readable reference.
create or replace function private.note_attachment_file_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1
      from public.files f
      join public.notes n on n.id = new.note_id
     where f.id = new.file_id and f.owner_id = new.attached_by and f.deleted_at is null
       and f.purpose = 'note_attachment'
       and (f.academic_year_id is null or f.academic_year_id = n.academic_year_id)
       and (n.visibility = 'private' or f.visibility <> 'private')
  ) then
    raise exception 'this file cannot be attached to the note' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.note_attachment_file_guard() from public, anon, authenticated, service_role;
create trigger note_attachments_z_file_guard before insert on public.note_attachments
  for each row execute function private.note_attachment_file_guard();

create or replace function ops.notes_file_readable(p_user uuid, p_file uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.note_attachments a
      join public.notes n on n.id = a.note_id
      join public.files f on f.id = a.file_id
     where a.file_id = p_file and a.removed_at is null and n.deleted_at is null
       and f.owner_id = n.owner_id and f.deleted_at is null
       and (f.visibility <> 'private' or n.owner_id = p_user)
       and private.note_can_read(p_user, n.id)
  )
$$;
revoke all on function ops.notes_file_readable(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.notes_file_readable(uuid, uuid) to service_role;

-- Mirrors the 0018 read policies for an explicit user. The extra file checks (purpose, not private, submitter owns
-- the file) stop a reference row from granting access to somebody else's private file.
create or replace function ops.learning_file_readable(p_user uuid, p_kind text, p_file uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_approved(p_user) and case p_kind
    when 'lesson_resource' then exists (
      select 1
        from public.lesson_resources r
        join public.lessons l on l.id = r.lesson_id
        join public.files f on f.id = r.file_id
       where r.file_id = p_file and l.deleted_at is null and f.deleted_at is null
         and f.purpose = 'lesson_resource' and f.visibility <> 'private'
         and (private.has_permission(p_user, 'lessons.manage')
              or (l.status = 'published' and private.learning_can_read(p_user, l.academic_year_id, l.subject_id))))
    when 'submission_version' then exists (
      select 1
        from public.submission_files sf
        join public.submission_versions v on v.id = sf.submission_version_id
        join public.submissions s on s.id = v.submission_id
        join public.files f on f.id = sf.file_id
       where sf.file_id = p_file and f.deleted_at is null and f.purpose = 'submission' and f.owner_id = s.student_id
         and ((s.student_id = p_user and private.learning_can_read(p_user, s.academic_year_id, s.subject_id))
              or private.has_permission(p_user, 'submissions.view_all')
              or private.has_permission(p_user, 'grades.manage')))
    else false
  end
$$;
revoke all on function ops.learning_file_readable(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function ops.learning_file_readable(uuid, text, uuid) to service_role;
