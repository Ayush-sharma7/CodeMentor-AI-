from __future__ import annotations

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
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip()
GEMINI_LITE_MODEL = os.getenv("GEMINI_LITE_MODEL", "gemini-2.0-flash-lite").strip()

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
SUPABASE_CONFIGURED = bool(SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
REQUIRE_PERSISTENT_DB = os.getenv("REQUIRE_PERSISTENT_DB", "false").strip().lower() == "true"

AUTH_SECRET_CONFIGURED = bool(os.getenv("AUTH_SECRET", "").strip())

# Code Execution Sandbox: "local" (AST-guarded subprocess), "docker", or "remote"
SANDBOX_MODE = os.getenv("SANDBOX_MODE", "local").strip().lower()
SANDBOX_TIMEOUT_SECONDS = int(os.getenv("SANDBOX_TIMEOUT_SECONDS", "4"))
SANDBOX_DOCKER_IMAGE = os.getenv("SANDBOX_DOCKER_IMAGE", "codementor-sandbox:latest").strip()
SANDBOX_MAX_CONCURRENCY = int(os.getenv("SANDBOX_MAX_CONCURRENCY", "4"))
SANDBOX_QUEUE_TIMEOUT_SECONDS = float(os.getenv("SANDBOX_QUEUE_TIMEOUT_SECONDS", "2.0"))
REQUIRE_ISOLATED_SANDBOX = os.getenv("REQUIRE_ISOLATED_SANDBOX", "false").strip().lower() == "true"
REMOTE_SANDBOX_URL = os.getenv("REMOTE_SANDBOX_URL", "").strip()
REMOTE_SANDBOX_API_KEY = os.getenv("REMOTE_SANDBOX_API_KEY", "").strip()

# Quotas & Cost Controls
AI_DAILY_REQUEST_QUOTA = int(os.getenv("AI_DAILY_REQUEST_QUOTA", "100"))
AI_DAILY_TOKEN_QUOTA = int(os.getenv("AI_DAILY_TOKEN_QUOTA", "50000"))

MAX_CODE_CHARS = int(os.getenv("MAX_CODE_CHARS", "20000"))
MAX_PROMPT_CHARS = int(os.getenv("MAX_PROMPT_CHARS", "4000"))

_default_kb = (
    PROJECT_ROOT / "knowledge_base"
    if (PROJECT_ROOT / "knowledge_base").exists()
    else BACKEND_DIR / "knowledge_base"
)
KNOWLEDGE_BASE_DIR = Path(os.getenv("KNOWLEDGE_BASE_DIR", str(_default_kb)))
WRITABLE_KB_DIR = Path("/tmp/knowledge_base") if IS_VERCEL else KNOWLEDGE_BASE_DIR

_default_db = Path("/tmp/codementor.db") if IS_VERCEL else (BACKEND_DIR / "codementor.db")
SQLITE_DB_PATH = Path(os.getenv("SQLITE_DB_PATH", str(_default_db)))

FRONTEND_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    ).split(",")
    if origin.strip()
]

FRONTEND_ORIGIN_REGEX = os.getenv("FRONTEND_ORIGIN_REGEX", r"https://.*\.vercel\.app").strip() or None

AI_PROVIDER = "gemini" if GEMINI_API_KEY else "demo"
DB_PROVIDER = "supabase" if SUPABASE_CONFIGURED else "sqlite"
SUPPORTED_LANGUAGES = ["python"]
