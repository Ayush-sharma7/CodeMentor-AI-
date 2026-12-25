-- ============================================================
-- CodeMentor AI — Migration 005: Consolidated Security Deps & Atomic RPCs
-- Fully idempotent & non-destructive. Safe to run on fresh or existing DBs.
-- ============================================================

-- 1. Persistent revoked session JTIs (logout invalidation)
create table if not exists public.revoked_tokens (
  jti text primary key,
  user_id uuid references public.users(id) on delete cascade,
  expires_at bigint not null
);

create index if not exists idx_revoked_tokens_expires on public.revoked_tokens(expires_at);
create index if not exists idx_revoked_tokens_user on public.revoked_tokens(user_id);

-- 2. Per-user session invalidation timestamp (password change / account deletion)
create table if not exists public.user_session_versions (
  user_id uuid primary key references public.users(id) on delete cascade,
  invalid_before bigint not null
);

-- 3. Shared multi-instance fixed-window rate-limit counters
create table if not exists public.rate_limit_counters (
  bucket_key text primary key,
  window_start bigint not null,
  hit_count integer not null default 1
);

create index if not exists idx_rate_limit_window on public.rate_limit_counters(window_start);

-- Strict RLS & service_role-only grants
alter table public.revoked_tokens enable row level security;
alter table public.user_session_versions enable row level security;
alter table public.rate_limit_counters enable row level security;

revoke all on public.revoked_tokens from public, anon, authenticated;
revoke all on public.user_session_versions from public, anon, authenticated;
revoke all on public.rate_limit_counters from public, anon, authenticated;

grant all on public.revoked_tokens to service_role;
grant all on public.user_session_versions to service_role;
grant all on public.rate_limit_counters to service_role;

-- Atomic fixed-window rate-limit increment with opportunistic expiry cleanup
create or replace function public.increment_rate_limit(
  p_bucket_key text,
  p_window_seconds integer,
  p_limit integer
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_win bigint := (v_now / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds);
  v_count integer;
begin
  delete from public.rate_limit_counters
  where window_start < (v_now - greatest(120, p_window_seconds * 2));

  insert into public.rate_limit_counters (bucket_key, window_start, hit_count)
  values (p_bucket_key, v_win, 1)
  on conflict (bucket_key) do update set
    hit_count = case
      when public.rate_limit_counters.window_start = v_win then public.rate_limit_counters.hit_count + 1
      else 1
    end,
    window_start = v_win
  returning hit_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.increment_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, integer, integer) to service_role;

-- Atomic account deletion + session invalidation in one transaction
create or replace function public.delete_user_and_invalidate(
  p_user_id uuid
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_deleted integer;
begin
  -- Record invalidation marker first inside the same transaction
  insert into public.user_session_versions (user_id, invalid_before)
  values (p_user_id, v_now)
  on conflict (user_id) do update set invalid_before = excluded.invalid_before;

  delete from public.users where id = p_user_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.delete_user_and_invalidate(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_and_invalidate(uuid) to service_role;

-- Scheduled / on-demand expiry cleanup helper for revoked tokens & stale rate-limit windows
create or replace function public.cleanup_security_state()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_tok integer;
  v_rl integer;
begin
  delete from public.revoked_tokens where expires_at < v_now;
  get diagnostics v_tok = row_count;

  delete from public.rate_limit_counters where window_start < (v_now - 300);
  get diagnostics v_rl = row_count;

  return jsonb_build_object('revoked_tokens_deleted', v_tok, 'rate_limits_deleted', v_rl);
end;
$$;

revoke all on function public.cleanup_security_state() from public, anon, authenticated;
grant execute on function public.cleanup_security_state() to service_role;

-- Read-only schema dependency verification RPC (used by health_check / readiness)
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
begin
  return jsonb_build_object(
    'increment_rate_limit', v_has_inc,
    'delete_user_and_invalidate', v_has_del
  );
end;
$$;

revoke all on function public.check_security_deps() from public, anon, authenticated;
grant execute on function public.check_security_deps() to service_role;
