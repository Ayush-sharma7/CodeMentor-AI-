from __future__ import annotations

import copy
import hashlib
import re
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, Tuple

from .config import (
    AI_DAILY_REQUEST_QUOTA,
    AI_DAILY_TOKEN_QUOTA,
    GEMINI_LITE_MODEL,
    GEMINI_MODEL,
    IS_PRODUCTION,
)


class QuotaStoreError(RuntimeError):
    """Raised when the persistent AI quota store is unavailable."""

# Patterns indicative of prompt-injection attempts inside untrusted student inputs
_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.IGNORECASE),
    re.compile(r"(reveal|print|show|dump)\s+(your\s+)?(system\s+prompt|api[_\s-]?key|secrets?|env)", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+(a\s+)?(hacker|jailbroken|dan)", re.IGNORECASE),
    re.compile(r"<\s*/?\s*(system|developer|instruction)\s*>", re.IGNORECASE),
)


def detect_prompt_injection(text: str) -> bool:
    """Return True if input text matches common prompt-injection heuristics."""
    sample = (text or "")[:4000]
    return any(p.search(sample) for p in _INJECTION_PATTERNS)


def fence_untrusted(label: str, text: str) -> str:
    """Wrap untrusted user code/text in explicit tags so LLMs treat it strictly as data."""
    safe = (text or "").replace(f"</{label}>", f"&lt;/{label}&gt;")
    return f"<{label}>\n{safe}\n</{label}>"


def select_model_for_mode(mode: str) -> str:
    """Cost-aware model routing: lite model for simpler tasks, standard model for complex reasoning."""
    if mode in {"explain", "testcases", "mentor"}:
        return GEMINI_LITE_MODEL
    return GEMINI_MODEL


class SafeResponseCache:
    """Bounded LRU cache keyed strictly by public, non-private input hash."""

    def __init__(self, max_size: int = 128, ttl_seconds: int = 600) -> None:
        self.max_size = max_size
        self.ttl_seconds = ttl_seconds
        self._lock = threading.Lock()
        self._store: OrderedDict[str, Tuple[float, Dict[str, Any]]] = OrderedDict()

    def make_key(self, mode: str, level: str, code: str, prompt: str) -> str:
        raw = f"{mode}|{level}|{code.strip()}|{prompt.strip()}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(self, key: str) -> Dict[str, Any] | None:
        with self._lock:
            item = self._store.get(key)
            if not item:
                return None
            ts, value = item
            if time.time() - ts > self.ttl_seconds:
                self._store.pop(key, None)
                return None
            self._store.move_to_end(key)
            return copy.deepcopy(value)

    def set(self, key: str, value: Dict[str, Any]) -> None:
        with self._lock:
            self._store[key] = (time.time(), copy.deepcopy(value))
            self._store.move_to_end(key)
            while len(self._store) > self.max_size:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


