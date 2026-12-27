from __future__ import annotations

import hmac
import json as _json
import logging as _logging
import re
import time as _time
from pathlib import Path
from typing import Any, Dict, List, Optional

# pyrefly: ignore[missing-import]
from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field

from .ai_engine import AIMentorEngine
from .interview_scoring_cache import interview_status, public_feedback, remember_evaluation, saved_evaluations
from .ai_guards import QuotaStoreError, user_quota
from .analyzer import analyze_code
from .auth import (
    RevocationStoreError,
    configure_revocation_store,
    consume_quiz_once,
    create_quiz_token,
    create_token,
    invalidate_user_sessions,
    release_quiz_consumption,
    revoke_token,
    validate_password_policy,
    verify_quiz_token,
    verify_token,
)
from .metrics import metrics
from .middleware import ProductionMiddleware, configure_rate_limit_store, resolve_client_ip
from .config import (
    ADMIN_API_KEY,
    ADMIN_EMAILS,
    AI_PROVIDER,
    ALLOW_DEMO_LOGIN,
    AUTH_SECRET_CONFIGURED,
    FRONTEND_ORIGIN_REGEX,
    FRONTEND_ORIGINS,
    KNOWLEDGE_BASE_DIR,
    MAX_CODE_CHARS,
    MAX_KNOWLEDGE_BYTES,
    MAX_PROMPT_CHARS,
    REQUIRE_ISOLATED_SANDBOX,
    REQUIRE_PERSISTENT_DB,
    SUPABASE_CONFIGURED,
    SUPPORTED_LANGUAGES,
    WRITABLE_KB_DIR,
    validate_production_config,
)
from .db import LocalDatabase
from .dsa_data import DEMO_SNIPPETS, DSA_TOPICS, QUIZ_BANK
from .languages import is_execution_enabled, list_languages
from .rag import LocalRAGEngine
from .recommender import ProblemRecommender
from .sandbox import execute_python, get_sandbox_info, run_test_cases
from .tracer import trace_python_code

app = FastAPI(
    title="CodeMentor AI API",
    description="AI Coding Tutor Backend — RAG, AST Code Analysis, Adaptive DSA Learning, and Sandboxed Execution",
    version="1.0.0",
)

app.add_middleware(ProductionMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_origin_regex=FRONTEND_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})

# Enforce mandatory production security settings before initializing DB/services
validate_production_config()

# Initialize database (never report Supabase active unless actually connected;
# never silently fall back to SQLite when REQUIRE_PERSISTENT_DB=true)
ACTIVE_DB_PROVIDER = "sqlite"
if SUPABASE_CONFIGURED:
    try:
        from .db_supabase import SupabaseDatabase

        db = SupabaseDatabase()
        ACTIVE_DB_PROVIDER = "supabase"
    except Exception as exc:
        if REQUIRE_PERSISTENT_DB:
            raise RuntimeError(
                f"REQUIRE_PERSISTENT_DB=true and Supabase connection failed: {exc}"
            ) from exc
        import logging as _logging

        _logging.getLogger("codementor.db").warning(
            "Supabase unavailable (%s); falling back to local SQLite because REQUIRE_PERSISTENT_DB=false.",
            exc,
        )
        db = LocalDatabase()
        ACTIVE_DB_PROVIDER = "sqlite"
elif REQUIRE_PERSISTENT_DB:
    raise RuntimeError(
        "REQUIRE_PERSISTENT_DB=true but SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured. "
        "Refusing to fall back to ephemeral SQLite."
    )
else:
    db = LocalDatabase()
    ACTIVE_DB_PROVIDER = "sqlite"

# Wire persistent shared session revocation, rate-limit, and AI quota stores across instances
configure_revocation_store(db)
configure_rate_limit_store(db)
user_quota.configure_store(db)

rag = LocalRAGEngine(KNOWLEDGE_BASE_DIR, writable_dir=WRITABLE_KB_DIR)
recommender = ProblemRecommender()
ai_engine = AIMentorEngine(rag)


# ── Request Models ──────────────────────────────────────────────────────────
class AssistantRequest(BaseModel):
    mode: str = Field(..., pattern="^(explain|debug|optimize|review|generate|testcases|mentor)$")
    code: str = Field("", max_length=MAX_CODE_CHARS)
    prompt: str = Field("", max_length=MAX_PROMPT_CHARS)
    language: str = Field("python", max_length=20)
    error_output: str = Field("", max_length=8000)
    level: str = Field("beginner", pattern="^(beginner|intermediate|advanced)$")


class ExecuteRequest(BaseModel):
    code: str = Field(..., max_length=MAX_CODE_CHARS)
    stdin: str = Field("", max_length=4000)
    problem_id: Optional[str] = Field(None, max_length=80)
    language: str = Field("python", max_length=20)


class QuizSubmitRequest(BaseModel):
    topic: str = Field("Mixed", max_length=60)
    difficulty: str = Field("Beginner", pattern="^(Beginner|Intermediate|Advanced)$")
    answers: List[Dict[str, Any]] = Field(..., max_length=20)  # [{"id": "q-b1", "selected_index": 0}]
    quiz_token: Optional[str] = Field(None, max_length=8000)


class QuizGenerateRequest(BaseModel):
    topic: str = Field("Mixed", max_length=60)
    difficulty: str = Field("Beginner", pattern="^(Beginner|Intermediate|Advanced)$")
    count: int = Field(5, ge=1, le=10)
    question_type: str = Field("mixed", pattern="^(mixed|mcq|predict_output|find_bug|complexity|conceptual)$")


class InterviewStartRequest(BaseModel):
    topic: str = Field("Arrays", max_length=60)
    difficulty: str = Field("Beginner", pattern="^(Beginner|Intermediate|Advanced)$")
    interview_mode: str = Field("technical", pattern="^(technical|hr|mixed)$")
    question_id: Optional[str] = Field(default=None, max_length=64)


class AIFeedbackRequest(BaseModel):
    helpful: bool
    mode: str = Field("explain", max_length=32)
    provider: str = Field("demo", max_length=32)
    history_id: str = Field("", max_length=80)
    comment: str = Field("", max_length=1000)


class RevisionReviewRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=80)
    quality: int = Field(4, ge=0, le=5)
    concept: str = Field("", max_length=120)


class TraceRequest(BaseModel):
    code: str = Field(..., max_length=10000)
    language: str = Field("python", max_length=20)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=200)
    new_password: str = Field(..., min_length=6, max_length=128)


class InterviewEvaluateRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=64)
    answer: str = Field("", max_length=4000)


class InterviewRetryRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=64)


class SnippetCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=100)
    code: str = Field(..., min_length=1, max_length=MAX_CODE_CHARS)
    topic: str = Field("General", max_length=40)
    notes: str = Field("", max_length=500)
    is_favorite: bool = False


class SnippetUpdateRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=100)
    code: Optional[str] = Field(None, min_length=1, max_length=MAX_CODE_CHARS)
    topic: Optional[str] = Field(None, max_length=40)
    notes: Optional[str] = Field(None, max_length=500)


class FeedbackRequest(BaseModel):
    category: str = Field("suggestion", pattern="^(suggestion|bug|praise)$")
    rating: int = Field(5, ge=1, le=5)
    message: str = Field(..., min_length=3, max_length=2000)


class KnowledgeUploadRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=120)
    content: str


class SignUpRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    skill_level: str = Field("Beginner", pattern="^(Beginner|Intermediate|Advanced)$")


class SignInRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=80)
    skill_level: Optional[str] = Field(None, pattern="^(Beginner|Intermediate|Advanced)$")
    goal: Optional[str] = Field(None, max_length=160)
    bio: Optional[str] = Field(None, max_length=500)
    learning_goals: Optional[List[str]] = Field(None, max_length=8)
    preferred_direction: Optional[str] = Field(None, max_length=80)
    onboarding_completed: Optional[bool] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=1000)
    code: str = Field("", max_length=MAX_CODE_CHARS)
    language: str = Field("python", max_length=20)
    history: List[Dict[str, str]] = Field(default_factory=list, max_length=30)


def _extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Malformed Authorization header. Expected 'Bearer <token>'.")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Empty authentication token.")
    return token


def _get_auth_user_id_or_none(authorization: Optional[str]) -> Optional[str]:
    """Return authenticated user_id, None if anonymous, 401 if bad token, 503 if store unavailable."""
    token = _extract_bearer_token(authorization)
    if token is None:
        return None
    try:
        payload = verify_token(token)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        _logging.getLogger("codementor.auth").error("Session store unavailable: %s", exc)
        raise HTTPException(status_code=503, detail="Session service temporarily unavailable.") from exc
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid or expired session. Please sign in again.")
    return str(payload["sub"])


def _require_user_id(authorization: Optional[str]) -> str:
    user_id = _get_auth_user_id_or_none(authorization)
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return user_id


def _require_admin(
    authorization: Optional[str] = None,
    x_admin_key: Optional[str] = None,
) -> str:
    """Require either a valid X-Admin-Key or an authenticated user listed in ADMIN_EMAILS."""
    if x_admin_key:
        if ADMIN_API_KEY and hmac.compare_digest(x_admin_key.strip(), ADMIN_API_KEY):
            return "admin-key"
        raise HTTPException(status_code=403, detail="Invalid administrator credentials.")

    if authorization:
        user_id = _require_user_id(authorization)
        user = db.get_user(user_id)
        email = str(user.get("email") or "").strip().lower()
        if ADMIN_EMAILS and email in ADMIN_EMAILS:
            return user_id
        raise HTTPException(status_code=403, detail="Administrator privileges required.")

    raise HTTPException(status_code=401, detail="Administrator authentication required.")


def _guest_progress() -> List[Dict[str, Any]]:
    return [
        {
            "topic": t["name"],
            "problems_attempted": 0,
            "problems_solved": 0,
            "quiz_accuracy": 0.0,
            "mastery_score": 0.0,
            "last_practiced_at": "",
        }
        for t in DSA_TOPICS
    ]


def _recommend_for_learner(progress: List[Dict[str, Any]], accuracy: float, user_id: str | None = None) -> Dict[str, Any]:
    return recommender.recommend_next(
        progress, accuracy,
        status_map=db.get_problem_status_map(user_id=user_id) if user_id else {},
        available_ids=db.list_problem_ids(),
    )


def _build_guest_dashboard() -> Dict[str, Any]:
    progress = _guest_progress()
    rec = _recommend_for_learner(progress, 0.0)
    return {
        "is_authenticated": False,
        "user": {
            "id": "guest",
            "email": "",
            "full_name": "Guest Learner",
            "skill_level": "Beginner",
            "goal": "Sign in to save your progress, snippets, and quiz history",
            "bio": "",
            "current_streak": 0,
            "best_streak": 0,
        },
        "stats": {
            "total_problems_solved": 0,
            "total_problems_attempted": 0,
            "coding_accuracy": 0.0,
            "quizzes_completed": 0,
            "quiz_accuracy": 0.0,
            "interviews_completed": 0,
            "snippets_count": 0,
            "overall_progress": 0.0,
            "current_streak": 0,
            "best_streak": 0,
            "ai_sessions": 0,
        },
        "progress": progress,
        "recently_studied_topics": [],
        "activity_chart": [],
        "recent_submissions": [],
        "quiz_results": [],
        "recommendation": rec,
        "ai_history": [],
        "rag_documents": rag.list_documents(),
    }


def _quota_subject(request: Request, user_id: Optional[str]) -> str:
    if user_id:
        return f"user:{user_id}"
    peer = request.client.host if request.client else "unknown"
    ip = resolve_client_ip(peer, dict(request.headers))
    return f"anon:{ip}"


