-- 014 — files (migration 0016): RLS reads (owner / class member / folder-grant member / non-member / pending), forbidden columns,
-- idempotent ops writes, upload commit, grants, server-only tables, archived-year freeze.
-- Not covered here: the consumer 'reference' read path (resolved in TypeScript by the consuming module) and the
-- TypeScript write rules (write/manage), which live in files/domain/access.ts and its vitest suite.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.f(n integer) returns uuid language sql as $$ select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.v(n integer) returns uuid language sql as $$ select ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(n integer) returns uuid language sql as $$ select ('40000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.s(n integer) returns uuid language sql as $$ select ('50000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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
create function pg_temp.mkfile(n integer, o uuid, vis text, yr uuid, fo uuid, st text) returns void language plpgsql as $$
begin
  perform ops.files_insert_file(jsonb_build_object('id', pg_temp.f(n), 'owner_id', o, 'folder_id', fo, 'academic_year_id', yr,
    'purpose', 'library', 'display_name', 'f' || n, 'visibility', vis, 'storage_target', 'owner_drive',
    'created_at', now(), 'updated_at', now()));
  perform ops.files_insert_version(jsonb_build_object('id', pg_temp.v(n), 'file_id', pg_temp.f(n), 'version_no', 1,
    'mime_type', 'application/pdf', 'size_bytes', 10, 'upload_state', st, 'created_by', o, 'created_at', now()));
end $$;
-- As a client: how many of the given file ids / folder ids does user N see?
create function pg_temp.as_user(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n)::text, 'role', 'authenticated')::text, true);
end $$;

-- 1 owner, 2 file owner (member), 3 + 4 members, 5 approved non-member, 6 pending.
select pg_temp.mkuser(i) from generate_series(1, 6) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 5) i;
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(2, 4) i;

-- Server side (service role) ---------------------------------------------------------------------------------------
set local role service_role;
select ops.files_insert_folder(jsonb_build_object('id', pg_temp.d(1), 'parent_id', null, 'academic_year_id', (select id from y),
  'owner_id', pg_temp.u(2), 'name', 'Shared top', 'visibility', 'shared', 'inherit_permissions', true, 'created_at', now()));
select ops.files_insert_folder(jsonb_build_object('id', pg_temp.d(2), 'parent_id', pg_temp.d(1), 'academic_year_id', (select id from y),
  'owner_id', pg_temp.u(2), 'name', 'Shared child', 'visibility', 'shared', 'inherit_permissions', false, 'created_at', now()));
select is((ops.files_get_folder(pg_temp.d(1))->>'name'), 'Shared top', 'folder lookup by id works through ops');
select is(ops.files_insert_folder(jsonb_build_object('id', pg_temp.d(1), 'owner_id', pg_temp.u(2), 'name', 'Other', 'visibility', 'class', 'created_at', now()))->>'name',
  'Shared top', 'inserting a folder id twice is idempotent (the first row wins)');
select ok(ops.files_sibling_name_exists(null, (select id from y), 'SHARED TOP', null), 'sibling names clash case-insensitively');
select ok(not ops.files_sibling_name_exists(null, (select id from y), 'Shared top', pg_temp.d(1)), 'a folder does not clash with itself');
select is(jsonb_array_length(ops.files_list_children(pg_temp.d(1))), 1, 'children of a folder are listed');

select pg_temp.mkfile(1, pg_temp.u(2), 'private', (select id from y), null, 'complete');
select pg_temp.mkfile(2, pg_temp.u(2), 'class', (select id from y), null, 'complete');
select pg_temp.mkfile(3, pg_temp.u(2), 'shared', (select id from y), pg_temp.d(1), 'complete');
select pg_temp.mkfile(4, pg_temp.u(2), 'admin_only', (select id from y), null, 'complete');
select pg_temp.mkfile(5, pg_temp.u(2), 'class', (select id from y), null, 'pending');
select pg_temp.mkfile(6, pg_temp.u(2), 'class', null, null, 'complete');
select pg_temp.mkfile(7, pg_temp.u(2), 'shared', (select id from y), pg_temp.d(2), 'complete');
select pg_temp.mkfile(8, pg_temp.u(2), 'class', (select id from y), null, 'pending');
select pg_temp.mkfile(1, pg_temp.u(2), 'private', (select id from y), null, 'complete'); -- replay: same ids

select is(ops.files_count_in_folder(pg_temp.d(1)), 1::bigint, 'init is idempotent: replaying the same ids creates no second row');
select is(jsonb_array_length(ops.files_list_versions(pg_temp.f(1))), 1, 'a replayed version insert creates no second version');
select is(ops.files_sum_complete_bytes(pg_temp.u(2)), 60::bigint, 'quota sums only complete versions of live files (6 x 10 bytes)');

-- grants
select is((ops.files_replace_grants('file', pg_temp.f(1), jsonb_build_array(jsonb_build_object('grantee_user_id', pg_temp.u(3), 'access', 'read', 'granted_by', pg_temp.u(2), 'granted_at', now())), now())),
  '{"added": 1, "revoked": 0}'::jsonb, 'a new grant is added');
