# CodeMentor AI — Architecture & Engineering Reference

## 1. System Architecture

```mermaid
flowchart LR
    U["Student Browser"] --> FE["React + Vite + Tailwind + Monaco + Recharts"]
    FE -->|REST + SSE| MW["FastAPI Middleware (Rate Limit, Audit Log, Security Headers, Metrics)"]
    MW --> API["FastAPI Route Layer (/api/*)"]
    API --> AUTH["Auth (scrypt + HMAC-SHA256)"]
    API --> AI["AI Mentor Engine (Prompt Guard, Cache, Model Router, AST, TF-IDF RAG, Gemini)"]
    API --> SB["Sandbox Executor (docker | remote | local-restricted + Semaphore)"]
    API --> DB["DB Repository Layer (SupabaseDatabase | LocalDatabase SQLite)"]
    DB --> PG[("Supabase PostgreSQL (9 tables + RLS)")]
```

---

## 2. Database ER Diagram (9 Tables)

```mermaid
erDiagram
    users ||--o{ submissions : submits
    users ||--o{ learning_progress : tracks
    users ||--o{ quiz_results : completes
    users ||--o{ ai_history : logs
    users ||--o{ interview_sessions : practices
    users ||--o{ saved_snippets : saves
    users ||--o{ feedback : submits
    problems ||--o{ submissions : grades

    users {
        uuid id PK
        text email UK
        text full_name
        text password_hash
        text skill_level
        text goal
        text bio
        int current_streak
        int best_streak
        date last_active_date
    }
    problems {
        text id PK
        text title
        text topic
        text difficulty
        jsonb test_cases
    }
    submissions {
        uuid id PK
        uuid user_id FK
        text problem_id FK
        text status
        int passed_tests
        int total_tests
        float runtime_ms
    }
    learning_progress {
        uuid id PK
        uuid user_id FK
        text topic
        int problems_attempted
        int problems_solved
        float quiz_accuracy
        float mastery_score
    }
    quiz_results {
        uuid id PK
        uuid user_id FK
        text topic
        text difficulty
        int score
        float accuracy
    }
    ai_history {
        uuid id PK
        uuid user_id FK
        text mode
        text prompt_or_code
        jsonb rag_sources
        text provider
    }
    interview_sessions {
        uuid id PK
        uuid user_id FK
        text topic
        text difficulty
        int score
        text verdict
    }
    saved_snippets {
        uuid id PK
        uuid user_id FK
        text title
        text topic
        text code
        bool is_favorite
    }
    feedback {
        uuid id PK
        uuid user_id FK
        text category
        int rating
        text message
    }
```

---

## 3. Sandbox Security Architecture

| Layer | `docker` Mode (Production) | `remote` Mode | `local-restricted` Mode (Dev / Vercel Fallback) |
|---|---|---|---|
| **Network** | `--network none` | Isolated external runner | No hard OS namespace |
| **Capabilities** | `--cap-drop=ALL`, `no-new-privileges` | External runner policy | AST import/call deny-list |
| **Filesystem** | `--read-only`, `--tmpfs /tmp:noexec,nosuid,size=16m`, code mounted `:ro` | External runner policy | Temp directory + AST guard |
| **Resources** | `--memory 128m --memory-swap 128m --cpus 0.5 --pids-limit 64` | External runner limits | `timeout` + output cap (8 KB) |
| **Secrets** | Stripped `env` | Stripped `env` | Stripped `env` |
| **Concurrency** | `BoundedSemaphore(SANDBOX_MAX_CONCURRENCY)` | `BoundedSemaphore` | `BoundedSemaphore` |

- **Fail-closed Docker behavior:** When `SANDBOX_MODE=docker`, `sandbox.py` probes `docker info` before reporting `is_hard_isolated: true` and **never** falls back to local Python execution. Missing Docker or startup exit codes `125`/`126`/`127` return HTTP `503` (`docker-unavailable` / `docker-startup-failed`).
- **Concurrency & Queueing:** Both `execute_python` and `run_test_cases` share `_SANDBOX_SEMAPHORE` (`SANDBOX_MAX_CONCURRENCY`, queue timeout `SANDBOX_QUEUE_TIMEOUT_SECONDS`), returning HTTP `429` when full and releasing safely in `finally:`.
- **Production Gates:** Set `REQUIRE_ISOLATED_SANDBOX=true` to refuse `local-restricted` execution with HTTP `503`, and set `REQUIRE_PERSISTENT_DB=true` to fail startup when Supabase credentials or connectivity are missing.
- **Known Limitation:** Serverless platforms like Vercel cannot run a Docker daemon; attach `REMOTE_SANDBOX_URL` (`SANDBOX_MODE=remote`) or deploy the backend on Docker/Render to achieve hard OS isolation.

---

## 4. API Reference Summary

| Group | Endpoints |
|---|---|
| **Health & Metrics** | `GET /api/health`, `GET /api/metrics` |
| **Auth & Profile** | `POST /api/auth/signup`, `POST /api/auth/signin`, `GET /api/auth/me`, `PATCH /api/auth/profile`, `POST /api/auth/change-password`, `DELETE /api/auth/account`, `POST /api/auth/signout` |
| **AI Workspace** | `POST /api/assistant`, `POST /api/assistant/stream`, `POST /api/chat`, `POST /api/analyze`, `GET /api/assistant/history?q=` |
| **Knowledge Base (RAG)** | `GET /api/knowledge`, `POST /api/knowledge`, `GET /api/knowledge/search?q=` |
| **DSA & Roadmap** | `GET /api/dsa/topics`, `GET /api/dsa/problems`, `GET /api/dsa/problems/{id}`, `GET /api/dsa/search?q=`, `GET /api/roadmap?level=` |
| **Execution** | `POST /api/playground/run` |
| **Quiz & Interview** | `GET /api/quiz`, `POST /api/quiz/generate`, `POST /api/quiz/submit`, `POST /api/interview/start`, `POST /api/interview/evaluate`, `GET /api/interview/history` |
| **Snippets, Feedback, Export** | `GET/POST /api/snippets`, `PATCH /api/snippets/{id}/favorite`, `DELETE /api/snippets/{id}`, `POST /api/feedback`, `GET /api/reports/progress?format=markdown|json` |

---

## 5. Recommended GitHub Repository Metadata
- **Description:** `AI-powered Python coding tutor & DSA learning platform with RAG, AST analysis, Socratic chat, sandboxed execution, mock interviews, and personalized roadmaps.`
- **Website:** `https://codementor-ai-three-ashen.vercel.app`
- **Topics:** `ai`, `coding-tutor`, `python`, `fastapi`, `react`, `vite`, `tailwindcss`, `rag`, `dsa`, `gemini`, `monaco-editor`, `edtech`, `hackathon`

---

## 6. Troubleshooting Guide
1. **Unresolved `fastapi` import in IDE:** Select `c:\Users\OMEN\OneDrive\Desktop\GitHub\.venv\Scripts\python.exe` as your interpreter or reload window.
2. **Database resets on Vercel:** Set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` after running `backend/supabase_schema.sql` (and `backend/migrations/001_phase5_align_schema.sql` if upgrading).
3. **Playground shows `Local Restricted Subprocess`:** Vercel serverless cannot run Docker daemons. Deploy with `docker/docker-compose.yml` (`SANDBOX_MODE=docker`) or attach `REMOTE_SANDBOX_URL` (`SANDBOX_MODE=remote`).
4. **429 Rate Limit / Quota Exceeded:** Adjust `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_REQUEST_QUOTA`, or `AI_DAILY_TOKEN_QUOTA`.