# ── Authentication & Profile ────────────────────────────────────────────────
@app.post("/api/auth/signup")
def signup(req: SignUpRequest) -> Dict[str, Any]:
    if "@" not in req.email or "." not in req.email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    pwd_err = validate_password_policy(req.password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)
    try:
        user = db.create_user(
            email=req.email,
            full_name=req.full_name,
            password=req.password,
            skill_level=req.skill_level,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    token = create_token(user["id"], user["email"])
    metrics.record_audit("signup", user["email"], "ok")
    return {"token": token, "user": user}


@app.post("/api/auth/signin")
def signin(req: SignInRequest) -> Dict[str, Any]:
    norm_email = req.email.strip().lower()
    if norm_email == "student@codementor.ai" and not ALLOW_DEMO_LOGIN:
        metrics.record_audit("signin", req.email, "blocked", "demo login disabled")
        raise HTTPException(status_code=403, detail="Demo account login is disabled in this environment.")
    try:
        user = db.authenticate_user(req.email, req.password)
    except Exception as exc:
        metrics.record_db_error()
        _logging.getLogger("codementor.auth").error("Authentication backend error: %s", exc)
        raise HTTPException(status_code=503, detail="Authentication service temporarily unavailable.") from exc
    if not user:
        metrics.record_audit("signin", req.email, "failed", "invalid credentials")
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_token(user["id"], user["email"])
    metrics.record_audit("signin", user["email"], "ok")
    return {"token": token, "user": user}


@app.get("/api/auth/me")
def get_me(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    user = dict(db.get_user(user_id))
    email = str(user.get("email") or "").strip().lower()
    user["is_admin"] = bool(ADMIN_EMAILS and email in ADMIN_EMAILS)
    return {"user": user}


@app.patch("/api/auth/profile")
def update_profile(
    req: ProfileUpdateRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    if user_id == "demo-student" or user_id == "00000000-0000-0000-0000-000000000001":
        raise HTTPException(status_code=403, detail="The public demo account profile cannot be modified.")
    try:
        user = db.update_user_profile(
            user_id=user_id,
            full_name=req.full_name,
            skill_level=req.skill_level,
            goal=req.goal,
            bio=req.bio,
            learning_goals=req.learning_goals,
            preferred_direction=req.preferred_direction,
            onboarding_completed=req.onboarding_completed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"user": user}


@app.post("/api/auth/signout")
def signout(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        try:
            revoke_token(token)
        except RevocationStoreError as exc:
            metrics.record_db_error()
            raise HTTPException(status_code=503, detail="Session revocation store temporarily unavailable.") from exc
    return {"status": "signed_out"}


@app.post("/api/auth/signout-all")
def signout_all(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    if user_id == "demo-student" or user_id == "00000000-0000-0000-0000-000000000001":
        raise HTTPException(status_code=403, detail="The shared demo account cannot revoke all sessions.")
    try:
        invalidate_user_sessions(user_id)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="Session revocation store temporarily unavailable.") from exc
    metrics.record_audit("signout_all", user_id, "ok")
    return {"status": "all_sessions_revoked"}


@app.get("/api/auth/export")
def export_account_data(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    return db.export_user_data(user_id)


def _send_reset_email(recipient: str, raw_token: str) -> bool:
    """Send password reset link via configured Resend API or SMTP (never logs tokens)."""
    import os as _os
    import smtplib as _smtplib
    from email.message import EmailMessage as _EmailMessage

    import requests as _requests

    app_base = (_os.getenv("PUBLIC_APP_URL") or FRONTEND_ORIGINS[0] if FRONTEND_ORIGINS else "").rstrip("/")
    reset_url = f"{app_base}/reset-password?token={raw_token}" if app_base else raw_token
    from_addr = _os.getenv("EMAIL_FROM", "CodeMentor AI <no-reply@codementor.ai>").strip()
    resend_key = _os.getenv("RESEND_API_KEY", "").strip()
    if resend_key:
        resp = _requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
            json={
                "from": from_addr,
                "to": [recipient],
                "subject": "Reset your CodeMentor AI password",
                "text": f"Use this single-use link (expires in 1 hour) to reset your password:\n\n{reset_url}\n\nIf you did not request this, ignore this email.",
            },
            timeout=10,
        )
        return resp.status_code in (200, 201, 202)

    smtp_host = _os.getenv("SMTP_HOST", "").strip()
    if smtp_host:
        smtp_port = int(_os.getenv("SMTP_PORT", "587"))
        smtp_user = _os.getenv("SMTP_USER", "").strip()
        smtp_pass = _os.getenv("SMTP_PASSWORD", "").strip()
        msg = _EmailMessage()
        msg["Subject"] = "Reset your CodeMentor AI password"
        msg["From"] = from_addr
        msg["To"] = recipient
        msg.set_content(f"Use this single-use link (expires in 1 hour) to reset your password:\n\n{reset_url}\n\nIf you did not request this, ignore this email.")
        with _smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
            server.starttls()
            if smtp_user and smtp_pass:
                server.login(smtp_user, smtp_pass)
            server.send_message(msg)
        return True
    return False


@app.post("/api/auth/forgot-password")
def forgot_password(req: ForgotPasswordRequest) -> Dict[str, Any]:
    """Generate a hashed single-use reset token and dispatch email when configured.

    Never enumerates whether an account exists and never exposes reset tokens in API responses/logs.
    """
    import hashlib as _hashlib
    import os as _os
    import secrets as _secrets

    email_configured = bool(_os.getenv("SMTP_HOST", "").strip() or _os.getenv("RESEND_API_KEY", "").strip())
    if not email_configured:
        return {
            "status": "not_configured",
            "email_configured": False,
            "message": "Password reset emails are not configured on this server yet. Contact the administrator or change your password while signed in.",
        }
    raw_token = _secrets.token_urlsafe(32)
    token_hash = _hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = int(_time.time()) + 3600
    created = db.create_password_reset_token(req.email, token_hash, expires_at)
    if created:
        try:
            sent = _send_reset_email(req.email.strip().lower(), raw_token)
            if not sent:
                raise RuntimeError("Email provider rejected dispatch.")
        except Exception as exc:
            _logging.getLogger("codementor.auth").error("Password reset email dispatch failed: %s", type(exc).__name__)
            raise HTTPException(status_code=503, detail="Password reset email service is temporarily unavailable.") from exc
    return {
        "status": "requested",
        "email_configured": True,
        "message": "If an account exists for that email, a password reset link will be sent shortly.",
    }


@app.post("/api/auth/reset-password")
def reset_password(req: ResetPasswordRequest) -> Dict[str, Any]:
    import hashlib as _hashlib

    pwd_err = validate_password_policy(req.new_password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)
    token_hash = _hashlib.sha256(req.token.encode("utf-8")).hexdigest()
    uid = db.consume_password_reset_token(token_hash, req.new_password)
    if not uid:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token.")
    try:
        invalidate_user_sessions(uid)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="Password reset succeeded, but session invalidation store is temporarily unavailable.") from exc
    metrics.record_audit("reset_password", uid, "ok")
    return {"status": "password_reset"}


@app.post("/api/auth/change-password")
def change_password(
    req: ChangePasswordRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    if user_id == "demo-student" or user_id == "00000000-0000-0000-0000-000000000001":
        raise HTTPException(status_code=403, detail="The public demo account password cannot be changed.")
    pwd_err = validate_password_policy(req.new_password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)
    try:
        db.change_password(user_id, req.current_password, req.new_password)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        invalidate_user_sessions(user_id)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="Password changed, but session invalidation store is temporarily unavailable.") from exc
    metrics.record_audit("change_password", user_id, "ok")
    return {"status": "password_updated"}


@app.delete("/api/auth/account")
def delete_account(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    try:
        db.delete_user(user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        invalidate_user_sessions(user_id)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="Account deletion succeeded, but session invalidation store is temporarily unavailable.") from exc
    metrics.record_audit("delete_account", user_id, "ok")
    return {"status": "deleted"}


# ── Health & Meta (Separated Public Liveness & Readiness Probes) ────────────
@app.get("/api/health/live")
def health_live() -> Dict[str, str]:
    """Public liveness probe — minimal response, zero internal config leakage."""
    return {"status": "ok"}


@app.get("/api/health/ready")
def health_ready():
    """Readiness probe — verifies DB health, seed state, and required isolation."""
    sb = get_sandbox_info()
    db_healthy = True
    try:
        db.health_check()
    except Exception:
        db_healthy = False
        metrics.record_db_error()
    seed_ok = bool(getattr(db, "seed_status", {"ok": True}).get("ok", True))
    sandbox_ready = (not REQUIRE_ISOLATED_SANDBOX) or bool(sb["is_hard_isolated"])
    ready = db_healthy and seed_ok and sandbox_ready
    payload = {
        "status": "ready" if ready else "not_ready",
        "checks": {
            "database": "ok" if db_healthy else "error",
            "seed": "ok" if seed_ok else "error",
            "sandbox": "ok" if sandbox_ready else "not_isolated",
        },
    }
    return JSONResponse(status_code=200 if ready else 503, content=payload)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    """Minimal public health summary for the UI (no internal security/config flags)."""
    sb = get_sandbox_info()
    db_healthy = True
    try:
        db.health_check()
    except Exception:
        db_healthy = False
        metrics.record_db_error()
    return {
        "status": "ok" if db_healthy else "degraded",
        "service": "CodeMentor AI",
        "language_support": SUPPORTED_LANGUAGES,
        "ai_provider": AI_PROVIDER,
        "ai_configured": bool(ai_engine.use_gemini),
        "ai_status": "gemini" if ai_engine.use_gemini else "demo",
        "demo_login_enabled": bool(ALLOW_DEMO_LOGIN),
        "db_provider": ACTIVE_DB_PROVIDER,
        "sandbox_mode": sb["mode"],
        "sandbox_isolated": sb["is_hard_isolated"],
        "sandbox_note": sb["isolation_note"],
        "rag_documents": len(rag.list_documents()),
        "rag_chunks": len(rag.chunks),
    }


@app.get("/api/health/diagnostics")
def health_diagnostics(
    authorization: Optional[str] = Header(default=None),
    x_admin_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    """Admin-only internal diagnostics (never exposes secret values)."""
    _require_admin(authorization=authorization, x_admin_key=x_admin_key)
    sb = get_sandbox_info()
    db_healthy = True
    try:
        db.health_check(force=True)
    except Exception:
        db_healthy = False
        metrics.record_db_error()
    seed_status = getattr(db, "seed_status", {"ok": True})
    last_health = getattr(db, "last_health", {"missing_tables": []})
    return {
        "status": "ok" if db_healthy else "degraded",
        "db_provider": ACTIVE_DB_PROVIDER,
        "db_healthy": db_healthy,
        "db_seed_ok": bool(seed_status.get("ok", True)),
        "db_seed_error": seed_status.get("error"),
        "db_table_count": 17,
        "missing_tables": last_health.get("missing_tables", []),
        "missing_rpcs": last_health.get("missing_rpcs", []),
        "supabase_configured": SUPABASE_CONFIGURED,
        "auth_secret_configured": AUTH_SECRET_CONFIGURED,
        "admin_configured": bool(ADMIN_API_KEY or ADMIN_EMAILS),
        "require_isolated_sandbox": REQUIRE_ISOLATED_SANDBOX,
        "require_persistent_db": REQUIRE_PERSISTENT_DB,
        "sandbox_mode": sb["mode"],
        "sandbox_configured": sb.get("configured", False),
        "sandbox_reachable": sb.get("reachable", False),
        "sandbox_isolated": sb["is_hard_isolated"],
    }


@app.get("/api/metrics")
def get_metrics(
    authorization: Optional[str] = Header(default=None),
    x_admin_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    _require_admin(authorization=authorization, x_admin_key=x_admin_key)
    return metrics.snapshot()


@app.get("/api/presets")
def get_presets() -> Dict[str, Any]:
    return {"presets": DEMO_SNIPPETS}


# ── Dashboard & Analytics ───────────────────────────────────────────────────
@app.get("/api/dashboard")
def get_dashboard(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    if not user_id:
        return _build_guest_dashboard()
    summary = db.get_dashboard_summary(user_id=user_id)
    summary["is_authenticated"] = True
    rec = _recommend_for_learner(summary["progress"], summary["stats"]["coding_accuracy"], user_id)
    summary["recommendation"] = rec
    summary["ai_history"] = db.get_ai_history(limit=8, user_id=user_id)
    summary["rag_documents"] = rag.list_documents()
    summary["difficulty_stats"] = db.get_difficulty_stats(user_id=user_id)
    revisions = db.get_revision_schedules(user_id=user_id)
    summary["due_revisions"] = [r for r in revisions if r.get("is_due")][:6]
    summary["revision_count_due"] = sum(1 for r in revisions if r.get("is_due"))
    return summary


def _reserve_ai_quota_or_raise(request: Request, user_id: Optional[str]) -> str:
    """Atomically reserve 1 AI request slot BEFORE calling Gemini (503 if store fails, 429 if over limit)."""
    subject = _quota_subject(request, user_id)
    try:
        ok, quota_msg = user_quota.reserve(subject)
    except QuotaStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="AI quota store temporarily unavailable.") from exc
    if not ok:
        metrics.record_ai_quota_block()
        raise HTTPException(status_code=429, detail=quota_msg)
    return subject


def _add_ai_quota_tokens_safe(subject: str, tokens: int) -> None:
    """Add real token consumption after Gemini responds (never double-counts requests)."""
    if not tokens:
        return
    try:
        user_quota.add_tokens(subject, tokens)
    except QuotaStoreError as exc:
        metrics.record_db_error()
        _logging.getLogger("codementor.ai").warning("Failed to persist AI token usage: %s", exc)


# ── AI Coding Assistant (Explain / Debug / Optimize / Generate / TestCases) ─
@app.post("/api/assistant")
def run_assistant(
    req: AssistantRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    subject = _reserve_ai_quota_or_raise(request, user_id)
    _t0 = _time.perf_counter()
    result = ai_engine.run(
        mode=req.mode,
        code=req.code,
        prompt=req.prompt,
        language="python",
        error_output=req.error_output,
        level=req.level,
    )
    _ms = round((_time.perf_counter() - _t0) * 1000, 1)
    _tok = 0 if result.get("cache_hit") else result.get("usage", {}).get("total_tokens", 0)
    _add_ai_quota_tokens_safe(subject, _tok)
    metrics.record_ai(_ms, _tok, cache_hit=bool(result.get("cache_hit")))
    if user_id:
        try:
            db.record_ai_history(
                mode=req.mode,
                prompt_or_code=req.prompt if req.mode == "generate" else req.code,
                language="python",
                response={
                    "summary": result.get("summary", ""),
                    "hints": result.get("hints", []),
                },
                rag_sources=[
                    {"source": s["source"], "title": s["title"], "score": s["score"]}
                    for s in result.get("rag_sources", [])
                ],
                provider=result.get("provider", "demo"),
                user_id=user_id,
            )
            result["history_saved"] = True
        except Exception as exc:
            metrics.record_db_error()
            _logging.getLogger("codementor.db").warning("Failed to persist AI history: %s", exc)
            result["history_saved"] = False
            result["history_warning"] = "Response generated, but conversation history could not be saved."
    return result


@app.post("/api/assistant/stream")
def stream_assistant(
    req: AssistantRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    user_id = _get_auth_user_id_or_none(authorization)
    subject = _reserve_ai_quota_or_raise(request, user_id)

    async def event_gen():
        _t0 = _time.perf_counter()
        final_result = None
        usage_tracker: Dict[str, Any] = {"total_tokens": 0, "estimated": True, "cache_hit": False}
        stream_iter = ai_engine.stream_run(
            mode=req.mode,
            code=req.code,
            prompt=req.prompt,
            language="python",
            error_output=req.error_output,
            level=req.level,
            usage_tracker=usage_tracker,
        )
        try:
            for event in stream_iter:
                if await request.is_disconnected():
                    _logging.getLogger("codementor.ai").info("SSE client disconnected; cancelling stream.")
                    return
                if '"type": "done"' in event:
                    try:
                        final_result = _json.loads(event.removeprefix("data: ").strip()).get("result")
                    except Exception as exc:
                        _logging.getLogger("codementor.ai").debug("Could not parse SSE done event: %s", exc)
                    if final_result and user_id:
                        try:
                            db.record_ai_history(
                                mode=req.mode,
                                prompt_or_code=req.prompt if req.mode == "generate" else req.code,
                                language="python",
                                response={
                                    "summary": final_result.get("summary", ""),
                                    "hints": final_result.get("hints", []),
                                },
                                rag_sources=[
                                    {"source": s["source"], "title": s["title"], "score": s["score"]}
                                    for s in final_result.get("rag_sources", [])
                                ],
                                provider=final_result.get("provider", "demo"),
                                user_id=user_id,
                            )
                            final_result["history_saved"] = True
                        except Exception as exc:
                            metrics.record_db_error()
                            _logging.getLogger("codementor.db").warning("Failed to persist streamed AI history: %s", exc)
                            final_result["history_saved"] = False
                            final_result["history_warning"] = "Response generated, but conversation history could not be saved."
                        event = f"data: {_json.dumps({'type': 'done', 'result': final_result})}\n\n"
                yield event
        except Exception as exc:
            _logging.getLogger("codementor.ai").error("SSE stream error: %s", exc)
            yield f"data: {_json.dumps({'type': 'error', 'detail': 'AI stream interrupted. Please retry.'})}\n\n"
        finally:
            if hasattr(stream_iter, "close"):
                try:
                    stream_iter.close()
                except Exception as exc:
                    _logging.getLogger("codementor.ai").debug("SSE generator close failed: %s", exc)
            _ms = round((_time.perf_counter() - _t0) * 1000, 1)
            _cache_hit = bool(usage_tracker.get("cache_hit") or (final_result and final_result.get("cache_hit")))
            _tok = 0 if _cache_hit else int(usage_tracker.get("total_tokens", 0))
            _add_ai_quota_tokens_safe(subject, _tok)
            metrics.record_ai(_ms, _tok, cache_hit=_cache_hit)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@app.post("/api/analyze")
def static_analyze(req: ExecuteRequest) -> Dict[str, Any]:
    return analyze_code(req.code, req.language)


@app.post("/api/chat")
def follow_up_chat(
    req: ChatRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    subject = _reserve_ai_quota_or_raise(request, user_id)
    _t0 = _time.perf_counter()
    res = ai_engine.chat(
        question=req.question,
        code=req.code,
        language=req.language,
        history=req.history,
    )
    _tok = res.get("usage", {}).get("total_tokens", 0)
    _add_ai_quota_tokens_safe(subject, _tok)
    metrics.record_ai(round((_time.perf_counter() - _t0) * 1000, 1), _tok, cache_hit=False)
    return res


@app.get("/api/assistant/history")
def assistant_history(
    limit: int = Query(20, ge=1, le=50),
    q: str = Query("", max_length=200),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    return {"history": db.get_ai_history(limit=limit, user_id=user_id, query=q)}


# ── Saved Snippets ──────────────────────────────────────────────────────────
@app.get("/api/snippets")
def list_snippets(
    q: str = Query("", max_length=200),
    favorite: bool = Query(False),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    return {"snippets": db.list_snippets(user_id=user_id, query=q, favorites_only=favorite)}


@app.post("/api/snippets")
def create_snippet(
    req: SnippetCreateRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    snippet = db.create_snippet(
        user_id=user_id,
        title=req.title,
        code=req.code,
        topic=req.topic,
        notes=req.notes,
        is_favorite=req.is_favorite,
    )
    return {"snippet": snippet}


@app.patch("/api/snippets/{snippet_id}")
def update_snippet(
    snippet_id: str,
    req: SnippetUpdateRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    updated = db.update_snippet(
        user_id=user_id,
        snippet_id=snippet_id,
        title=req.title,
        code=req.code,
        topic=req.topic,
        notes=req.notes,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Snippet not found.")
    return {"snippet": updated}


@app.patch("/api/snippets/{snippet_id}/favorite")
def toggle_snippet_favorite(
    snippet_id: str,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    updated = db.toggle_snippet_favorite(user_id=user_id, snippet_id=snippet_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Snippet not found.")
    return {"snippet": updated}


@app.delete("/api/snippets/{snippet_id}")
def delete_snippet(
    snippet_id: str,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    ok = db.delete_snippet(user_id=user_id, snippet_id=snippet_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Snippet not found.")
    return {"status": "deleted"}


# ── Feedback & Progress Report Export ───────────────────────────────────────
@app.post("/api/feedback")
def submit_feedback(
    req: FeedbackRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    saved = db.record_feedback(
        user_id=user_id,
        category=req.category,
        rating=req.rating,
        message=req.message,
    )
    return {"status": "received", "feedback": saved}


@app.get("/api/reports/progress")
def export_progress_report(
    format: str = Query("markdown", pattern="^(markdown|json)$"),
    authorization: Optional[str] = Header(default=None),
):
    user_id = _require_user_id(authorization)
    summary = db.get_dashboard_summary(user_id=user_id)
    rec = _recommend_for_learner(summary["progress"], summary["stats"]["coding_accuracy"], user_id)
    if format == "json":
        return {"report": summary, "recommendation": rec}

    u = summary["user"]
    st = summary["stats"]
    lines = [
        "# CodeMentor AI — Learning Progress Report",
        f"**Learner:** {u.get('full_name')} ({u.get('skill_level')})",
        f"**Goal:** {u.get('goal') or 'Master Python & DSA'}",
        "",
        "## Summary Stats",
        f"- Problems Solved: {st['total_problems_solved']} / {st['total_problems_attempted']} attempts ({st['coding_accuracy']}% accuracy)",
        f"- Quizzes Completed: {st['quizzes_completed']} (avg {st['quiz_accuracy']}%)",
        f"- Mock Interviews Completed: {st['interviews_completed']}",
        f"- Saved Snippets: {st['snippets_count']}",
        f"- Current Streak: {st['current_streak']} days (Best: {st['best_streak']} days)",
        f"- Overall Mastery: {st['overall_progress']}%",
        "",
        "## Topic Mastery",
    ]
    for p in summary["progress"]:
        lines.append(f"- **{p['topic']}**: {round(p['mastery_score'])}% (Solved {p['problems_solved']}/{p['problems_attempted']}, Quiz {round(p['quiz_accuracy'])}%)")
    lines.extend([
        "",
        "## Recommended Next Step",
        f"- **Topic:** {rec['recommended_topic']}",
        f"- **Reason:** {rec['recommended_reason']}",
    ])
    return PlainTextResponse(
        content="\n".join(lines),
        media_type="text/markdown",
        headers={"Content-Disposition": 'attachment; filename="codementor_progress_report.md"'},
    )


# ── Knowledge Base (RAG) ────────────────────────────────────────────────────
@app.get("/api/knowledge")
def list_knowledge() -> Dict[str, Any]:
    return {"documents": rag.list_documents(), "total_chunks": len(rag.chunks)}


@app.post("/api/knowledge")
def add_knowledge(
    req: KnowledgeUploadRequest,
    authorization: Optional[str] = Header(default=None),
    x_admin_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    actor = _require_admin(authorization=authorization, x_admin_key=x_admin_key)
    raw_name = req.filename.strip()
    if not raw_name or ".." in raw_name or "/" in raw_name or "\\" in raw_name:
        raise HTTPException(status_code=400, detail="Invalid filename. Provide a simple .md or .txt filename.")
    suffix = Path(raw_name).suffix.lower()
    if suffix not in (".md", ".txt"):
        raise HTTPException(status_code=400, detail="Only .md and .txt knowledge documents are allowed.")
    content = req.content
    if not content.strip():
        raise HTTPException(status_code=400, detail="Content cannot be empty.")
    if "\x00" in content:
        raise HTTPException(status_code=400, detail="Binary content is not allowed.")
    byte_len = len(content.encode("utf-8"))
    if byte_len > MAX_KNOWLEDGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Document exceeds maximum size of {MAX_KNOWLEDGE_BYTES} bytes.",
        )
    if re.search(r"<\s*script\b", content, flags=re.IGNORECASE):
        raise HTTPException(status_code=400, detail="Script tags are not permitted in knowledge documents.")
    info = rag.add_document(raw_name, content)
    metrics.record_audit("knowledge_upload", actor, "ok", f"source={info['source']} bytes={byte_len}")
    return {"status": "indexed", **info, "documents": rag.list_documents()}


@app.get("/api/knowledge/search")
def search_knowledge(
    q: str = Query(..., min_length=1, max_length=500),
    top_k: int = Query(3, ge=1, le=20),
) -> Dict[str, Any]:
    return {"query": q, "results": rag.retrieve(q, top_k=top_k)}


# ── DSA Learning + Semantic Search ──────────────────────────────────────────
@app.get("/api/dsa/topics")
def list_topics(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    progress = {p["topic"]: p for p in (db.get_progress(user_id=user_id) if user_id else [])}
    counts = db.problem_topic_counts()
    out = []
    for t in DSA_TOPICS:
        p = progress.get(t["name"], {})
        count = counts.get(t["name"], 0)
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


@app.get("/api/languages")
def get_languages() -> Dict[str, Any]:
    return {"languages": list_languages()}


@app.post("/api/playground/trace")
def trace_code(req: TraceRequest) -> Dict[str, Any]:
    if req.language.lower() != "python":
        return {
            "status": "unsupported",
            "supported": False,
            "error": f"Step-by-step visual tracing currently supports Python only (requested: {req.language}).",
            "steps": [],
            "final_output": "",
            "truncated": False,
            "limitations": [],
        }
    return trace_python_code(req.code)


@app.post("/api/assistant/feedback")
def submit_ai_feedback(
    req: AIFeedbackRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    saved = db.record_ai_feedback(
        user_id=user_id,
        helpful=req.helpful,
        mode=req.mode,
        provider=req.provider,
        history_id=req.history_id,
        comment=req.comment,
    )
    return {"status": "recorded", "feedback": saved}


@app.get("/api/revision")
def list_revisions(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    items = db.get_revision_schedules(user_id=user_id)
    return {"revisions": items, "due_count": sum(1 for i in items if i.get("is_due"))}


@app.post("/api/revision/review")
def review_revision(
    req: RevisionReviewRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    updated = db.record_revision_outcome(
        user_id=user_id,
        topic=req.topic,
        quality=req.quality,
        concept=req.concept,
    )
    return {"status": "updated", "revision": updated}


@app.get("/api/dsa/bookmarks")
def list_bookmarks(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    return {"problem_ids": db.get_bookmarked_problem_ids(user_id=user_id)}


@app.post("/api/dsa/problems/{problem_id}/bookmark")
def toggle_bookmark(
    problem_id: str,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    if not db.get_problem(problem_id):
        raise HTTPException(status_code=404, detail="Problem not found.")
    bookmarked = db.toggle_problem_bookmark(user_id=user_id, problem_id=problem_id)
    return {"problem_id": problem_id, "bookmarked": bookmarked}


@app.get("/api/dsa/problems")
def list_problems(
    topic: Optional[str] = None,
    difficulty: Optional[str] = None,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    status_map = db.get_problem_status_map(user_id=user_id) if user_id else {}
    bookmarks = set(db.get_bookmarked_problem_ids(user_id=user_id)) if user_id else set()
    attempts_map = db.get_problem_attempts_map(user_id=user_id) if user_id else {}
    probs = db.list_problems(topic=topic, difficulty=difficulty)
    for p in probs:
        p["user_status"] = status_map.get(p["id"], "Todo")
        p["is_bookmarked"] = p["id"] in bookmarks
        p["attempts"] = attempts_map.get(p["id"], 0)
    return {"problems": probs}


@app.get("/api/dsa/problems/{problem_id}")
def get_problem(problem_id: str) -> Dict[str, Any]:
    prob = db.get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found.")
    similar = recommender.find_similar(
        f"{prob['title']} {prob['topic']} {prob['description']}",
        exclude_id=problem_id, top_k=3, available_ids=db.list_problem_ids(),
    )
    rag_guides = rag.retrieve(f"{prob['topic']} {prob['title']} {' '.join(prob['tags'])}", top_k=2)
    return {"problem": prob, "similar_problems": similar, "rag_guides": rag_guides}


@app.get("/api/dsa/search")
def semantic_search(
    q: str = Query(..., min_length=1, max_length=500),
    top_k: int = Query(4, ge=1, le=20),
) -> Dict[str, Any]:
    return {"query": q, "results": recommender.find_similar(q, top_k=top_k, available_ids=db.list_problem_ids())}


# ── Code Playground (Isolated Sandbox Execution) ────────────────────────────
@app.post("/api/playground/run")
def run_playground(
    req: ExecuteRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    if not is_execution_enabled(req.language):
        return {
            "status": "Error",
            "stdout": "",
            "stderr": f"Live sandbox execution currently supports Python. {req.language} is marked Coming Soon — no unsafe fallback is allowed.",
            "runtime_ms": 0.0,
            "sandbox_mode": "unsupported-language",
        }

    if req.problem_id:
        prob = db.get_problem(req.problem_id)
        if not prob:
            raise HTTPException(status_code=404, detail="Problem not found.")
        res = run_test_cases(req.code, prob["test_cases"])
        metrics.record_sandbox(failed=res["status"] in {"Error", "Timeout"})
        if res.get("http_status") in (429, 503):
            raise HTTPException(status_code=res["http_status"], detail=res["stderr"])
        # Only persist graded submissions for authenticated users (never mutate shared demo account)
        if user_id:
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
                user_id=user_id,
            )
            res["persisted"] = True
            try:
                db.record_revision_outcome(
                    user_id=user_id,
                    topic=prob["topic"],
                    quality=4 if res["status"] == "Passed" else 1,
                    concept=prob["title"],
                )
            except Exception as exc:
                _logging.getLogger("codementor.db").debug("Revision schedule update skipped: %s", exc)
        else:
            res["persisted"] = False
        return res

    res = execute_python(req.code, stdin_data=req.stdin)
    metrics.record_sandbox(failed=res["status"] in {"Error", "Timeout"})
    if res.get("http_status") in (429, 503):
        raise HTTPException(status_code=res["http_status"], detail=res["stderr"])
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


@app.post("/api/quiz/generate")
def generate_quiz(
    req: QuizGenerateRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    subject = _reserve_ai_quota_or_raise(request, user_id)
    _t0 = _time.perf_counter()
    gen = ai_engine.generate_quiz_with_meta(
        topic=req.topic,
        difficulty=req.difficulty,
        count=req.count,
        question_type=req.question_type,
    )
    raw_qs = gen["questions"]
    _tok = gen.get("usage", {}).get("total_tokens", 0)
    _add_ai_quota_tokens_safe(subject, _tok)
    metrics.record_ai(round((_time.perf_counter() - _t0) * 1000, 1), _tok, cache_hit=False)
    safe_qs = [
        {
            "id": str(q["id"]),
            "topic": q["topic"],
            "question_type": q.get("question_type", "mcq"),
            "question": q["question"],
            "options": q["options"],
        }
        for q in raw_qs
    ]
    quiz_token = create_quiz_token(raw_qs)
    return {
        "topic": req.topic,
        "difficulty": req.difficulty,
        "questions": safe_qs,
        "quiz_token": quiz_token,
        "provider": gen.get("provider", "demo"),
        "ai_unavailable": bool(gen.get("ai_unavailable", False)),
        "ai_error": gen.get("ai_error"),
        "usage": gen.get("usage"),
    }


@app.post("/api/quiz/submit")
def submit_quiz(
    req: QuizSubmitRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    if not req.quiz_token:
        raise HTTPException(status_code=400, detail="Missing quiz_token. Generate a fresh quiz before submitting.")
    sealed = verify_quiz_token(req.quiz_token)
    if not sealed:
        raise HTTPException(status_code=400, detail="Invalid or expired quiz session. Please generate a new quiz.")

    quiz_id = sealed["quiz_id"]
    quiz_exp = sealed["exp"]
    issued_map: Dict[str, Dict[str, Any]] = {str(q["id"]): q for q in sealed["questions"]}

    # Reject empty, duplicate, or out-of-quiz question IDs (prevents score spoofing)
    if not req.answers:
        raise HTTPException(status_code=400, detail="No answers submitted.")
    seen_ids: set[str] = set()
    graded = []
    correct_count = 0
    topics_seen = set()

    for ans in req.answers:
        qid = str(ans.get("id") or "")
        if not qid or qid in seen_ids:
            raise HTTPException(status_code=400, detail="Duplicate or missing question ID in submission.")
        if qid not in issued_map:
            raise HTTPException(status_code=400, detail="Submitted question does not belong to this quiz.")
        seen_ids.add(qid)
        selected = ans.get("selected_index")
        q = issued_map[qid]
        topics_seen.add(q["topic"])
        is_correct = isinstance(selected, int) and selected == q["answer_index"]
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

    # Atomically claim quiz_id via plain INSERT on unique key (409 on conflict)
    try:
        claimed = consume_quiz_once(quiz_id, user_id, quiz_exp)
    except RevocationStoreError as exc:
        metrics.record_db_error()
        raise HTTPException(status_code=503, detail="Could not record quiz submission lock.") from exc
    if not claimed:
        raise HTTPException(status_code=409, detail="This quiz has already been submitted.")

    # Release the claim if saving results fails so the user can retry cleanly
    try:
        saved = db.record_quiz_result(
            topic=req.topic if req.topic != "Mixed" else (next(iter(topics_seen)) if len(topics_seen) == 1 else "Mixed"),
            difficulty=req.difficulty,
            score=correct_count,
            total_questions=len(issued_map),
            answers=graded,
            user_id=user_id,
        )
        if len(topics_seen) > 1:
            topic_stats: Dict[str, List[int]] = {}
            for g in graded:
                topic_stats.setdefault(g["topic"], []).append(1 if g["is_correct"] else 0)
            for t_name, hits in topic_stats.items():
                t_acc = (sum(hits) / len(hits)) * 100.0
                db.update_topic_quiz_accuracy(t_name, t_acc, user_id=user_id)
                try:
                    db.record_revision_outcome(
                        user_id=user_id,
                        topic=t_name,
                        quality=5 if t_acc >= 90 else (4 if t_acc >= 70 else (2 if t_acc >= 40 else 1)),
                        concept=f"{t_name} Quiz",
                    )
                except Exception as exc:
                    _logging.getLogger("codementor.db").debug("Quiz revision update skipped: %s", exc)
        elif topics_seen:
            only_topic = next(iter(topics_seen))
            t_acc = (correct_count / max(1, len(issued_map))) * 100.0
            try:
                db.record_revision_outcome(
                    user_id=user_id,
                    topic=only_topic,
                    quality=5 if t_acc >= 90 else (4 if t_acc >= 70 else (2 if t_acc >= 40 else 1)),
                    concept=f"{only_topic} Quiz",
                )
            except Exception as exc:
                _logging.getLogger("codementor.db").debug("Quiz revision update skipped: %s", exc)
    except Exception:
        metrics.record_db_error()
        try:
            release_quiz_consumption(quiz_id)
        except Exception as rel_exc:
            _logging.getLogger("codementor.db").error("Failed to release quiz lock %s: %s", quiz_id, rel_exc)
        raise

    return {**saved, "difficulty": req.difficulty, "results": graded}


# ── AI Interview Preparation ────────────────────────────────────────────────
@app.post("/api/interview/start")
def start_interview(
    req: InterviewStartRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    subject = _reserve_ai_quota_or_raise(request, user_id)
    _t0 = _time.perf_counter()
    recent = db.get_interview_history(limit=12, user_id=user_id)
    if req.interview_mode == "hr":
        exclude = [h.get("question", "") for h in recent if h.get("topic") == "HR / Behavioral"]
    elif req.interview_mode == "mixed":
        exclude = [h.get("question", "") for h in recent if h.get("topic") in (req.topic, "HR / Behavioral")]
    else:
        exclude = [h.get("question", "") for h in recent if h.get("topic") == req.topic]
    try:
        picked = ai_engine.pick_interview_question(
            topic=req.topic,
            difficulty=req.difficulty,
            exclude_questions=exclude,
            interview_mode=req.interview_mode,
            question_id=req.question_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    _tok = picked.get("usage", {}).get("total_tokens", 0)
    _add_ai_quota_tokens_safe(subject, _tok)
    metrics.record_ai(round((_time.perf_counter() - _t0) * 1000, 1), _tok, cache_hit=False)
    session = db.create_interview_session(
        user_id=user_id,
        topic=picked["topic"],
        difficulty=picked["difficulty"],
        question=picked["question"],
        hint=picked.get("hint", ""),
        reference={
            "key_points": picked.get("key_points", []),
            "full_credit_anchors": picked.get("full_credit_anchors", []),
            "sample_solution": picked.get("sample_solution", ""),
        },
    )
    return {
        "session": {**session, "evaluation_status": "pending"},
        "provider": picked.get("provider", "demo"),
        "ai_unavailable": bool(picked.get("ai_unavailable", False)),
        "ai_error": picked.get("ai_error"),
        "usage": picked.get("usage"),
    }


@app.post("/api/interview/evaluate")
def evaluate_interview(
    req: InterviewEvaluateRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    target = db.get_interview_session(req.session_id, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    return _evaluate_interview_target(req, target, user_id, request)


def _evaluate_interview_target(
    req: InterviewEvaluateRequest, target: Dict[str, Any], user_id: str, request: Request,
    recover_missing_reference: bool = False,
) -> Dict[str, Any]:
    stored_feedback = target.get("feedback") or {}
    stored_feedback = stored_feedback if isinstance(stored_feedback, dict) else {}
    reference = stored_feedback.get("_reference")
    previous_answer = (target.get("user_answer") or "").strip()
    entries = saved_evaluations(stored_feedback, previous_answer)
    answer = req.answer.strip()
    cached = next((e["feedback"] for e in entries if e["answer"] == answer), None)
    if cached:
        ev = {**cached, "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "estimated": False}}
        if previous_answer == answer and stored_feedback.get("scoring_method") == "ai_criteria":
            return {
                **{k: target[k] for k in ("id", "topic", "difficulty", "question", "score", "verdict", "evaluated_at")},
                "evaluation_status": interview_status(target),
                "feedback": ev, "provider": "gemini", "ai_unavailable": False, "ai_error": None,
                "usage": ev["usage"],
            }
    else:
        subject = _reserve_ai_quota_or_raise(request, user_id)
        _t0 = _time.perf_counter()
        reference_usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "estimated": False}
        if recover_missing_reference and (
            not isinstance(reference, dict) or len(reference.get("key_points") or []) < 2
        ):
            reference, reference_usage = ai_engine.recover_interview_reference(
                target["topic"], target["difficulty"], target["question"],
            )
            if not reference:
                _add_ai_quota_tokens_safe(subject, reference_usage.get("total_tokens", 0))
                raise HTTPException(status_code=503, detail="Grading criteria are temporarily unavailable. Please retry later.")
        ev = ai_engine.evaluate_interview_answer(
            topic=target["topic"], difficulty=target["difficulty"], question=target["question"],
            user_answer=req.answer, reference=reference,
        )
        usage = ev.get("usage") or {}
        ev["usage"] = {
            **{key: int(usage.get(key) or 0) + int(reference_usage.get(key) or 0)
               for key in ("prompt_tokens", "completion_tokens", "total_tokens")},
            "estimated": bool(usage.get("estimated") or reference_usage.get("estimated")),
        }
        _tok = ev.get("usage", {}).get("total_tokens", 0)
        _add_ai_quota_tokens_safe(subject, _tok)
        metrics.record_ai(round((_time.perf_counter() - _t0) * 1000, 1), _tok, cache_hit=False)
    entries = remember_evaluation(entries, answer, ev)
    saved = db.save_interview_evaluation(
        session_id=req.session_id,
        user_id=user_id,
        user_answer=req.answer,
        score=ev["score"],
        verdict=ev["verdict"],
        feedback={**ev, "_evaluations": entries[-6:], **({"_reference": reference} if reference else {})},
    )
    if isinstance(saved.get("feedback"), dict):
        saved["feedback"] = public_feedback(saved["feedback"])
    saved.pop("user_answer", None)
    saved.pop("user_id", None)
    return {
        **saved,
        "score": ev["score"],
        "verdict": ev["verdict"],
        "evaluation_status": interview_status({**saved, "score": ev["score"], "verdict": ev["verdict"]}),
        "provider": ev.get("provider", "demo"),
        "ai_unavailable": bool(ev.get("ai_unavailable", False)),
        "ai_error": ev.get("ai_error"),
        "usage": ev.get("usage"),
    }


@app.post("/api/interview/retry")
def retry_interview(
    req: InterviewRetryRequest, request: Request, authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _require_user_id(authorization)
    target = db.get_interview_session(req.session_id, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    if not target.get("evaluated_at") or target.get("score") is not None or not (target.get("user_answer") or "").strip():
        raise HTTPException(status_code=409, detail="This interview has no unscored answer to retry.")
    answer = InterviewEvaluateRequest(session_id=req.session_id, answer=target["user_answer"])
    return _evaluate_interview_target(answer, target, user_id, request, recover_missing_reference=True)


@app.get("/api/interview/history")
def interview_history(
    response: Response,
    limit: int = Query(12, ge=1, le=50),
    offset: int = Query(0, ge=0),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    user_id = _require_user_id(authorization)
    history = db.get_interview_history(limit=limit, user_id=user_id, offset=offset)
    for item in history:
        item["evaluation_status"] = interview_status(item)
        item.pop("user_answer", None)
        if isinstance(item.get("feedback"), dict):
            item["feedback"] = public_feedback(item["feedback"])
    return {"history": history}


# ── Personalized Learning Roadmap ───────────────────────────────────────────
@app.get("/api/roadmap")
def get_roadmap(
    level: str = Query("Beginner", pattern="^(Beginner|Intermediate|Advanced)$"),
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user_id = _get_auth_user_id_or_none(authorization)
    progress = db.get_progress(user_id=user_id) if user_id else _guest_progress()
    return recommender.build_roadmap(progress, target_level=level)
