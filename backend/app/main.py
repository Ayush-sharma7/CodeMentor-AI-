from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .ai_engine import AIMentorEngine
from .analyzer import analyze_code
from .config import (
    AI_PROVIDER,
    DB_PROVIDER,
    FRONTEND_ORIGIN_REGEX,
    FRONTEND_ORIGINS,
    KNOWLEDGE_BASE_DIR,
    SANDBOX_MODE,
    WRITABLE_KB_DIR,
)
from .db import LocalDatabase
from .dsa_data import DEMO_SNIPPETS, DSA_TOPICS, QUIZ_BANK
from .rag import LocalRAGEngine
from .recommender import ProblemRecommender
from .sandbox import execute_python, run_test_cases

app = FastAPI(
    title="CodeMentor AI API",
    description="AI Coding Tutor Backend — RAG, AST Code Analysis, Adaptive DSA Learning, and Sandboxed Execution",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_origin_regex=FRONTEND_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize core intelligent engines
db = LocalDatabase()
rag = LocalRAGEngine(KNOWLEDGE_BASE_DIR, writable_dir=WRITABLE_KB_DIR)
recommender = ProblemRecommender()
ai_engine = AIMentorEngine(rag)


# ── Request Models ──────────────────────────────────────────────────────────
class AssistantRequest(BaseModel):
    mode: str = Field(..., pattern="^(explain|debug|optimize|generate|testcases|mentor)$")
    code: str = ""
    prompt: str = ""
    language: str = "python"
    error_output: str = ""


class ExecuteRequest(BaseModel):
    code: str
    stdin: str = ""
    problem_id: Optional[str] = None
    language: str = "python"


class QuizSubmitRequest(BaseModel):
    topic: str = "Mixed"
    difficulty: str = "Beginner"
    answers: List[Dict[str, Any]]  # [{"id": "q-b1", "selected_index": 0}]


class KnowledgeUploadRequest(BaseModel):
    filename: str
    content: str


# ── Health & Meta ───────────────────────────────────────────────────────────
@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "CodeMentor AI",
        "ai_provider": AI_PROVIDER,
        "db_provider": DB_PROVIDER,
        "sandbox_mode": SANDBOX_MODE,
        "rag_documents": len(rag.list_documents()),
        "rag_chunks": len(rag.chunks),
    }


@app.get("/api/presets")
def get_presets() -> Dict[str, Any]:
    return {"presets": DEMO_SNIPPETS}


# ── Dashboard & Analytics ───────────────────────────────────────────────────
@app.get("/api/dashboard")
def get_dashboard() -> Dict[str, Any]:
    summary = db.get_dashboard_summary()
    rec = recommender.recommend_next(summary["progress"], summary["stats"]["coding_accuracy"])
    summary["recommendation"] = rec
    summary["ai_history"] = db.get_ai_history(limit=8)
    summary["rag_documents"] = rag.list_documents()
    return summary


# ── AI Coding Assistant (Explain / Debug / Optimize / Generate / TestCases) ─
@app.post("/api/assistant")
def run_assistant(req: AssistantRequest) -> Dict[str, Any]:
    result = ai_engine.run(
        mode=req.mode,
        code=req.code,
        prompt=req.prompt,
        language=req.language,
        error_output=req.error_output,
    )
    db.record_ai_history(
        mode=req.mode,
        prompt_or_code=req.prompt if req.mode == "generate" else req.code,
        language=req.language,
        response={
            "summary": result.get("summary", ""),
            "hints": result.get("hints", []),
        },
        rag_sources=[
            {"source": s["source"], "title": s["title"], "score": s["score"]}
            for s in result.get("rag_sources", [])
        ],
        provider=result.get("provider", "demo"),
    )
    return result


@app.post("/api/analyze")
def static_analyze(req: ExecuteRequest) -> Dict[str, Any]:
    return analyze_code(req.code, req.language)


# ── Knowledge Base (RAG) ────────────────────────────────────────────────────
@app.get("/api/knowledge")
def list_knowledge() -> Dict[str, Any]:
    return {"documents": rag.list_documents(), "total_chunks": len(rag.chunks)}


@app.post("/api/knowledge")
def add_knowledge(req: KnowledgeUploadRequest) -> Dict[str, Any]:
    if not req.content.strip():
        raise HTTPException(status_code=400, detail="Content cannot be empty.")
    info = rag.add_document(req.filename, req.content)
    return {"status": "indexed", **info, "documents": rag.list_documents()}


@app.get("/api/knowledge/search")
def search_knowledge(q: str = Query(..., min_length=1), top_k: int = 3) -> Dict[str, Any]:
    return {"query": q, "results": rag.retrieve(q, top_k=top_k)}