class UserAIQuota:
    """Persistent cross-instance per-user daily request and token budget guard.

    Uses the attached DB store (SQLite locally / Supabase in production) so quotas
    survive restarts and hold across serverless instances.
    """

    MAX_TRACKED_USERS = 10000

    def __init__(
        self,
        max_requests: int = AI_DAILY_REQUEST_QUOTA,
        max_tokens: int = AI_DAILY_TOKEN_QUOTA,
    ) -> None:
        self.max_requests = max_requests
        self.max_tokens = max_tokens
        self._store: Any = None
        self._lock = threading.Lock()
        self._usage: OrderedDict[str, Tuple[str, int, int]] = OrderedDict()  # non-prod test fallback only

    def configure_store(self, store: Any) -> None:
        self._store = store

    def _today(self) -> str:
        return time.strftime("%Y-%m-%d", time.gmtime())

    def _prune_unlocked(self, today: str) -> None:
        if len(self._usage) < self.MAX_TRACKED_USERS:
            return
        stale = [uid for uid, (day, _, _) in self._usage.items() if day != today]
        for uid in stale:
            self._usage.pop(uid, None)
        while len(self._usage) >= self.MAX_TRACKED_USERS:
            self._usage.popitem(last=False)

    def check(self, user_id: str) -> Tuple[bool, str]:
        today = self._today()
        if self._store is not None and hasattr(self._store, "get_ai_quota_usage"):
            try:
                reqs, tokens = self._store.get_ai_quota_usage(user_id, today)
            except Exception as exc:
                raise QuotaStoreError(f"Persistent AI quota check failed: {exc}") from exc
        elif IS_PRODUCTION:
            raise QuotaStoreError("Persistent AI quota store is not configured in production.")
        else:
            with self._lock:
                day, reqs, tokens = self._usage.get(user_id, (today, 0, 0))
                if day != today:
                    return True, ""

        if reqs >= self.max_requests:
            return False, f"Daily AI request quota reached ({self.max_requests}/day)."
        if tokens >= self.max_tokens:
            return False, f"Daily AI token budget reached ({self.max_tokens} tokens/day)."
        return True, ""

    def record(self, user_id: str, tokens: int) -> None:
        today = self._today()
        delta = max(0, int(tokens))
        if self._store is not None and hasattr(self._store, "record_ai_quota_usage"):
            try:
                self._store.record_ai_quota_usage(user_id, today, delta)
                return
            except Exception as exc:
                raise QuotaStoreError(f"Persistent AI quota write failed: {exc}") from exc
        elif IS_PRODUCTION:
            raise QuotaStoreError("Persistent AI quota store is not configured in production.")
        with self._lock:
            self._prune_unlocked(today)
            day, reqs, tok = self._usage.get(user_id, (today, 0, 0))
            if day != today:
                reqs, tok = 0, 0
            self._usage[user_id] = (today, reqs + 1, tok + delta)
            self._usage.move_to_end(user_id)

    def reserve(self, user_id: str) -> Tuple[bool, str]:
        """Atomically check limits and reserve 1 request slot in a single DB operation."""
        today = self._today()
        if self._store is not None and hasattr(self._store, "reserve_ai_quota"):
            try:
                allowed, reason, _, _ = self._store.reserve_ai_quota(
                    user_id, today, self.max_requests, self.max_tokens
                )
            except Exception as exc:
                raise QuotaStoreError(f"Persistent AI quota reservation failed: {exc}") from exc
            if allowed:
                return True, ""
            if reason == "token_limit":
                return False, f"Daily AI token budget reached ({self.max_tokens} tokens/day)."
            return False, f"Daily AI request quota reached ({self.max_requests}/day)."

        if IS_PRODUCTION:
            raise QuotaStoreError("Persistent AI quota store is not configured in production.")

        with self._lock:
            self._prune_unlocked(today)
            day, reqs, tokens = self._usage.get(user_id, (today, 0, 0))
            if day != today:
                reqs, tokens = 0, 0
            if reqs >= self.max_requests:
                return False, f"Daily AI request quota reached ({self.max_requests}/day)."
            if tokens >= self.max_tokens:
                return False, f"Daily AI token budget reached ({self.max_tokens} tokens/day)."
            self._usage[user_id] = (today, reqs + 1, tokens)
            self._usage.move_to_end(user_id)
            return True, ""

    def add_tokens(self, user_id: str, tokens: int) -> None:
        """Add real token usage after Gemini responds without incrementing request count."""
        today = self._today()
        delta = max(0, int(tokens))
        if delta == 0:
            return
        if self._store is not None and hasattr(self._store, "add_ai_quota_tokens"):
            try:
                self._store.add_ai_quota_tokens(user_id, today, delta)
                return
            except Exception as exc:
                raise QuotaStoreError(f"Persistent AI token accounting failed: {exc}") from exc
        if IS_PRODUCTION:
            raise QuotaStoreError("Persistent AI quota store is not configured in production.")
        with self._lock:
            day, reqs, tok = self._usage.get(user_id, (today, 0, 0))
            if day != today:
                reqs, tok = 0, 0
            self._usage[user_id] = (today, reqs, tok + delta)
            self._usage.move_to_end(user_id)

    def reset(self) -> None:
        with self._lock:
            self._usage.clear()
        if self._store is not None and hasattr(self._store, "clear_ai_quota"):
            self._store.clear_ai_quota()


response_cache = SafeResponseCache()
user_quota = UserAIQuota()
