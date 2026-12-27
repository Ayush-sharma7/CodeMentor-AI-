# CodeMentor AI

> **Learn Python. Understand Logic. Master Problem Solving.**

**Live Deployment:** https://codementor-ai-three-ashen.vercel.app

A full-stack, Python-focused coding tutor and DSA learning platform built with **React + Vite + Tailwind CSS v4 + Monaco Editor + Recharts** and **Python + FastAPI + scikit-learn (lexical TF-IDF retrieval)**.

---

## Key Features
- **AI Coding Workspace (Python)** — Explicit **Run Mentor** trigger (mode switches never fire API calls), Explain / Debug (**Hint-First** gate) / Optimize (**Unified & Side-by-Side Diff**) / Code Review (severity badges + security/PEP 8 checks) / Test Cases / Generate modes, Beginner / Intermediate / Advanced levels, **Visual Step-by-Step Dry Run Tracer** (safe constrained AST interpreter — no `eval`/`exec`/imports), **Helpful / Not Helpful** response feedback, Copy Full Response, SSE streaming, honest provider badges, AST complexity estimates with confidence & assumptions, hybrid RAG citations, admin-only `.md`/`.txt` file upload, and follow-up Socratic Q&A.
- **Python Playground** — Monaco editor, account-isolated drafts + per-problem draft preservation, custom `stdin`, `Ctrl+Enter` execution, Save / Copy / Download `.py` / Clear / Reset with toast feedback, automated DSA test grading, clear stdout/stderr/test separation, and honest isolation status (`docker` | `remote` | `local-restricted`). Multi-language registry (`GET /api/languages`) keeps JavaScript, Java, and C++ clearly marked **Coming Soon** with no unsafe execution fallback.
- **DSA Learning (11 Python Topics, 55 Verified Problems)** — At least 5 verified problems per topic across Arrays, Strings, Searching, Sorting, Recursion, Linked Lists, Stacks, Queues, Trees, Graphs, and Dynamic Programming — with combined Status (Solved / Unsolved / Attempted / Bookmarked / Weak Topics), Difficulty, and Interview Relevance filters, per-user bookmarks, progressive hints, input/output formats, edge cases, and **TF-IDF keyword similarity search**.
- **AI Quiz & Mock Interviews** — Explicit **Generate Quiz** action (changing options never auto-calls AI), MCQ / Predict Output / Find the Bug / Time Complexity / Conceptual styles, optional countdown timer with confirmation before ending early, one-by-one or list view, **Retry Incorrect Only** review mode, weak-topic summary, plus Technical / HR / Mixed mock interviews with structured evaluation rubrics.
- **Dashboard, Spaced Repetition, Roadmap, Snippets & Analytics** — Real stored metrics, **SM-2 Spaced Repetition** revision reminders (`Due for Revision` with Mark Understood), difficulty-wise DSA performance, personalized **Onboarding Tour** (skill level, learning goals, preferred starting direction, skippable, saved per user), logically grouped sidebar navigation (**Overview / Learn / Practice / My Resources**), **Account Data Export (JSON)**, **Log Out All Devices**, **Privacy & Terms** summary, Dark / Light themes, `Ctrl+K` Quick Jump, and **PWA** support (static assets + offline fallback only; never caches `/api/*`).

---

