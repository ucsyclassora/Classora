-- 0024 — Notify account approvers when someone registers.
-- Preconditions: 0006 (private.has_permission), 0013 (notifications). Additive; no existing rows change.

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'account.requested', 'account.approved', 'account.rejected', 'account.suspended', 'assignment.published',
  'assignment.due_soon', 'grade.released', 'event.created', 'event.reminder', 'message.new', 'announcement'));

alter table public.notification_preferences drop constraint notification_preferences_category_check;
alter table public.notification_preferences add constraint notification_preferences_category_check check (category in (
  'account.requested', 'account.approved', 'account.rejected', 'account.suspended', 'assignment.published',
  'assignment.due_soon', 'grade.released', 'event.created', 'event.reminder', 'message.new', 'announcement'));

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

  insert into public.notifications (recipient_id, type, entity_type, entity_id, dedupe_key)
  select p.id, 'account.requested', 'account', new.id, 'account-request:' || new.id::text
    from public.profiles p
   where p.account_status = 'approved'
     and private.has_permission(p.id, 'accounts.approve')
     and not exists (select 1 from public.notification_preferences n
                      where n.user_id = p.id and n.category = 'account.requested'
                        and n.channel = 'in_app' and not n.enabled)
  on conflict (recipient_id, dedupe_key) do nothing;
  return new;
end
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated, service_role;
