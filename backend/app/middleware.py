from __future__ import annotations

import logging
import os
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .metrics import metrics

logger = logging.getLogger("codementor.http")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

RATE_LIMIT_PER_MINUTE = int(os.getenv("RATE_LIMIT_PER_MINUTE", "90"))
AUTH_RATE_LIMIT_PER_MINUTE = int(os.getenv("AUTH_RATE_LIMIT_PER_MINUTE", "25"))

_LIMITED_PATHS = (
    "/api/assistant",
    "/api/chat",
    "/api/playground/run",
    "/api/quiz/generate",
    "/api/interview/",
)
_AUTH_PATHS = ("/api/auth/signin", "/api/auth/signup")

_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    """Clear in-memory rate-limit buckets (useful for automated tests)."""
    _buckets.clear()


class ProductionMiddleware(BaseHTTPMiddleware):
    """Adds sliding-window rate limiting, security headers, and structured request logging."""

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        forwarded = request.headers.get("x-forwarded-for", "").strip()
        if forwarded:
            client_ip = forwarded.split(",")[0].strip()
        else:
            client_ip = request.client.host if request.client else "unknown"
        now = time.time()

        # Sliding-window rate limit (best-effort per instance on serverless)
        limit = None
        if any(path.startswith(p) for p in _AUTH_PATHS):
            limit = AUTH_RATE_LIMIT_PER_MINUTE
            bucket_key = f"auth:{client_ip}"
        elif any(path.startswith(p) for p in _LIMITED_PATHS):
            limit = RATE_LIMIT_PER_MINUTE
            bucket_key = f"api:{client_ip}"
        else:
            bucket_key = ""

        if limit and bucket_key:
            q = _buckets[bucket_key]
            cutoff = now - 60.0
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit:
                metrics.record_http(429, 0.0)
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please wait a moment and try again."},
                    headers={"Retry-After": "60"},
                )
            q.append(now)

        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 1)
        if path.startswith("/api/"):
            metrics.record_http(response.status_code, duration_ms)

        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")

        if path.startswith("/api/"):
            logger.info("%s %s -> %s (%.1fms)", request.method, path, response.status_code, duration_ms)
        return response
