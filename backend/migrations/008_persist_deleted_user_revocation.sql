-- ============================================================
-- Migration 008: Keep deleted-user revocation markers after DELETE
-- ============================================================
-- Without dropping the ON DELETE CASCADE FK, delete_user_and_invalidate()
-- wrote invalid_before and immediately cascaded it away when deleting
-- public.users, allowing unexpired JWTs for deleted accounts to skip
-- revocation checks. user_session_versions stores only (uuid, unix_ts).

alter table public.user_session_versions
  drop constraint if exists user_session_versions_user_id_fkey;
