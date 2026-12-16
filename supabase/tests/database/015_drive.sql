-- 015 — drive (migration 0017): server-only connection tables, encrypted tokens never client-visible, ops idempotency,
-- disconnect wipes tokens. Owner / other member / pending / anon cannot touch either table in any way.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n integer) returns uuid language sql as $$ select ('60000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.mkuser(n integer) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'user' || n || '@example.test', '', now(), '{}'::jsonb,
          jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return pg_temp.u(n);
end $$;
create function pg_temp.as_user(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n)::text, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.owner_payload(n integer, tok text) returns jsonb language sql as $$
  select jsonb_build_object('id', pg_temp.c(n), 'account_label', 'drive-owner@example.test', 'root_folder_drive_id', 'root-' || n,
    'scopes', jsonb_build_array('https://www.googleapis.com/auth/drive.file'), 'refresh_token_ciphertext', tok,
    'key_id', 'k1', 'connected_by', pg_temp.u(1), 'connected_at', now()) $$;
create function pg_temp.personal_payload(u integer, tok text) returns jsonb language sql as $$
  select jsonb_build_object('user_id', pg_temp.u(u), 'account_label', 'u' || u || '@example.test',
    'scopes', jsonb_build_array('https://www.googleapis.com/auth/drive.file'), 'refresh_token_ciphertext', tok,
    'key_id', 'k1', 'connected_at', now()) $$;

-- 1 owner, 2 approved-looking member, 3 pending (no approval), 4 other user.
select pg_temp.mkuser(i) from generate_series(1, 4) i;
select ops.bootstrap_owner(pg_temp.u(1));

-- ── structure ───────────────────────────────────────────────────────────────────────────────────────────────────
select ok((select relrowsecurity from pg_class where oid = 'public.drive_connections'::regclass), 'drive_connections: RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.personal_drive_connections'::regclass), 'personal_drive_connections: RLS enabled');
select is((select count(*)::int from pg_policies where tablename in ('drive_connections', 'personal_drive_connections')), 0, 'no client policy on either table (server-only)');
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('drive_connections', 'personal_drive_connections')
      and grantee in ('anon', 'authenticated', 'service_role', 'public')),
  0, 'no table grant to any client role or service_role');
select ok(not has_function_privilege('authenticated', 'ops.drive_get_connection()', 'execute'), 'authenticated cannot execute ops.drive_get_connection');
select ok(not has_function_privilege('anon', 'ops.personal_drive_get(uuid)', 'execute'), 'anon cannot execute ops.personal_drive_get');
select ok(has_function_privilege('service_role', 'ops.drive_save_connection(jsonb)', 'execute'), 'service_role executes ops.drive_save_connection');
select ok(has_function_privilege('service_role', 'ops.personal_drive_save(jsonb)', 'execute'), 'service_role executes ops.personal_drive_save');

-- ── no client role can read or write tokens (owner, member, pending, anon) ─────────────────────────────────────
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select * from public.drive_connections$$, '42501', null, 'owner cannot select drive_connections');
select throws_ok($$select refresh_token_ciphertext from public.personal_drive_connections$$, '42501', null, 'owner cannot select personal tokens');
reset role;
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select * from public.personal_drive_connections$$, '42501', null, 'member cannot select personal_drive_connections');
select throws_ok(format($$insert into public.personal_drive_connections (user_id, account_label, scopes, refresh_token_ciphertext, key_id, status, connected_at)
  values (%L, 'x', array['s'], 'ct', 'k', 'active', now())$$, pg_temp.u(2)), '42501', null, 'member cannot insert a personal connection');
select throws_ok($$update public.personal_drive_connections set status = 'active'$$, '42501', null, 'member cannot update personal_drive_connections');
select throws_ok($$delete from public.drive_connections$$, '42501', null, 'member cannot delete drive_connections');
select throws_ok($$select ops.drive_get_connection()$$, '42501', null, 'member cannot call ops.drive_get_connection');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select throws_ok($$select * from public.drive_connections$$, '42501', null, 'pending/other user cannot select drive_connections');
reset role;
set local role anon;
select throws_ok($$select * from public.drive_connections$$, '42501', null, 'anon cannot select drive_connections');
select throws_ok($$select ops.personal_drive_save('{}'::jsonb)$$, '42501', null, 'anon cannot call ops.personal_drive_save');
reset role;

-- ── owner connection: save / idempotency / one live connection ──────────────────────────────────────────────────
set local role service_role;
select is(ops.drive_get_connection(), null, 'no connection yet');
select is(ops.drive_connection_summary(), null, 'no summary yet');
select is((ops.drive_save_connection(pg_temp.owner_payload(1, 'ct-1')))->>'status', 'active', 'save: connection active');
select is((ops.drive_save_connection(pg_temp.owner_payload(1, 'ct-1')))->>'refresh_token_ciphertext', 'ct-1', 'save is idempotent for the same id (still ct-1)');
select is((select count(*)::int from (select ops.drive_get_connection() j) s where j is not null), 1, 'exactly one live connection after a repeated save');
select ok(not (ops.drive_connection_summary() ? 'refresh_token_ciphertext') and not (ops.drive_connection_summary() ? 'key_id')
          and not (ops.drive_connection_summary() ? 'root_folder_drive_id') and not (ops.drive_connection_summary() ? 'scopes'),
          'summary carries no ciphertext, key id, scopes or folder id');
