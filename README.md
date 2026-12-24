# CodeMentor AI

> **Learn to Code. Understand Logic. Master Problem Solving.**

**Live Deployment:** https://codementor-ai-three-ashen.vercel.app

A full-stack, Python-focused AI coding tutor and DSA learning platform built with **React + Vite + Tailwind CSS v4 + Monaco Editor + Recharts** and **Python + FastAPI + Scikit-learn (TF-IDF RAG & Semantic Search)**.

---

## Key Features
- **AI Coding Workspace (Python)** — Explain, Debug, Optimize, **Code Review**, Generate Code, Generate Test Cases, **Beginner/Intermediate/Advanced** modes, **7-step structured mentor breakdown**, **SSE streaming**, token estimate, explicit *Generated (untested)* badge, RAG citations, Agent Pipeline Trace, and follow-up **Socratic Chat**.
- **Python Playground & Sandbox** — Monaco editor, custom **`stdin`**, `Ctrl+Enter` run, Copy/Download `.py`/Clear/Reset, automated DSA test grading, readable `error_summary`, and honest isolation status (`docker` | `remote` | `local-restricted`).
- **DSA Learning (11 Python Topics)** — Arrays, Strings, Searching, Sorting, Recursion, Linked Lists, Stacks, Queues, Trees, Graphs, and Dynamic Programming — 15 verified problems, difficulty filters, per-user status badges, and TF-IDF semantic search.
- **Dynamic AI Quiz Generator** — Topic-, difficulty-, and count-configurable MCQs with grading, explanations, and history.
- **AI Interview Prep** — One-question-at-a-time mock interviews with timer, hints, structured rubric evaluation, model answer, and history.
- **Personalized Learning Roadmap** — Prerequisite-ordered 11-topic roadmap with weak areas and 1-click Practice/Quiz links.
- **Saved Snippets & Conversation Search** — Bookmark, favorite, search, copy, download, or send snippets straight to Playground/AI Workspace.
- **Dashboard & Analytics** — Real stored KPIs, **7-Day Learning Activity chart**, Recharts Bar/Radar/Area charts, recently studied topics, streak tracking, **Markdown/JSON Progress Report export**, and in-app **Feedback**.
- **Accounts & Profile Menu** — Sign Up, Sign In, Demo Student login (`student@codementor.ai` / `demo1234`), Edit Profile, Change Password, Delete Account, and Sign Out.
- **Modern UX** — **Dark / Light theme toggle**, desktop-collapsible sidebar, **`Ctrl+K` Quick Jump**, skeleton loaders, and ErrorBoundary.

---

## Quick Start (Local)

### Backend (FastAPI)
```powershell
cd backend
# Optional: copy .env.example to .env
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Swagger docs: http://127.0.0.1:8000/docs

### Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
App: http://localhost:5173

### Run Automated Tests & Production Build
```powershell
# Full backend test suite (API, security hardening, and critical bugfix tests)
..\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v

# Frontend production build
cd frontend
npm run build
```

---

## Team-of-5 Ownership Guide
| Role | Primary Files |
|---|---|
| UI/UX & Shell | `frontend/src/index.css`, `App.jsx`, `DashboardView.jsx`, `ProfileMenu.jsx`, `Skeleton.jsx`, `QuickJumpModal.jsx` |
| Workspace & Playground | `AssistantView.jsx`, `PlaygroundView.jsx`, `SnippetsView.jsx` |
| Learning Modules | `DsaLearningView.jsx`, `QuizView.jsx`, `InterviewView.jsx`, `RoadmapView.jsx`, `backend/app/dsa_data.py`, `learning_bank.py` |
| Backend, Auth & DB | `backend/app/main.py`, `auth.py`, `config.py`, `middleware.py`, `db.py`, `db_supabase.py`, `backend/supabase_schema.sql` |
| AI, RAG & Sandbox | `backend/app/ai_engine.py`, `analyzer.py`, `rag.py`, `recommender.py`, `sandbox.py`, `knowledge_base/` |

---

## Environment & Security Notes
- See [backend/.env.example](backend/.env.example) (dev) and [backend/.env.production.example](backend/.env.production.example) (prod).
- **Database Persistence (9 tables):** Both SQLite (`LocalDatabase`, local dev) and Supabase PostgreSQL (`SupabaseDatabase` in [backend/app/db_supabase.py](backend/app/db_supabase.py)) implement the full 9-table contract (`users`, `problems`, `submissions`, `learning_progress`, `quiz_results`, `ai_history`, `interview_sessions`, `saved_snippets`, `feedback`). Run [backend/supabase_schema.sql](backend/supabase_schema.sql) and set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`. Set `REQUIRE_PERSISTENT_DB=true` in production to fail startup instead of falling back to SQLite. `/api/health` always reports the **actual** active provider (`db_provider`), live `db_healthy`, and `db_table_count: 9`.
- **Code Execution Isolation:** Use `docker compose -f docker/docker-compose.yml up --build` (`SANDBOX_MODE=docker`) or configure `REMOTE_SANDBOX_URL` (`SANDBOX_MODE=remote`) for hard OS isolation. `SANDBOX_MODE=docker` **never** falls back silently to local Python — missing Docker or daemon startup errors (exit `125`/`126`/`127`) return HTTP `503`. Set `REQUIRE_ISOLATED_SANDBOX=true` in production to block `local-restricted` execution with HTTP `503`. Both normal runs and automated test grading share a bounded concurrency semaphore (`SANDBOX_MAX_CONCURRENCY`, queue timeout `SANDBOX_QUEUE_TIMEOUT_SECONDS`, HTTP `429` when busy).
- **API Keys:** Never expose `GEMINI_API_KEY`, `AUTH_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` in frontend code.
