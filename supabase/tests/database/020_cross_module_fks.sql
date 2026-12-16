-- 020 — cross-module foreign keys added by migration 0021.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select fk_ok('public', 'message_attachments', 'file_id', 'public', 'files', 'id', 'chat attachments reference files');
select fk_ok('public', 'lesson_resources', 'file_id', 'public', 'files', 'id', 'lesson resources reference files');
select fk_ok('public', 'submission_files', 'file_id', 'public', 'files', 'id', 'submission files reference files');
select fk_ok('public', 'reminders', 'assignment_id', 'public', 'assignments', 'id', 'assignment reminders reference assignments');

-- Behaviour, not just catalog: a dangling reference is refused.
create function pg_temp.mkuser(n integer) returns uuid language plpgsql as $$
declare v uuid := ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user' || n || '@example.test', '',
          now(), '{}'::jsonb, jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return v;
end $$;
select pg_temp.mkuser(1);
select throws_ok(
  $$insert into public.reminders (user_id, assignment_id, remind_at, dedupe_key)
    values ('00000000-0000-4000-8000-000000000001', gen_random_uuid(), now(), 'dangling')$$,
  '23503', null, 'a reminder cannot point at an assignment that does not exist');

select * from finish();
rollback;
