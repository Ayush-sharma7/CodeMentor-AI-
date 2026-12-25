-- ============================================================
-- CodeMentor AI — Migration 003: Persistent Session Revocation
-- Additive, non-destructive migration (service_role access only).
-- ============================================================

create table if not exists public.revoked_tokens (
  jti text primary key,
  user_id uuid references public.users(id) on delete cascade,
  expires_at bigint not null
);

create table if not exists public.user_session_versions (
  user_id uuid primary key references public.users(id) on delete cascade,
  invalid_before bigint not null
);

create index if not exists idx_revoked_tokens_expires on public.revoked_tokens(expires_at);

alter table public.revoked_tokens enable row level security;
alter table public.user_session_versions enable row level security;

-- Lock down direct client access; backend service_role manages revocations
revoke all on public.revoked_tokens from anon, authenticated;
revoke all on public.user_session_versions from anon, authenticated;
grant all on public.revoked_tokens to service_role;
grant all on public.user_session_versions to service_role;
