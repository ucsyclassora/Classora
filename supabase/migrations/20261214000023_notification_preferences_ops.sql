-- 0023 — Server-side read of a user's notification preferences.
-- Why: delivering a notification to ANOTHER user (event.created, message.new, reminders) must honour THAT user's opt-outs,
-- but the user-scoped client can only read its own rows under RLS, so opt-outs of other users were silently ignored.
-- Row-count impact: none. Verification: supabase/tests/database/021_notification_preferences_ops.sql.
-- Forward-recovery: additive only.
create or replace function ops.get_notification_preferences(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('category', p.category, 'channel', p.channel, 'enabled', p.enabled)
                            order by p.category, p.channel), '[]'::jsonb)
    from public.notification_preferences p where p.user_id = p_user
$$;
revoke all on function ops.get_notification_preferences(uuid) from public, anon, authenticated, service_role;
grant execute on function ops.get_notification_preferences(uuid) to service_role;