select is(ops.drive_connection_summary()->>'account_label', 'drive-owner@example.test', 'summary exposes the account label');
-- a second connection replaces the first, which is revoked and wiped
select is((ops.drive_save_connection(pg_temp.owner_payload(2, 'ct-2')))->>'refresh_token_ciphertext', 'ct-2', 'new connection stored');
select is(ops.drive_get_connection()->>'id', pg_temp.c(2)::text, 'the live connection is the newest one');
reset role;
select is((select status from public.drive_connections where id = pg_temp.c(1)), 'revoked', 'previous connection revoked');
select is((select refresh_token_ciphertext from public.drive_connections where id = pg_temp.c(1)), null, 'previous connection token wiped');
select throws_ok(format($$insert into public.drive_connections (id, account_label, root_folder_drive_id, scopes, refresh_token_ciphertext, key_id, status, connected_by, connected_at)
  values (%L, 'x', 'r', array['s'], 'ct', 'k', 'active', %L, now())$$, pg_temp.c(9), pg_temp.u(1)), '23505', null, 'unique index: a second live connection is rejected');
select throws_ok($$update public.drive_connections set refresh_token_ciphertext = null where status = 'active'$$, '23514', null, 'an active connection cannot lose its ciphertext');

-- ── status transitions ──────────────────────────────────────────────────────────────────────────────────────────
set local role service_role;
select throws_ok(format($$select ops.drive_set_connection_status(%L, 'active', now())$$, pg_temp.c(2)), '22023', null, 'active is not reachable through set_status');
select lives_ok(format($$select ops.drive_set_connection_status(%L, 'error', now())$$, pg_temp.c(2)), 'mark error');
select is(ops.drive_get_connection()->>'status', 'error', 'error connection is still the live one');
select is(ops.drive_get_connection()->>'refresh_token_ciphertext', 'ct-2', 'error keeps the ciphertext (a restored key may recover it)');
select lives_ok(format($$select ops.drive_set_connection_status(%L, 'revoked', now())$$, pg_temp.c(2)), 'disconnect (revoked)');
select lives_ok(format($$select ops.drive_set_connection_status(%L, 'revoked', now())$$, pg_temp.c(2)), 'disconnect is idempotent');
select is(ops.drive_get_connection(), null, 'no live connection after disconnect');
select is(ops.drive_connection_summary(), null, 'no summary after disconnect');
reset role;
select is((select refresh_token_ciphertext from public.drive_connections where id = pg_temp.c(2)), null, 'disconnect wipes the owner token');
select ok((select revoked_at is not null from public.drive_connections where id = pg_temp.c(2)), 'revoked_at recorded');

-- ── personal connections ────────────────────────────────────────────────────────────────────────────────────────
set local role service_role;
select is(ops.personal_drive_get(pg_temp.u(2)), null, 'personal: none yet');
select is((ops.personal_drive_save(pg_temp.personal_payload(2, 'p-ct-1')))->>'status', 'active', 'personal: saved');
select is((ops.personal_drive_save(pg_temp.personal_payload(2, 'p-ct-1')))->>'refresh_token_ciphertext', 'p-ct-1', 'personal save is idempotent');
select is((ops.personal_drive_save(pg_temp.personal_payload(2, 'p-ct-2')))->>'refresh_token_ciphertext', 'p-ct-2', 'reconnect replaces the token');
select is(ops.personal_drive_get(pg_temp.u(3)), null, 'a user never sees another user''s connection');
select ok(not (ops.personal_drive_summary(pg_temp.u(2)) ? 'refresh_token_ciphertext') and not (ops.personal_drive_summary(pg_temp.u(2)) ? 'key_id'),
          'personal summary carries no ciphertext or key id');
select is(ops.personal_drive_summary(pg_temp.u(2))->>'account_label', 'u2@example.test', 'personal summary exposes the label');
select ok(ops.personal_drive_save(pg_temp.personal_payload(4, 'p-ct-4')) is not null, 'second user connects independently');
select throws_ok(format($$select ops.personal_drive_set_status(%L, 'active', now())$$, pg_temp.u(2)), '22023', null, 'personal: active not reachable through set_status');
select lives_ok(format($$select ops.personal_drive_set_status(%L, 'error', now())$$, pg_temp.u(2)), 'personal: mark error');
select is(ops.personal_drive_get(pg_temp.u(2))->>'refresh_token_ciphertext', 'p-ct-2', 'personal error keeps the ciphertext');
select lives_ok(format($$select ops.personal_drive_set_status(%L, 'revoked', now())$$, pg_temp.u(2)), 'personal: disconnect');
select lives_ok(format($$select ops.personal_drive_set_status(%L, 'revoked', now())$$, pg_temp.u(2)), 'personal: disconnect idempotent');
select is(ops.personal_drive_get(pg_temp.u(2))->>'status', 'revoked', 'personal: status revoked');
select is(ops.personal_drive_get(pg_temp.u(2))->>'refresh_token_ciphertext', null, 'personal disconnect wipes the token');
select is(ops.personal_drive_get(pg_temp.u(4))->>'refresh_token_ciphertext', 'p-ct-4', 'disconnecting one user leaves others untouched');
select is((ops.personal_drive_save(pg_temp.personal_payload(2, 'p-ct-3')))->>'status', 'active', 'reconnect after disconnect makes it active again');
reset role;
select ok((select revoked_at is null from public.personal_drive_connections where user_id = pg_temp.u(2)), 'reconnect clears revoked_at');
select throws_ok(format($$update public.personal_drive_connections set refresh_token_ciphertext = null where user_id = %L$$, pg_temp.u(2)), '23514', null, 'an active personal connection cannot lose its ciphertext');
select throws_ok(format($$update public.personal_drive_connections set status = 'revoked' where user_id = %L$$, pg_temp.u(2)), '23514', null, 'revoked requires wiped ciphertext and revoked_at');

select * from finish();
rollback;