## Architecture & Folder Structure
```text
CodeMentor-AI-/
├── frontend/                  # React 18 + Vite 6 + Tailwind CSS v4 + Monaco + Recharts
│   ├── public/favicon.svg     # App icon
│   ├── index.html             # SEO & Open Graph / Twitter metadata
│   ├── src/
│   │   ├── api.js             # Fetch wrapper, timeout/abort, HTTP error normalization, SSE parser
│   │   ├── draftStorage.js    # Account-namespaced drafts + safe legacy anonymous migration
│   │   ├── utils.js           # Routing helpers, password policy, chart themes, file download
│   │   ├── App.jsx            # Shell, URL routing, independent health/dashboard, theme, modals
│   │   └── components/        # Views, Auth/Profile/Feedback/QuickJump/Onboarding/Legal modals, Toast
│   └── tests/                 # Vitest + React Testing Library suite
├── backend/                   # FastAPI + SQLite (dev) / Supabase PostgreSQL (prod)
│   ├── app/
│   │   ├── main.py            # REST + SSE routes, auth gates, /api/health & admin diagnostics
│   │   ├── ai_engine.py       # Gemini integration, rule-based intent detection, diff & fallback engine
│   │   ├── analyzer.py        # AST static analyzer & complexity estimator (with confidence/assumptions)
│   │   ├── rag.py             # Heading-aware chunking + overlap + dedup + TF-IDF lexical retrieval
│   │   ├── recommender.py     # TF-IDF problem matcher & roadmap generator
│   │   ├── sandbox.py         # Docker / remote / local-restricted Python execution runner
│   │   ├── auth.py            # scrypt hashing, HMAC-SHA256 session tokens, revocation, quiz seals
│   │   ├── middleware.py      # Body size enforcement, safe IP resolution, rate limits, security headers
│   │   ├── db.py              # Local SQLite database layer
│   │   └── db_supabase.py     # Supabase PostgreSQL database layer
│   ├── evals/                 # Repeatable AI/RAG evaluation dataset and runner
│   └── tests/                 # Backend unit, security, streaming, and sandbox tests
├── docker/                    # Pinned Python 3.12.7 sandbox image (non-root UID 10001) & dev compose
├── docs/                      # Architecture, demo script, and measured AI_EVAL_REPORT.md
├── vercel.json                # Root Vercel services config (frontend + backend)
└── render.yaml                # Render backend deployment blueprint
```

---

## Local Development Setup

### Prerequisites
- Node.js 20+ (CI uses Node 22)
- Python 3.12+ (or compatible Python 3.x)

### Backend (FastAPI)
```powershell
cd backend
# Optional: copy .env.example to .env and configure GEMINI_API_KEY / SUPABASE_* if needed
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

### Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
App: http://localhost:5173 (Vite proxies `/api` to `http://127.0.0.1:8000`).

---

## Environment Variables
See [backend/.env.example](backend/.env.example), [backend/.env.production.example](backend/.env.production.example), and [frontend/.env.example](frontend/.env.example).

