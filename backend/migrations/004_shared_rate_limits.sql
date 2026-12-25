-- ============================================================
-- CodeMentor AI — Migration 004: Shared Multi-Instance Rate Limiting
-- Additive, non-destructive migration (service_role access only).
-- ============================================================

create table if not exists public.rate_limit_counters (
  bucket_key text primary key,
  window_start bigint not null,
  hit_count integer not null default 1
);

create index if not exists idx_rate_limit_window on public.rate_limit_counters(window_start);

alter table public.rate_limit_counters enable row level security;
revoke all on public.rate_limit_counters from anon, authenticated;
grant all on public.rate_limit_counters to service_role;

-- Atomic fixed-window counter increment across all backend instances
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
  -- Opportunistic cleanup of old windows
  delete from public.rate_limit_counters where window_start < (v_now - greatest(120, p_window_seconds * 2));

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