select is((ops.files_replace_grants('file', pg_temp.f(1), jsonb_build_array(jsonb_build_object('grantee_user_id', pg_temp.u(3), 'access', 'read', 'granted_by', pg_temp.u(2), 'granted_at', now())), now())),
  '{"added": 0, "revoked": 0}'::jsonb, 'replaying the same grant set changes nothing (idempotent)');
select is(ops.files_get_active_grant('file', pg_temp.f(1), pg_temp.u(3), now())->>'access', 'read', 'the active grant is found');
select is(jsonb_array_length(ops.files_list_granted_targets(pg_temp.u(3), now())), 1, 'the reverse lookup lists granted targets');
select ops.files_replace_grants('folder', pg_temp.d(1), jsonb_build_array(jsonb_build_object('grantee_user_id', pg_temp.u(4), 'access', 'read', 'granted_by', pg_temp.u(2), 'granted_at', now())), now());

-- upload commit (one transaction) + sessions
select ops.files_insert_session(jsonb_build_object('id', pg_temp.s(1), 'file_version_id', pg_temp.v(8), 'file_id', pg_temp.f(8), 'created_by', pg_temp.u(2),
  'session_uri_ciphertext', 'cipher', 'key_id', 'k1', 'expected_size_bytes', 10, 'expected_mime_type', 'application/pdf', 'state', 'open',
  'expires_at', now() + interval '1 hour', 'created_at', now()));
select ops.files_insert_session(jsonb_build_object('id', pg_temp.s(2), 'file_version_id', pg_temp.v(5), 'file_id', pg_temp.f(5), 'created_by', pg_temp.u(2),
  'session_uri_ciphertext', 'cipher', 'key_id', 'k1', 'expected_size_bytes', 10, 'expected_mime_type', 'application/pdf', 'state', 'open',
  'expires_at', now() - interval '1 hour', 'created_at', now() - interval '2 hours'));
select is(ops.files_count_open_sessions(pg_temp.u(2), now()), 1::bigint, 'only unexpired open sessions count against the limit');
select is(ops.files_find_open_session(pg_temp.v(8))->>'id', pg_temp.s(1)::text, 'the open session of a version is found');
select is(ops.files_list_expired_sessions(now(), 10)->0->>'id', pg_temp.s(2)::text, 'expired open sessions are listed for cleanup');
select throws_ok(format($$select ops.files_insert_session(jsonb_build_object('id', %L, 'file_version_id', %L, 'file_id', %L, 'created_by', %L, 'session_uri_ciphertext', 'c', 'key_id', 'k', 'expected_size_bytes', 1, 'expected_mime_type', 'x/y', 'state', 'open', 'expires_at', now(), 'created_at', now()))$$,
  pg_temp.s(3), pg_temp.v(8), pg_temp.f(8), pg_temp.u(2)), '23505', null, 'a version can have only one open upload session');
select ops.files_commit_verified_upload(jsonb_build_object('version_id', pg_temp.v(8), 'session_id', pg_temp.s(1), 'detected_mime_type', 'application/pdf',
  'size_bytes', 12, 'drive_file_id', 'drive-abc', 'drive_md5', 'md5x', 'drive_size_bytes', 12, 'verified_at', now(), 'updated_at', now()));
select is(ops.files_get_version(pg_temp.v(8))->>'upload_state', 'complete', 'commit marks the version complete');
select is(ops.files_get_drive_object(pg_temp.v(8))->>'drive_file_id', 'drive-abc', 'commit stores the drive object');
select is(ops.files_get_session(pg_temp.s(1))->>'state', 'completed', 'commit completes the session');
select lives_ok(format($$select ops.files_commit_verified_upload(jsonb_build_object('version_id', %L, 'session_id', %L, 'detected_mime_type', 'application/pdf', 'size_bytes', 12, 'drive_file_id', 'drive-abc', 'drive_md5', 'md5x', 'drive_size_bytes', 12, 'verified_at', now(), 'updated_at', now()))$$,
  pg_temp.v(8), pg_temp.s(1)), 'replaying a commit is harmless (idempotent)');
select throws_ok(format($$select ops.files_update_file(%L, '{"display_name": "x"}'::jsonb)$$, gen_random_uuid()), 'P0002', null, 'updating an unknown file fails loudly');

-- Client side (RLS) -------------------------------------------------------------------------------------------------
reset role;
create temp table fid as select pg_temp.f(i) as id, i from generate_series(1, 8) i;
create temp table fo as select pg_temp.d(i) as id, i from generate_series(1, 2) i;
grant select on fid, fo to public;

select pg_temp.as_user(2);
set local role authenticated;
select is((select count(*)::int from public.files where id in (select id from fid)), 8, 'the owner of the files sees all of their own files (including pending uploads)');
select is((select count(*)::int from public.folders where id in (select id from fo)), 2, 'the owner sees their folders');
reset role;

select pg_temp.as_user(3);
set local role authenticated;
select is((select array_agg(i order by i) from fid where id in (select id from public.files)), array[1, 2, 6, 8],
  'a class member sees class files, the explicitly shared private file, and year-independent class files — not admin_only, pending, shared-without-grant or folder content');
