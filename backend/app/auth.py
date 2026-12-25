from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from typing import Any, Dict, Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
_MIN_PROD_SECRET_LEN = 32
_MAX_REVOCATION_ENTRIES = 10000


class RevocationStoreError(RuntimeError):
    """Raised when the persistent session revocation store is unavailable."""

_COMMON_WEAK_PASSWORDS = {
    "password",
    "password1",
    "password123",
    "12345678",
    "123456789",
    "1234567890",
    "qwerty123",
    "letmein1",
    "welcome1",
    "admin123",
    "codementor",
    "codementor1",
}


def validate_password_policy(password: str) -> Optional[str]:
    """Return an error string if password fails policy, or None when acceptable."""
    pwd = password or ""
    if len(pwd) < 8:
        return "Password must be at least 8 characters long."
    if len(pwd) > 128:
        return "Password must be at most 128 characters long."
    if pwd.strip().lower() in _COMMON_WEAK_PASSWORDS:
        return "Password is too common. Please choose a stronger password."
    has_upper = bool(re.search(r"[A-Z]", pwd))
    has_lower = bool(re.search(r"[a-z]", pwd))
    has_digit_or_sym = bool(re.search(r"[\d\W_]", pwd))
    if not (has_upper and has_lower and has_digit_or_sym):
        return "Password must include at least one uppercase letter, one lowercase letter, and one number or symbol."
    return None


def _load_auth_secret() -> bytes:
    raw_secret = os.getenv("AUTH_SECRET", "").strip()
    is_prod = bool(os.getenv("VERCEL", "").strip()) or os.getenv("ENV", "").strip().lower() == "production"
    if not raw_secret:
        if is_prod:
            raise RuntimeError(
                "AUTH_SECRET must be set in production. Refusing to generate an ephemeral process secret."
            )
        raw_secret = "codementor-ai-local-dev-only-secret"
    elif is_prod and (len(raw_secret) < _MIN_PROD_SECRET_LEN or raw_secret.startswith("replace-with-")):
        raise RuntimeError(
            f"AUTH_SECRET must be at least {_MIN_PROD_SECRET_LEN} characters and not a placeholder in production."
        )
    return raw_secret.encode("utf-8")


_AUTH_SECRET = _load_auth_secret()

# Optional shared persistent revocation store (SQLite / Supabase repository)
_REVOCATION_STORE = None

# Bounded in-memory fallback (used only when no persistent store is configured)
_REVOKED_LOCK = threading.Lock()
_REVOKED_JTIS: Dict[str, int] = {}
_USER_INVALID_BEFORE: Dict[str, int] = {}


def configure_revocation_store(store: Any) -> None:
    """Attach a persistent DB store implementing revocation methods for cross-instance invalidation."""
    global _REVOCATION_STORE
    _REVOCATION_STORE = store


def reset_revocations(clear_store: bool = False) -> None:
    """Clear in-memory revocation caches (and optionally attached store in tests)."""
    with _REVOKED_LOCK:
        _REVOKED_JTIS.clear()
        _USER_INVALID_BEFORE.clear()
    if clear_store and _REVOCATION_STORE is not None:
        if hasattr(_REVOCATION_STORE, "clear_revocations"):
            _REVOCATION_STORE.clear_revocations()


def _prune_revocations(now: int) -> None:
    expired = [jti for jti, exp in _REVOKED_JTIS.items() if exp < now]
    for jti in expired:
        del _REVOKED_JTIS[jti]
    if len(_REVOKED_JTIS) > _MAX_REVOCATION_ENTRIES:
        for jti in list(_REVOKED_JTIS.keys())[:2000]:
            del _REVOKED_JTIS[jti]
    if len(_USER_INVALID_BEFORE) > _MAX_REVOCATION_ENTRIES:
        for uid in list(_USER_INVALID_BEFORE.keys())[:2000]:
            del _USER_INVALID_BEFORE[uid]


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


