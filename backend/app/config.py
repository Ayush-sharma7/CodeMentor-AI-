from __future__ import annotations

import hashlib
import hmac
import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")

ENV = os.getenv("ENV", "development").strip().lower()
IS_VERCEL = bool(os.getenv("VERCEL", "").strip())
IS_PRODUCTION = IS_VERCEL or ENV == "production"

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()
GEMINI_LITE_MODEL = os.getenv("GEMINI_LITE_MODEL", "gemini-3.5-flash-lite").strip()

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
SUPABASE_CONFIGURED = bool(SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
REQUIRE_PERSISTENT_DB = os.getenv("REQUIRE_PERSISTENT_DB", "false").strip().lower() == "true"
SEED_PROBLEMS_ON_STARTUP = (
    os.getenv("SEED_PROBLEMS_ON_STARTUP", "false" if IS_PRODUCTION else "true").strip().lower() == "true"
)

AUTH_SECRET = os.getenv("AUTH_SECRET", "").strip()
AUTH_SECRET_CONFIGURED = bool(AUTH_SECRET)
MIN_AUTH_SECRET_LENGTH = 32

ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "").strip()
ADMIN_EMAILS = {
    email.strip().lower()
    for email in os.getenv("ADMIN_EMAILS", "").split(",")
    if email.strip()
}

# Code Execution Sandbox: "local" (AST-guarded subprocess), "docker", "remote", or "disabled" (fail-closed HTTP 503)
SANDBOX_MODE = os.getenv("SANDBOX_MODE", "local").strip().lower()
SANDBOX_TIMEOUT_SECONDS = int(os.getenv("SANDBOX_TIMEOUT_SECONDS", "4"))
SANDBOX_DOCKER_IMAGE = os.getenv("SANDBOX_DOCKER_IMAGE", "codementor-sandbox:latest").strip()
SANDBOX_MAX_CONCURRENCY = int(os.getenv("SANDBOX_MAX_CONCURRENCY", "4"))
SANDBOX_QUEUE_TIMEOUT_SECONDS = float(os.getenv("SANDBOX_QUEUE_TIMEOUT_SECONDS", "2.0"))
REQUIRE_ISOLATED_SANDBOX = os.getenv("REQUIRE_ISOLATED_SANDBOX", "false").strip().lower() == "true"
SANDBOX_INTERNAL_URL = os.getenv("SANDBOX_INTERNAL_URL", "").strip().rstrip("/")
REMOTE_SANDBOX_URL = (
    os.getenv("REMOTE_SANDBOX_URL", "").strip()
    or (f"{SANDBOX_INTERNAL_URL}/run" if SANDBOX_INTERNAL_URL else "")
)
REMOTE_SANDBOX_HEALTH_URL = (
    os.getenv("REMOTE_SANDBOX_HEALTH_URL", "").strip()
    or (f"{SANDBOX_INTERNAL_URL}/health" if SANDBOX_INTERNAL_URL else "")
)
_RAW_REMOTE_SANDBOX_API_KEY = os.getenv("REMOTE_SANDBOX_API_KEY", "").strip()
REMOTE_SANDBOX_API_KEY = _RAW_REMOTE_SANDBOX_API_KEY or (
    hmac.new(AUTH_SECRET.encode("utf-8"), b"cm-sandbox-binding-v1", hashlib.sha256).hexdigest()
    if (SANDBOX_INTERNAL_URL and len(AUTH_SECRET) >= MIN_AUTH_SECRET_LENGTH)
    else ""
)

# Quotas & Cost Controls
AI_DAILY_REQUEST_QUOTA = int(os.getenv("AI_DAILY_REQUEST_QUOTA", "100"))
AI_DAILY_TOKEN_QUOTA = int(os.getenv("AI_DAILY_TOKEN_QUOTA", "50000"))

MAX_CODE_CHARS = int(os.getenv("MAX_CODE_CHARS", "20000"))
MAX_PROMPT_CHARS = int(os.getenv("MAX_PROMPT_CHARS", "4000"))
MAX_REQUEST_BYTES = int(os.getenv("MAX_REQUEST_BYTES", "1048576"))
MAX_KNOWLEDGE_BYTES = int(os.getenv("MAX_KNOWLEDGE_BYTES", "100000"))

