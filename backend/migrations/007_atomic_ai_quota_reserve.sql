-- ============================================================
-- CodeMentor AI — Migration 007: Atomic AI Quota Reserve & Token Accounting
-- Fully idempotent & non-destructive. Safe to run on fresh or existing DBs.
-- ============================================================

-- 1. Atomically reserve 1 AI request slot BEFORE calling Gemini.
--    Rejects if current requests >= p_max_requests OR tokens >= p_max_tokens.
create or replace function public.reserve_ai_quota(
  p_subject text,
  p_usage_date date,
  p_max_requests integer,
  p_max_tokens integer
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_reqs integer;
  v_tokens integer;
begin
  if coalesce(p_max_requests, 0) <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'request_limit', 'requests', 0, 'tokens', 0);
  end if;
  if coalesce(p_max_tokens, 0) <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'token_limit', 'requests', 0, 'tokens', 0);
  end if;

  insert into public.ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
  values (p_subject, p_usage_date, 1, 0, now())
  on conflict (subject, usage_date) do update set
    requests = public.ai_daily_usage.requests + 1,
    updated_at = now()
  where public.ai_daily_usage.requests < p_max_requests
    and public.ai_daily_usage.tokens < p_max_tokens
  returning requests, tokens into v_reqs, v_tokens;

  if found then
    return jsonb_build_object('allowed', true, 'reason', '', 'requests', v_reqs, 'tokens', v_tokens);
  end if;

  select requests, tokens into v_reqs, v_tokens
  from public.ai_daily_usage
  where subject = p_subject and usage_date = p_usage_date;

  if coalesce(v_reqs, 0) >= p_max_requests then
    return jsonb_build_object('allowed', false, 'reason', 'request_limit', 'requests', coalesce(v_reqs, 0), 'tokens', coalesce(v_tokens, 0));
  end if;
  return jsonb_build_object('allowed', false, 'reason', 'token_limit', 'requests', coalesce(v_reqs, 0), 'tokens', coalesce(v_tokens, 0));
end;
$$;

revoke all on function public.reserve_ai_quota(text, date, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_quota(text, date, integer, integer) to service_role;

-- 2. Add real consumed token count AFTER Gemini responds (does NOT increment requests).
create or replace function public.add_ai_quota_tokens(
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
  values (p_subject, p_usage_date, 0, greatest(0, coalesce(p_add_tokens, 0)), now())
  on conflict (subject, usage_date) do update set
    tokens = public.ai_daily_usage.tokens + greatest(0, coalesce(p_add_tokens, 0)),
    updated_at = now()
  returning requests, tokens into v_reqs, v_tokens;

  return jsonb_build_object('requests', v_reqs, 'tokens', v_tokens);
end;
$$;

revoke all on function public.add_ai_quota_tokens(text, date, integer) from public, anon, authenticated;
grant execute on function public.add_ai_quota_tokens(text, date, integer) to service_role;

-- 3. Update read-only schema dependency verification RPC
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
  v_has_reserve boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reserve_ai_quota'
  );
  v_has_add_tok boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'add_ai_quota_tokens'
  );
begin
  return jsonb_build_object(
    'increment_rate_limit', v_has_inc,
    'delete_user_and_invalidate', v_has_del,
    'consume_once', v_has_consume,
    'release_consumed', v_has_release,
    'record_ai_quota_usage', v_has_quota,
    'reserve_ai_quota', v_has_reserve,
    'add_ai_quota_tokens', v_has_add_tok
  );
end;
$$;

revoke all on function public.check_security_deps() from public, anon, authenticated;
grant execute on function public.check_security_deps() to service_role;
