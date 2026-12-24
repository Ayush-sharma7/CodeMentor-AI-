# CodeMentor AI — 3-Minute Hackathon Demo Script

> **Tagline:** *Learn to Code. Understand Logic. Master Problem Solving.*

---

## 0:00 – 0:30 | Hook & Problem
- Open the **Dashboard**.
- Pitch: "Beginners don't just struggle to get code working — they struggle to *understand why it broke* and *what to practice next*. Chatbots dump answers and kill learning. **CodeMentor AI** is a personal AI coding tutor built with real AIML: **NLP, AST Static Code Analysis, TF-IDF Semantic Search, RAG, and Adaptive Recommendations.**"

## 0:30 – 1:15 | AI Coding Assistant (Debug + RAG + Agent Trace)
- Switch to **AI Assistant** and click the **Buggy Binary Search** preset.
- Click **Debug Code** → show judges the live **4-step Agent Trace**:
  1. NLP Intent Classifier
  2. AST Static Code Analyzer (`Binary Search Infinite Loop` caught!)
  3. Knowledge Base RAG Retrieval (with similarity scores!)
  4. Socratic Mentor Synthesis
- Walk through the **Progressive Hint Ladder** (`Hint 1` → `Hint 2` → `Hint 3`) instead of spoiling the answer immediately.
- Click **Apply to Editor** → **Run in Playground** → show clean execution!
- Bonus wow moment: Click **RAG Docs** → paste a short note → **Index into RAG** to prove live retrieval updating on the spot.

## 1:15 – 1:55 | DSA Learning + Semantic Search + Sandbox Execution
- Switch to **DSA Learning**.
- Show all **10 core DSA topics** with live mastery badges.
- Type `"shortest path"` or `"pair sum"` in **Semantic Search** → show TF-IDF cosine similarity matches!
- Open **Two Sum** → click **Solve in Playground** → hit **Run & Submit Tests** → watch all test cases pass inside the isolated AST-guarded sandbox and update Dashboard mastery live!

## 1:55 – 2:30 | AI Quiz & Adaptive Analytics
- Switch to **AI Quiz** → point out the **Adaptive** difficulty badge selected automatically by our ML recommendation engine.
- Answer a couple of questions or switch to **Analytics**.
- Show **Topic Mastery Bar Chart**, **Skill Balance Radar**, **Quiz Accuracy Trend**, **Strengths & Weaknesses**, and the **ML Recommendation Engine** card!

## 2:30 – 3:00 | Architecture & Closing
- Highlight production readiness:
  - `backend/supabase_schema.sql` — 6 normalized PostgreSQL tables + Row Level Security.
  - `docker/sandbox.Dockerfile` — isolated `--network none` non-root container for untrusted student code.
  - Graceful dual-mode resilience: runs live with `GEMINI_API_KEY` + Supabase, or seamlessly falls back offline for reliable demos.