# Trusted reverse-proxy handling for client IP extraction (never trust arbitrary X-Forwarded-For)
TRUSTED_PROXY_IPS = [
    item.strip()
    for item in os.getenv("TRUSTED_PROXY_IPS", "").split(",")
    if item.strip()
]
TRUST_PROXY_HEADERS = (
    os.getenv("TRUST_PROXY_HEADERS", "true" if IS_VERCEL else "false").strip().lower() == "true"
)
ALLOW_INSECURE_REMOTE_SANDBOX_HTTP = (
    os.getenv("ALLOW_INSECURE_REMOTE_SANDBOX_HTTP", "false").strip().lower() == "true"
)
ALLOW_DEMO_LOGIN = (
    os.getenv("ALLOW_DEMO_LOGIN", "false" if IS_PRODUCTION else "true").strip().lower() == "true"
)

_default_kb = (
    PROJECT_ROOT / "knowledge_base"
    if (PROJECT_ROOT / "knowledge_base").exists()
    else BACKEND_DIR / "knowledge_base"
)
KNOWLEDGE_BASE_DIR = Path(os.getenv("KNOWLEDGE_BASE_DIR", str(_default_kb)))
WRITABLE_KB_DIR = Path("/tmp/knowledge_base") if IS_VERCEL else KNOWLEDGE_BASE_DIR  # noqa: S108 - Vercel only allows writes under /tmp

_default_db = Path("/tmp/codementor.db") if IS_VERCEL else (BACKEND_DIR / "codementor.db")  # noqa: S108 - Vercel only allows writes under /tmp
SQLITE_DB_PATH = Path(os.getenv("SQLITE_DB_PATH", str(_default_db)))

FRONTEND_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,"
        "https://codementor-ai-three-ashen.vercel.app,https://codementor-ai-ayush-sharma3.vercel.app",
    ).split(",")
    if origin.strip()
]

# Explicit approved preview origins only (no broad *.vercel.app wildcard regex)
APPROVED_PREVIEW_ORIGINS = [
    origin.strip()
    for origin in os.getenv("APPROVED_PREVIEW_ORIGINS", "").split(",")
    if origin.strip()
]
FRONTEND_ORIGINS.extend(o for o in APPROVED_PREVIEW_ORIGINS if o not in FRONTEND_ORIGINS)
FRONTEND_ORIGIN_REGEX = os.getenv("FRONTEND_ORIGIN_REGEX", "").strip() or None

AI_PROVIDER = "gemini" if GEMINI_API_KEY else "demo"
DB_PROVIDER = "supabase" if SUPABASE_CONFIGURED else "sqlite"
SUPPORTED_LANGUAGES = ["python"]


def validate_production_config() -> None:
    """Fail closed at startup when critical production settings are missing or insecure."""
    if not IS_PRODUCTION:
        return

    errors = []
    if not REQUIRE_PERSISTENT_DB:
        errors.append("REQUIRE_PERSISTENT_DB must be 'true' in production.")
    if not SUPABASE_CONFIGURED:
        errors.append("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in production.")
    if not REQUIRE_ISOLATED_SANDBOX:
        errors.append("REQUIRE_ISOLATED_SANDBOX must be 'true' in production.")
    if SANDBOX_MODE not in ("docker", "remote", "disabled"):
        errors.append("SANDBOX_MODE must be 'docker', 'remote', or 'disabled' in production.")
    if SANDBOX_MODE == "remote":
        if not REMOTE_SANDBOX_URL:
            errors.append("REMOTE_SANDBOX_URL must be set when SANDBOX_MODE='remote'.")
        if not REMOTE_SANDBOX_API_KEY or len(REMOTE_SANDBOX_API_KEY) < 16:
            errors.append("REMOTE_SANDBOX_API_KEY (min 16 chars) must be set when SANDBOX_MODE='remote' in production.")
    if FRONTEND_ORIGIN_REGEX and (".*\\.vercel\\.app" in FRONTEND_ORIGIN_REGEX or FRONTEND_ORIGIN_REGEX.strip() == ".*"):
        errors.append("FRONTEND_ORIGIN_REGEX must not allow broad wildcard origins in production; use FRONTEND_ORIGINS.")
    if not AUTH_SECRET:
        errors.append("AUTH_SECRET must be set in production.")
    elif len(AUTH_SECRET) < MIN_AUTH_SECRET_LENGTH or AUTH_SECRET.startswith("replace-with-"):
        errors.append(
            f"AUTH_SECRET must be a stable random secret of at least {MIN_AUTH_SECRET_LENGTH} characters."
        )

    if errors:
        raise RuntimeError(
            "Invalid production configuration — refusing to start with insecure defaults:\n- "
            + "\n- ".join(errors)
        )
