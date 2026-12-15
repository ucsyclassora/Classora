begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select ops.record_app_audit(null, 'job.dead_lettered', 'background_job', 'x', null, 'failed', null, '{"password":"hunter2","count":3}'::jsonb);
select is((select metadata ->> 'password' from public.audit_events order by id desc limit 1), '[redacted]', 'secret-looking metadata keys are redacted');
select is((select (metadata ->> 'count')::int from public.audit_events order by id desc limit 1), 3, 'other metadata survives');
select throws_ok($$update public.audit_events set reason = 'x'$$, '55000', null, 'audit rows cannot be updated');
select throws_ok($$delete from public.audit_events$$, '55000', null, 'audit rows cannot be deleted');
select throws_ok($$truncate public.audit_events$$, '55000', null, 'audit table cannot be truncated');
select throws_ok($$select ops.record_app_audit(null, 'Bad Action', 'x')$$, '23514', null, 'malformed action keys are rejected');
set local role authenticated;
select throws_ok($$insert into public.audit_events (actor_type, action, outcome) values ('system', 'a.b', 'success')$$, '42501', null, 'clients cannot insert audit rows');
reset role;

select * from finish();
rollback;
