-- ============================================================
-- CodeMentor AI — Migration 002: Security & Atomic Registration
-- Safe, idempotent upgrade for existing Supabase deployments.
-- ============================================================

-- Tighten NOT NULL on user-owned tables (clean any orphan rows first if needed)
do $$
begin
  alter table public.submissions alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on submissions.user_id: %', sqlerrm;
end $$;

do $$
begin
  alter table public.learning_progress alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on learning_progress.user_id: %', sqlerrm;
end $$;

do $$
begin
  alter table public.quiz_results alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on quiz_results.user_id: %', sqlerrm;
end $$;

do $$
begin
  alter table public.ai_history alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on ai_history.user_id: %', sqlerrm;
end $$;

do $$
begin
  alter table public.interview_sessions alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on interview_sessions.user_id: %', sqlerrm;
end $$;

do $$
begin
  alter table public.saved_snippets alter column user_id set not null;
exception when others then
  raise notice 'Skipping NOT NULL on saved_snippets.user_id: %', sqlerrm;
end $$;

-- Atomic registration RPC (service_role only)
create or replace function public.create_user_with_progress(
  p_id uuid,
  p_email text,
  p_full_name text,
  p_password_hash text,
  p_skill_level text,
  p_topics text[]
)
returns public.users
language plpgsql
security invoker
as $$
declare
  v_user public.users;
  v_topic text;
begin
  insert into public.users (
    id, email, full_name, password_hash, skill_level, goal, bio,
    current_streak, best_streak, last_active_date, created_at
  )
  values (
    p_id, lower(trim(p_email)), coalesce(nullif(trim(p_full_name), ''), 'Student'),
    p_password_hash,
    case when p_skill_level in ('Beginner', 'Intermediate', 'Advanced') then p_skill_level else 'Beginner' end,
    'Master DSA & ace coding interviews', '',
    1, 1, current_date, now()
  )
  returning * into v_user;

  if p_topics is not null then
    foreach v_topic in array p_topics loop
      insert into public.learning_progress (
        id, user_id, topic, problems_attempted, problems_solved,
        quiz_accuracy, mastery_score, last_practiced_at
      )
      values (gen_random_uuid(), v_user.id, v_topic, 0, 0, 0.0, 0.0, now())
      on conflict (user_id, topic) do nothing;
    end loop;
  end if;

  return v_user;
end;
$$;

revoke all on function public.create_user_with_progress(uuid, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.create_user_with_progress(uuid, text, text, text, text, text[]) to service_role;