select is((select count(*)::int from public.file_versions where file_id = pg_temp.f(5)), 0, 'a member never sees a pending version of someone else''s file');
select is((select count(*)::int from public.file_permissions), 1, 'a grantee sees only their own grant');
select is((select count(*)::int from public.folders where id in (select id from fo)), 0, 'a shared folder without a grant is invisible to a plain member');
reset role;

select pg_temp.as_user(4);
set local role authenticated;
select is((select array_agg(i order by i) from fid where id in (select id from public.files)), array[2, 3, 6, 8],
  'a folder grantee reaches shared files in the folder, but not private/admin_only files and not a non-inheriting child folder');
select is((select count(*)::int from public.folders where id = pg_temp.d(1)), 1, 'the folder grantee sees the granted folder');
reset role;
set local role service_role;
select ops.files_update_folder(pg_temp.d(2), '{"inherit_permissions": true}'::jsonb);
reset role;
select pg_temp.as_user(4);
set local role authenticated;
select ok(exists (select 1 from public.files where id = pg_temp.f(7)), 'turning inheritance on makes the child folder''s files reachable through the parent grant');
reset role;

select pg_temp.as_user(5);
set local role authenticated;
select is((select array_agg(i order by i) from fid where id in (select id from public.files)), array[6],
  'an approved non-member sees only year-independent class files');
reset role;

select pg_temp.as_user(6);
set local role authenticated;
select is((select count(*)::int from public.files) + (select count(*)::int from public.folders) + (select count(*)::int from public.file_versions), 0, 'a pending account reads nothing');
reset role;

select pg_temp.as_user(1);
set local role authenticated;
select is((select count(*)::int from public.files where id = pg_temp.f(1)), 0, 'the Owner has no blanket read of a member''s private file');
select is(private.can_read_file(pg_temp.u(1), pg_temp.f(4)), private.has_permission(pg_temp.u(1), 'files.view_admin_only'),
  'admin_only files follow the files.view_admin_only permission');
reset role;

-- Forbidden columns / server-only / write protection -----------------------------------------------------------------
select pg_temp.as_user(2);
set local role authenticated;
select throws_ok($$select drive_file_id from public.drive_objects$$, '42501', null, 'no client role can read Drive ids');
select throws_ok($$select session_uri_ciphertext from public.upload_sessions$$, '42501', null, 'no client role can read upload session URIs');
select throws_ok($$select drive_file_id from public.file_versions$$, '42703', null, 'file_versions has no Drive id column to select');
select throws_ok($$insert into public.files (owner_id, purpose, display_name, visibility) values (auth.uid(), 'library', 'x', 'private')$$, '42501', null, 'clients cannot insert files directly');
select throws_ok($$update public.files set display_name = 'x'$$, '42501', null, 'clients cannot update files directly');
select throws_ok($$delete from public.files$$, '42501', null, 'clients cannot delete files directly');
select throws_ok($$insert into public.file_permissions (file_id, grantee_user_id, access, granted_by) values (null, auth.uid(), 'read', auth.uid())$$, '42501', null, 'clients cannot create grants directly');
select throws_ok(format($$select ops.files_get_file(%L)$$, pg_temp.f(1)), '42501', null, 'clients cannot call ops.files_* functions');
reset role;
set local role service_role;
select throws_ok($$select count(*) from public.drive_objects$$, '42501', null, 'even the service role has no table grant (ops functions only)');
reset role;

-- Archived-year freeze ------------------------------------------------------------------------------------------------
update public.academic_years set status = 'archived', archived_at = now(), archived_by = pg_temp.u(1) where label = '2026-27';
set local role service_role;
select throws_ok(format($$select ops.files_update_file(%L, '{"display_name": "x"}'::jsonb)$$, pg_temp.f(2)), '55000', null, 'files of an archived year cannot be edited');
select throws_ok(format($$select ops.files_insert_version(jsonb_build_object('id', %L, 'file_id', %L, 'version_no', 2, 'mime_type', 'application/pdf', 'size_bytes', 1, 'upload_state', 'pending', 'created_by', %L, 'created_at', now()))$$,
  pg_temp.v(20), pg_temp.f(2), pg_temp.u(2)), '55000', null, 'no new version can be added in an archived year');
select throws_ok(format($$select ops.files_insert_file(jsonb_build_object('id', %L, 'owner_id', %L, 'academic_year_id', %L, 'purpose', 'library', 'display_name', 'n', 'visibility', 'class', 'created_at', now(), 'updated_at', now()))$$,
  pg_temp.f(30), pg_temp.u(2), (select id from y)), '55000', null, 'no new file can be created in an archived year');
reset role;
select ok(private.can_read_file(pg_temp.u(3), pg_temp.f(2)), 'a historical member can still read class files of an archived year');
select ok(not private.can_read_file(pg_temp.u(5), pg_temp.f(2)), 'a user who was never a member cannot read an archived year''s files');
select ok(private.can_read_file(pg_temp.u(2), pg_temp.f(1)), 'the owner can still read their own file in an archived year');

select * from finish();
rollback;
