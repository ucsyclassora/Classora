-- 0007 — idempotency keys and background job ledger (server-only tables).
-- Preconditions: 0006. Row-count impact: none. Scheduler/cron objects are deferred to 0017 (D-004 open).

create table public.idempotency_keys (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid not null references public.profiles (id) on delete restrict,
  scope           text not null check (char_length(scope) between 1 and 100),
  key             text not null check (char_length(key) between 8 and 128),
  request_hash    bytea not null,
  response_status integer null,
  response_body   jsonb null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  constraint idempotency_keys_unique unique (actor_id, scope, key)
);
create index idempotency_keys_expires_idx on public.idempotency_keys (expires_at);
select private.harden_table('public.idempotency_keys');
grant select, insert, update, delete on public.idempotency_keys to service_role;

create table public.background_jobs (
  id           uuid primary key default gen_random_uuid(),
  job_type     text not null check (char_length(job_type) between 1 and 100),
  dedupe_key   text not null check (char_length(dedupe_key) between 1 and 200),
  payload      jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 8192),
  state        text not null default 'queued' check (state in ('queued', 'running', 'succeeded', 'failed', 'dead')),
  run_at       timestamptz not null default now(),
  attempts     integer not null default 0,
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  locked_until timestamptz null,
  last_error   text null check (last_error is null or char_length(last_error) <= 500),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz null,
  constraint background_jobs_dedupe unique (job_type, dedupe_key)
);
create index background_jobs_due_idx on public.background_jobs (state, run_at);
select private.harden_table('public.background_jobs');
grant select, insert, update, delete on public.background_jobs to service_role;

-- Duplicate enqueue is a no-op (returns null).
create or replace function ops.enqueue_job(
  p_job_type text, p_dedupe_key text, p_payload jsonb default '{}'::jsonb, p_run_at timestamptz default now()
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.background_jobs (job_type, dedupe_key, payload, run_at)
  values (p_job_type, p_dedupe_key, coalesce(p_payload, '{}'::jsonb), coalesce(p_run_at, now()))
  on conflict (job_type, dedupe_key) do nothing
  returning id
$$;

-- Claim due jobs (SKIP LOCKED). Stale `running` jobs whose lock expired are re-claimed until max_attempts.
create or replace function ops.claim_jobs(p_limit integer default 10, p_lock_seconds integer default 300)
returns setof public.background_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.background_jobs
     set state = 'dead', finished_at = now(), last_error = coalesce(last_error, 'lock expired after max attempts')
   where state = 'running' and locked_until < now() and attempts >= max_attempts;

  return query
  with due as (
    select j.id
      from public.background_jobs j
     where (j.state = 'queued' and j.run_at <= now())
        or (j.state = 'running' and j.locked_until < now() and j.attempts < j.max_attempts)
     order by j.run_at
     limit greatest(1, least(coalesce(p_limit, 10), 50))
       for update skip locked
  )
  update public.background_jobs j
     set state = 'running',
         attempts = j.attempts + 1,
         locked_until = now() + pg_catalog.make_interval(secs => greatest(10, coalesce(p_lock_seconds, 300)))
    from due
   where j.id = due.id
  returning j.*;
end
$$;

create or replace function ops.complete_job(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.background_jobs
     set state = 'succeeded', finished_at = now(), locked_until = null, last_error = null
   where id = p_id and state = 'running'
$$;

-- Sanitized error only (<= 500 chars). Retries with backoff until max_attempts, then dead-letters + audits.
create or replace function ops.fail_job(p_id uuid, p_error text, p_retry_in_seconds integer default 60)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.background_jobs;
begin
  select * into v_job from public.background_jobs j where j.id = p_id and j.state = 'running' for update;
  if v_job.id is null then
    return;
  end if;
  if v_job.attempts >= v_job.max_attempts then
    update public.background_jobs
       set state = 'dead', finished_at = now(), locked_until = null, last_error = left(coalesce(p_error, 'failed'), 500)
     where id = p_id;
    perform private.record_audit(null, 'job.dead_lettered', 'background_job', p_id::text, null, 'failed', null,
                                 jsonb_build_object('job_type', v_job.job_type, 'attempts', v_job.attempts));
  else
    update public.background_jobs
       set state = 'queued', locked_until = null, last_error = left(coalesce(p_error, 'failed'), 500),
           run_at = now() + pg_catalog.make_interval(secs => greatest(1, coalesce(p_retry_in_seconds, 60)))
     where id = p_id;
  end if;
end
$$;

revoke all on function ops.enqueue_job(text, text, jsonb, timestamptz) from public, anon, authenticated, service_role;
revoke all on function ops.claim_jobs(integer, integer) from public, anon, authenticated, service_role;
revoke all on function ops.complete_job(uuid) from public, anon, authenticated, service_role;
revoke all on function ops.fail_job(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function ops.enqueue_job(text, text, jsonb, timestamptz) to service_role;
grant execute on function ops.claim_jobs(integer, integer) to service_role;
grant execute on function ops.complete_job(uuid) to service_role;
grant execute on function ops.fail_job(uuid, text, integer) to service_role;