# ── DSA Learning + Semantic Search ──────────────────────────────────────────
@app.get("/api/dsa/topics")
def list_topics() -> Dict[str, Any]:
    progress = {p["topic"]: p for p in db.get_progress()}
    problems = db.list_problems()
    out = []
    for t in DSA_TOPICS:
        p = progress.get(t["name"], {})
        count = sum(1 for pr in problems if pr["topic"] == t["name"])
        out.append(
            {
                **t,
                "problem_count": count,
                "problems_solved": p.get("problems_solved", 0),
                "problems_attempted": p.get("problems_attempted", 0),
                "mastery_score": p.get("mastery_score", 0.0),
            }
        )
    return {"topics": out}


@app.get("/api/dsa/problems")
def list_problems(topic: Optional[str] = None, difficulty: Optional[str] = None) -> Dict[str, Any]:
    return {"problems": db.list_problems(topic=topic, difficulty=difficulty)}


@app.get("/api/dsa/problems/{problem_id}")
def get_problem(problem_id: str) -> Dict[str, Any]:
    prob = db.get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found.")
    similar = recommender.find_similar(
        f"{prob['title']} {prob['topic']} {prob['description']}", exclude_id=problem_id, top_k=3
    )
    rag_guides = rag.retrieve(f"{prob['topic']} {prob['title']} {' '.join(prob['tags'])}", top_k=2)
    return {"problem": prob, "similar_problems": similar, "rag_guides": rag_guides}


@app.get("/api/dsa/search")
def semantic_search(q: str = Query(..., min_length=1), top_k: int = 4) -> Dict[str, Any]:
    return {"query": q, "results": recommender.find_similar(q, top_k=top_k)}


# ── Code Playground (Isolated Sandbox Execution) ────────────────────────────
@app.post("/api/playground/run")
def run_playground(req: ExecuteRequest) -> Dict[str, Any]:
    if req.language.lower() != "python":
        return {
            "status": "Error",
            "stdout": "",
            "stderr": f"Live sandbox execution currently supports Python. Use the AI Assistant to analyze, debug, or optimize {req.language} code.",
            "runtime_ms": 0.0,
            "sandbox_mode": "unsupported-language",
        }

    if req.problem_id:
        prob = db.get_problem(req.problem_id)
        if not prob:
            raise HTTPException(status_code=404, detail="Problem not found.")
        res = run_test_cases(req.code, prob["test_cases"])
        db.record_submission(
            problem_id=prob["id"],
            problem_title=prob["title"],
            topic=prob["topic"],
            language=req.language,
            code=req.code,
            status=res["status"],
            passed_tests=res["passed"],
            total_tests=res["total"],
            runtime_ms=res["runtime_ms"],
            stdout=res["stdout"],
            stderr=res["stderr"],
        )
        return res

    res = execute_python(req.code, stdin_data=req.stdin)
    return res


# ── AI Quiz (Beginner / Intermediate / Advanced) ────────────────────────────
@app.get("/api/quiz")
def get_quiz(difficulty: str = Query("Beginner", pattern="^(Beginner|Intermediate|Advanced)$")) -> Dict[str, Any]:
    questions = QUIZ_BANK.get(difficulty, QUIZ_BANK["Beginner"])
    # Omit answer_index on GET so students can't peek
    safe_qs = [
        {"id": q["id"], "topic": q["topic"], "question": q["question"], "options": q["options"]}
        for q in questions
    ]
    return {"difficulty": difficulty, "questions": safe_qs}


@app.post("/api/quiz/submit")
def submit_quiz(req: QuizSubmitRequest) -> Dict[str, Any]:
    bank = QUIZ_BANK.get(req.difficulty, QUIZ_BANK["Beginner"])
    by_id = {q["id"]: q for q in bank}
    graded = []
    correct_count = 0
    topics_seen = set()

    for ans in req.answers:
        qid = ans.get("id")
        selected = ans.get("selected_index")
        q = by_id.get(qid)
        if not q:
            continue
        topics_seen.add(q["topic"])
        is_correct = selected == q["answer_index"]
        if is_correct:
            correct_count += 1
        graded.append(
            {
                "id": qid,
                "topic": q["topic"],
                "question": q["question"],
                "selected_index": selected,
                "correct_index": q["answer_index"],
                "is_correct": is_correct,
                "explanation": q["explanation"],
            }
        )

    saved = db.record_quiz_result(
        topic=req.topic if req.topic != "Mixed" else (next(iter(topics_seen)) if len(topics_seen) == 1 else "Mixed"),
        difficulty=req.difficulty,
        score=correct_count,
        total_questions=len(graded) or len(bank),
        answers=graded,
    )
    # Also update individual topic quiz accuracies for adaptive learning
    if len(topics_seen) > 1:
        topic_stats: Dict[str, List[int]] = {}
        for g in graded:
            topic_stats.setdefault(g["topic"], []).append(1 if g["is_correct"] else 0)
        for t_name, hits in topic_stats.items():
            t_acc = (sum(hits) / len(hits)) * 100.0
            db.update_topic_quiz_accuracy(t_name, t_acc)
    return {**saved, "difficulty": req.difficulty, "results": graded}