def create_token(user_id: str, email: str, ttl_seconds: int = TOKEN_TTL_SECONDS) -> str:
    """Create a stateless HMAC-SHA256 signed session token with unique jti."""
    now = int(time.time())
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "CMT"}).encode("utf-8"))
    payload = _b64url_encode(
        json.dumps(
            {
                "sub": user_id,
                "email": email,
                "jti": secrets.token_hex(12),
                "iat": now,
                "exp": now + ttl_seconds,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url_encode(hmac.new(_AUTH_SECRET, signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def verify_token(token: str) -> Optional[Dict[str, Any]]:
    """Verify HMAC signature, header, expiry, and shared/local revocation status."""
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = _b64url_encode(hmac.new(_AUTH_SECRET, signing_input, hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected_sig):
            return None

        hdr = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        if hdr.get("alg") != "HS256" or hdr.get("typ") != "CMT":
            return None

        data = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        now = int(time.time())
        sub = str(data.get("sub") or "")
        if not sub:
            return None
        exp = int(data.get("exp", 0))
        iat = int(data.get("iat", 0))
        if exp <= now:
            return None
        jti = str(data.get("jti") or "")

        # Check persistent shared revocation store (never silently fall back in production)
        is_prod = bool(os.getenv("VERCEL", "").strip()) or os.getenv("ENV", "").strip().lower() == "production"
        if _REVOCATION_STORE is None:
            if is_prod:
                raise RevocationStoreError("Persistent session revocation store is not configured in production.")
        else:
            try:
                if jti and _REVOCATION_STORE.is_jti_revoked(jti):
                    return None
                invalid_before = _REVOCATION_STORE.get_user_invalid_before(sub)
                if invalid_before is not None and iat <= invalid_before:
                    return None
            except RevocationStoreError:
                raise
            except Exception as exc:
                raise RevocationStoreError(f"Persistent session revocation check failed: {exc}") from exc

        # Also check process-local bounded cache (for non-prod tests or same-process speed)
        with _REVOKED_LOCK:
            _prune_revocations(now)
            if jti and jti in _REVOKED_JTIS:
                return None
            invalid_before = _USER_INVALID_BEFORE.get(sub)
            if invalid_before is not None and iat <= invalid_before:
                return None
        return data
    except RevocationStoreError:
        raise
    except Exception:
        return None


def revoke_token(token: str) -> bool:
    """Revoke a specific valid token immediately across all instances."""
    data = verify_token(token)
    if not data:
        return False
    jti = str(data.get("jti") or "")
    sub = str(data.get("sub") or "")
    exp = int(data.get("exp", int(time.time()) + TOKEN_TTL_SECONDS))
    if not jti:
        return False
    is_prod = bool(os.getenv("VERCEL", "").strip()) or os.getenv("ENV", "").strip().lower() == "production"
    if _REVOCATION_STORE is None:
        if is_prod:
            raise RevocationStoreError("Persistent session revocation store is not configured in production.")
    else:
        try:
            _REVOCATION_STORE.revoke_jti(jti, sub, exp)
        except Exception as exc:
            raise RevocationStoreError(f"Could not persist token revocation: {exc}") from exc
    with _REVOKED_LOCK:
        _REVOKED_JTIS[jti] = exp
    return True


def invalidate_user_sessions(user_id: str) -> None:
    """Invalidate all tokens issued at or before now for a user across all instances."""
    now = int(time.time())
    is_prod = bool(os.getenv("VERCEL", "").strip()) or os.getenv("ENV", "").strip().lower() == "production"
    if _REVOCATION_STORE is None:
        if is_prod:
            raise RevocationStoreError("Persistent session revocation store is not configured in production.")
    else:
        try:
            _REVOCATION_STORE.set_user_invalid_before(user_id, now)
        except Exception as exc:
            raise RevocationStoreError(f"Could not persist session invalidation: {exc}") from exc
    with _REVOKED_LOCK:
        _USER_INVALID_BEFORE[user_id] = now


_QUIZ_AES_KEY = hmac.new(_AUTH_SECRET, b"cmq-aesgcm-v2", hashlib.sha256).digest()
_QUIZ_AESGCM = AESGCM(_QUIZ_AES_KEY)
_QUIZ_AAD = b"cmq2"


def create_quiz_token(
    questions: list[Dict[str, Any]],
    ttl_seconds: int = 3600,
    quiz_id: str | None = None,
) -> str:
    """Create an AES-256-GCM authenticated encrypted quiz seal (answers cannot be read or tampered)."""
    now = int(time.time())
    qid = quiz_id or secrets.token_hex(12)
    compact = [
        {
            "id": str(q["id"]),
            "topic": str(q.get("topic", "Mixed")),
            "question": str(q.get("question", "")),
            "answer_index": int(q.get("answer_index", 0)),
            "explanation": str(q.get("explanation", ""))[:400],
        }
        for q in questions
    ]
    plaintext = json.dumps(
        {"quiz_id": qid, "qs": compact, "iat": now, "exp": now + ttl_seconds},
        separators=(",", ":"),
    ).encode("utf-8")
    nonce = secrets.token_bytes(12)
    ciphertext_and_tag = _QUIZ_AESGCM.encrypt(nonce, plaintext, _QUIZ_AAD)
    return f"cmq2.{_b64url_encode(nonce)}.{_b64url_encode(ciphertext_and_tag)}"


def verify_quiz_token(token: str) -> Optional[Dict[str, Any]]:
    """Decrypt and authenticate an AES-256-GCM quiz token, checking expiry.

    Returns {'quiz_id': str, 'exp': int, 'questions': list[dict]} or None.
    """
    try:
        parts = token.strip().split(".")
        if len(parts) != 3 or parts[0] != "cmq2":
            return None
        _, nonce_b64, ct_b64 = parts
        nonce = _b64url_decode(nonce_b64)
        ciphertext_and_tag = _b64url_decode(ct_b64)
        if len(nonce) != 12 or len(ciphertext_and_tag) < 16:
            return None
        plaintext = _QUIZ_AESGCM.decrypt(nonce, ciphertext_and_tag, _QUIZ_AAD)
        data = json.loads(plaintext.decode("utf-8"))
        if int(data.get("exp", 0)) <= int(time.time()):
            return None
        qs = data.get("qs")
        quiz_id = str(data.get("quiz_id") or "")
        if not quiz_id or not isinstance(qs, list) or not qs:
            return None
        return {"quiz_id": quiz_id, "exp": int(data["exp"]), "questions": qs}
    except Exception:
        return None


def consume_quiz_once(quiz_id: str, user_id: str, exp: int) -> bool:
    """Atomically claim a quiz_id via plain INSERT on a unique key.

    Returns True if newly claimed, False if already consumed (caller must return 409).
    """
    marker = f"quiz:{quiz_id}"
    is_prod = bool(os.getenv("VERCEL", "").strip()) or os.getenv("ENV", "").strip().lower() == "production"
    if _REVOCATION_STORE is not None and hasattr(_REVOCATION_STORE, "consume_once"):
        try:
            consumed = bool(_REVOCATION_STORE.consume_once(marker, user_id, exp))
        except RevocationStoreError:
            raise
        except Exception as exc:
            raise RevocationStoreError(f"Could not atomically consume quiz token: {exc}") from exc
        if consumed:
            with _REVOKED_LOCK:
                _REVOKED_JTIS[marker] = exp
        return consumed
    if is_prod:
        raise RevocationStoreError("Persistent atomic consume_once store is not configured in production.")
    with _REVOKED_LOCK:
        _prune_revocations(int(time.time()))
        if marker in _REVOKED_JTIS:
            return False
        _REVOKED_JTIS[marker] = exp
        return True


def release_quiz_consumption(quiz_id: str) -> None:
    """Release a consumed quiz_id lock so a user can retry after a downstream DB save failure."""
    marker = f"quiz:{quiz_id}"
    with _REVOKED_LOCK:
        _REVOKED_JTIS.pop(marker, None)
    if _REVOCATION_STORE is not None and hasattr(_REVOCATION_STORE, "release_consumed"):
        try:
            _REVOCATION_STORE.release_consumed(marker)
        except Exception as exc:
            raise RevocationStoreError(f"Could not release quiz consumption lock: {exc}") from exc
