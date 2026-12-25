-- ============================================================
-- CodeMentor AI — Migration 006: Atomic consume_once & Persistent AI Quota
-- Fully idempotent & non-destructive. Safe to run on fresh or existing DBs.
-- ============================================================

-- 1. Persistent cross-instance daily AI usage & token budgets
create table if not exists public.ai_daily_usage (
  subject text not null,
  usage_date date not null,
  requests integer not null default 0,
  tokens integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (subject, usage_date)
);

create index if not exists idx_ai_daily_usage_date on public.ai_daily_usage(usage_date);

alter table public.ai_daily_usage enable row level security;
revoke all on public.ai_daily_usage from public, anon, authenticated;
grant all on public.ai_daily_usage to service_role;

-- 2. Atomic single-use token/quiz consumption via plain INSERT on PK
create or replace function public.consume_once(
  p_jti text,
  p_user_id uuid,
  p_expires_at bigint
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_inserted integer;
begin
  delete from public.revoked_tokens where expires_at < v_now;

  insert into public.revoked_tokens (jti, user_id, expires_at)
  values (p_jti, p_user_id, p_expires_at)
  on conflict (jti) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

revoke all on function public.consume_once(text, uuid, bigint) from public, anon, authenticated;
grant execute on function public.consume_once(text, uuid, bigint) to service_role;

-- 3. Release a consumed lock when downstream result persistence fails (allows retry)
create or replace function public.release_consumed(
  p_jti text
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_deleted integer;
begin
  delete from public.revoked_tokens where jti = p_jti;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.release_consumed(text) from public, anon, authenticated;
grant execute on function public.release_consumed(text) to service_role;

-- 4. Atomic AI daily quota increment across serverless instances
create or replace function public.record_ai_quota_usage(
  p_subject text,
  p_usage_date date,
  p_add_tokens integer
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_reqs integer;
  v_tokens integer;
begin
  insert into public.ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
  values (p_subject, p_usage_date, 1, greatest(0, coalesce(p_add_tokens, 0)), now())
  on conflict (subject, usage_date) do update set
    requests = public.ai_daily_usage.requests + 1,
    tokens = public.ai_daily_usage.tokens + greatest(0, coalesce(p_add_tokens, 0)),
    updated_at = now()
  returning requests, tokens into v_reqs, v_tokens;

  return jsonb_build_object('requests', v_reqs, 'tokens', v_tokens);
end;
$$;

revoke all on function public.record_ai_quota_usage(text, date, integer) from public, anon, authenticated;
grant execute on function public.record_ai_quota_usage(text, date, integer) to service_role;

-- 5. Update expiry cleanup helper to include stale AI quota rows (> 30 days)
create or replace function public.cleanup_security_state()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_tok integer;
  v_rl integer;
  v_ai integer;
begin
  delete from public.revoked_tokens where expires_at < v_now;
  get diagnostics v_tok = row_count;

  delete from public.rate_limit_counters where window_start < (v_now - 300);
  get diagnostics v_rl = row_count;

  delete from public.ai_daily_usage where usage_date < (current_date - 30);
  get diagnostics v_ai = row_count;

  return jsonb_build_object(
    'revoked_tokens_deleted', v_tok,
    'rate_limits_deleted', v_rl,
    'ai_daily_usage_deleted', v_ai
  );
end;
$$;

revoke all on function public.cleanup_security_state() from public, anon, authenticated;
grant execute on function public.cleanup_security_state() to service_role;

-- 6. Update read-only schema dependency verification RPC
create or replace function public.check_security_deps()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_has_inc boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'increment_rate_limit'
  );
  v_has_del boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'delete_user_and_invalidate'
  );
  v_has_consume boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consume_once'
  );
  v_has_release boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'release_consumed'
  );
  v_has_quota boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'record_ai_quota_usage'
  );
begin
  return jsonb_build_object(
    'increment_rate_limit', v_has_inc,
    'delete_user_and_invalidate', v_has_del,
    'consume_once', v_has_consume,
    'release_consumed', v_has_release,
    'record_ai_quota_usage', v_has_quota
  );
end;
$$;

revoke all on function public.check_security_deps() from public, anon, authenticated;
grant execute on function public.check_security_deps() to service_role;
