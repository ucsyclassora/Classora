-- 0021 — Cross-module foreign keys (merge-owned). Parts A/B/C each created plain uuid columns because the referenced tables
-- belong to another part; now that every table exists the constraints are added in ONE place.
-- Row-count impact: none expected on a fresh database; on a database with data an orphan would abort this migration
--   (that is the point — fix the data first, do not weaken the constraint).
-- Verification: supabase/tests/database/020_cross_module_fks.sql.
-- All constraints are ON DELETE RESTRICT: a file or assignment that is still referenced can never be hard-deleted.
-- Forward-recovery: additive only; to drop a constraint add a new migration.

alter table public.message_attachments
  add constraint message_attachments_file_fk foreign key (file_id) references public.files (id) on delete restrict;

alter table public.lesson_resources
  add constraint lesson_resources_file_fk foreign key (file_id) references public.files (id) on delete restrict;

alter table public.submission_files
  add constraint submission_files_file_fk foreign key (file_id) references public.files (id) on delete restrict;

alter table public.reminders
  add constraint reminders_assignment_fk foreign key (assignment_id) references public.assignments (id) on delete restrict;
