from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
from typing import Any, Dict, Optional

logger = logging.getLogger("codementor.auth")

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
_raw_secret = os.getenv("AUTH_SECRET", "").strip()
if not _raw_secret:
    if os.getenv("VERCEL") or os.getenv("ENV", "").lower() == "production":
        logger.warning(
            "AUTH_SECRET is not set in production; using ephemeral process secret. "
            "Set AUTH_SECRET in environment variables for stable sessions."
        )
        _raw_secret = secrets.token_hex(32)
    else:
        _raw_secret = "codementor-ai-local-dev-only-secret"
_AUTH_SECRET = _raw_secret.encode("utf-8")


def hash_password(password: str, salt: str | None = None) -> str:
    """Hash a password with stdlib scrypt + per-user random salt."""
    salt_hex = salt or secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=bytes.fromhex(salt_hex),
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${salt_hex}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification against a stored scrypt hash."""
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3:
        return False
    _, salt_hex, expected_hex = parts
    candidate = hash_password(password, salt=salt_hex).split("$")[2]
    return hmac.compare_digest(candidate, expected_hex)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def create_token(user_id: str, email: str) -> str:
    """Create a stateless HMAC-SHA256 signed session token (serverless-safe)."""
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "CMT"}).encode("utf-8"))
    payload = _b64url_encode(
        json.dumps(
            {
                "sub": user_id,
                "email": email,
                "iat": int(time.time()),
                "exp": int(time.time()) + TOKEN_TTL_SECONDS,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url_encode(hmac.new(_AUTH_SECRET, signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def verify_token(token: str) -> Optional[Dict[str, Any]]:
    """Verify HMAC signature and expiry. Returns payload dict or None."""
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            return None
        header, payload, sig = parts
        signing_input = f"{header}.{payload}".encode("ascii")
        expected_sig = _b64url_encode(hmac.new(_AUTH_SECRET, signing_input, hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected_sig):
            return None
        data = json.loads(_b64url_decode(payload).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return data
    except Exception:
        return None
