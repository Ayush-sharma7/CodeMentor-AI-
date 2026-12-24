# CodeMentor AI

> **Learn to Code. Understand Logic. Master Problem Solving.**

An AI-powered coding tutor and DSA mentor built for hackathons with **real AIML capabilities**:
- **NLP Intent Classification**
- **AST Static Code Analysis** (bug detection, complexity estimation, line-by-line explanations)
- **Local RAG Engine** (`scikit-learn` TF-IDF + cosine similarity over `knowledge_base/`)
- **Semantic Search** (find similar DSA problems by meaning)
- **Recommendation System & Adaptive Learning** (prerequisite-weighted mastery gap scoring)
- **Isolated Execution Sandbox** (Docker `--network none` image + AST-guarded local fallback)

## Major Dashboard Sections
1. **Dashboard** — KPIs (Problems Solved, Coding Accuracy, Streak, AI Sessions), Recent Attempts, Adaptive Next Topic
2. **AI Coding Assistant** — Explain, Debug, Optimize, Generate Code, Generate Test Cases, Progressive Hint Ladder, Live RAG Upload, Agent Pipeline Trace
3. **DSA Learning** — 10 Core Topics (Arrays → Dynamic Programming), Semantic Search, Step-by-Step Hints, Optimal Solutions, Similar Problems
4. **Code Playground** — Monaco Editor, Live Python Execution, Automated Test-Case Grading
5. **AI Quiz** — Beginner / Intermediate / Advanced levels with adaptive recommendations and explanations
6. **Performance Analytics** — Recharts Bar, Radar & Area charts, Strengths/Weaknesses, Mastery Priorities

## Tech Stack
- **Frontend:** React 18, Vite, Tailwind CSS v4, Monaco Editor, Recharts, Lucide Icons
- **Backend:** Python 3.13, FastAPI, Scikit-learn, Pydantic, Google Gemini (`google-generativeai`)
- **Database:** Supabase PostgreSQL schema (`backend/supabase_schema.sql`) + automatic local SQLite fallback
- **Sandbox:** Docker (`docker/sandbox.Dockerfile`) + AST-guarded local subprocess runner

## Quick Start (Local)

### 1. Start the Backend (FastAPI)
```powershell
cd backend
# Optional: copy .env.example to .env and add GEMINI_API_KEY / SUPABASE_URL
python -m uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

### 2. Start the Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
App URL: http://localhost:5173

## Optional: Supabase & Isolated Docker Sandbox
- **Supabase:** Run `backend/supabase_schema.sql` in the Supabase SQL Editor to create all 6 tables (`users`, `problems`, `submissions`, `learning_progress`, `quiz_results`, `ai_history`) with RLS policies.
- **Docker Sandbox:** Run `docker compose -f docker/docker-compose.yml up --build` to execute student code inside a non-root, `--network none`, memory/CPU-capped container.

See [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for the 3-minute hackathon pitch walkthrough.