Key backend variables:
- `ENV` (`development` | `production`)
- `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_LITE_MODEL` (optional locally; when unset, backend runs in **Demo Mode** with rule-based logic)
- `AUTH_SECRET` (required min 32 chars in production)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `REQUIRE_PERSISTENT_DB=true`
- `SANDBOX_MODE` (`local` | `docker` | `remote`), `REQUIRE_ISOLATED_SANDBOX=true`, `REMOTE_SANDBOX_URL`, `REMOTE_SANDBOX_API_KEY`
- `ALLOW_DEMO_LOGIN` (defaults to `false` in production, `true` in development; frontend reads backend `/api/health`'s `demo_login_enabled` flag and fails closed)
- `ADMIN_API_KEY`, `ADMIN_EMAILS` (admin-only RAG upload, diagnostics, metrics)
- `FRONTEND_ORIGINS` (explicit allowed CORS origins)

Key frontend variables:
- `VITE_API_URL` (leave empty for local Vite proxy or same-origin Vercel services; set to deployed FastAPI URL without trailing slash when hosting separately)
- `VITE_ENABLE_DEMO_LOGIN` (optional client override; cannot enable demo login if backend `ALLOW_DEMO_LOGIN=false`)

**Never expose `GEMINI_API_KEY`, `AUTH_SECRET`, `ADMIN_API_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` in frontend code.**

---

## Testing & Verification Commands
```powershell
# Frontend lint (ESLint + secret/unsafe pattern scan)
cd frontend
npm run lint

# Frontend unit & component tests (Vitest)
npm test

# Frontend production build
npm run build

# Backend analyzer, RAG, AI engine, and sandbox unit tests (no httpx2 required)
cd ..
python -m unittest backend/tests/test_analyzer_rag_engine.py -v

# Full backend integration & security suite (requires Starlette TestClient HTTP dep)
python -m unittest discover -s backend/tests -v

# Repeatable AI/RAG evaluation report
python backend/evals/run_eval.py
```

---

## Deployment Notes

### DSA catalog migration

The curated catalog contains 55 problems across 11 topics. After deploying a
catalog change, run the following from a trusted backend environment configured
for the intended Supabase project.

```powershell
cd backend
python -m scripts.seed_supabase --check
python -m scripts.seed_supabase
python -m scripts.seed_supabase --check
```

The seed command inserts missing IDs and leaves existing problem rows and
learner progress intact. It verifies the expected IDs after writing and exits
nonzero if any are missing. The check command performs no writes. Changes to
existing problem content require a separate, reviewed migration. Keep
`SEED_PROBLEMS_ON_STARTUP=false` in production and run this migration once
per catalog release.

- **Vercel (`vercel.json` / `frontend/vercel.json`)**: Routes `/api/(.*)` to the FastAPI backend service and `/(.*)` to the SPA `index.html` so direct route refreshes (`/assistant`, `/playground?problem=two-sum`, etc.) work cleanly.
- **Render (`render.yaml`)**: Runs FastAPI with `ENV=production`, `REQUIRE_PERSISTENT_DB=true`, `REQUIRE_ISOLATED_SANDBOX=true`, `SANDBOX_MODE=remote`, and `ALLOW_DEMO_LOGIN=false`.
- **Docker sandbox (`docker/sandbox.Dockerfile`)**: Pinned to `python:3.12.7-slim` running as non-root `10001:10001` with `--network none`, `--ipc=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, memory/CPU/PID limits, and output caps.

---

## Known Limitations & Security Notes
- **Session token storage**: Bearer tokens are currently stored in `localStorage`. Migrating to `HttpOnly; Secure; SameSite` cookies requires coordinated backend cookie, CSRF, CORS, and Vercel/Render cross-origin configuration.
- **Hybrid RAG & optional embeddings**: Knowledge-base retrieval uses **Okapi BM25 + TF-IDF** fused with Reciprocal Rank Fusion (RRF) and document SHA-256 versioning/duplicate detection. Opt-in Gemini semantic embeddings (`ENABLE_HYBRID_EMBEDDINGS=true`) and persistent Supabase Storage uploads (`SUPABASE_STORAGE_BUCKET`) are wired cleanly with lexical fallback.
- **Password reset email provider**: `/api/auth/forgot-password` generates hashed, single-use, expiring tokens without account enumeration or leaking tokens, and returns an honest `not_configured` status until `SMTP_HOST` or `RESEND_API_KEY` is supplied.
- **Rule-based intent detection**: Intent detection uses keyword rules (not a trained NLP classifier).
- **Complexity estimates**: AST-based complexity results are heuristic estimates with explicit confidence/assumptions, not formal proofs.
- **Fallback fixes**: When Gemini is unavailable or unconfigured, rule-based heuristic fixes are shown unverified with a diff preview and must be tested in the Playground.
- **Privacy & Terms**: The in-app information describes current behavior. The project owner must confirm policy details and any applicable legal requirements before public launch.

### Public legal information

Set these optional frontend build variables to publish owner-approved details. They are public and must not contain secrets.

| Variable | Content |
| --- | --- |
| `VITE_LEGAL_OPERATOR` | Name of the service operator |
| `VITE_LEGAL_CONTACT_EMAIL` | Contact address for privacy and service questions |
| `VITE_LEGAL_RETENTION` | Approved retention and backup deletion information |
| `VITE_LEGAL_GOVERNING_LAW` | Approved governing-law statement |
| `VITE_LEGAL_EFFECTIVE_DATE` | Policy effective date |

Rebuild the frontend after changing these values. Defaults identify CodeMentor AI by its service name, provide the public contact address, describe current account deletion behavior, and designate no exclusive jurisdiction. Backup and feedback deletion timelines remain unpublished. Have the operator review the full notice and terms for the jurisdictions served.
