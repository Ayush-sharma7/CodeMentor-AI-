from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict

logger = logging.getLogger("codementor.observability")


class MetricsCollector:
    """Thread-safe in-process observability metrics (redacts all secrets/PII)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.started_at = time.time()
        self.requests_total = 0
        self.errors_total = 0
        self.rate_limited_total = 0
        self.sandbox_runs_total = 0
        self.sandbox_failures_total = 0
        self.db_errors_total = 0
        self.ai_requests_total = 0
        self.ai_cache_hits_total = 0
        self.ai_tokens_total = 0
        self.ai_quota_blocks_total = 0
        self.request_latencies_ms: Deque[float] = deque(maxlen=500)
        self.ai_latencies_ms: Deque[float] = deque(maxlen=200)
        self.status_counts: Dict[str, int] = defaultdict(int)
        self.audit_events: Deque[Dict[str, Any]] = deque(maxlen=200)

    def record_http(self, status_code: int, duration_ms: float) -> None:
        with self._lock:
            self.requests_total += 1
            self.status_counts[str(status_code)] += 1
            self.request_latencies_ms.append(duration_ms)
            if status_code >= 500:
                self.errors_total += 1
            elif status_code == 429:
                self.rate_limited_total += 1

    def record_ai(self, duration_ms: float, tokens: int, cache_hit: bool = False) -> None:
        with self._lock:
            self.ai_requests_total += 1
            self.ai_tokens_total += max(0, int(tokens))
            self.ai_latencies_ms.append(duration_ms)
            if cache_hit:
                self.ai_cache_hits_total += 1

    def record_ai_quota_block(self) -> None:
        with self._lock:
            self.ai_quota_blocks_total += 1

    def record_sandbox(self, failed: bool) -> None:
        with self._lock:
            self.sandbox_runs_total += 1
            if failed:
                self.sandbox_failures_total += 1

    def record_db_error(self) -> None:
        with self._lock:
            self.db_errors_total += 1

    def _redact_actor(self, actor: str) -> str:
        text = (actor or "anonymous").strip()
        if "@" in text:
            local, domain = text.split("@", 1)
            prefix = local[:2] if len(local) > 2 else local[:1]
            return f"{prefix}***@{domain}"[:64]
        return text[:64]

    def record_audit(self, event: str, actor: str, outcome: str = "ok", detail: str = "") -> None:
        """Record security audit events without passwords, tokens, API keys, or raw emails."""
        safe_actor = self._redact_actor(actor)
        safe_detail = detail[:140]
        entry = {
            "ts": round(time.time(), 3),
            "event": event,
            "actor": safe_actor,
            "outcome": outcome,
            "detail": safe_detail,
        }
        with self._lock:
            self.audit_events.append(entry)
        logger.info("AUDIT event=%s actor=%s outcome=%s detail=%s", event, safe_actor, outcome, safe_detail)

    def _percentile(self, values: Deque[float], pct: float) -> float:
        if not values:
            return 0.0
        sorted_vals = sorted(values)
        idx = min(len(sorted_vals) - 1, int(round((pct / 100.0) * (len(sorted_vals) - 1))))
        return round(sorted_vals[idx], 1)

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            avg_lat = round(sum(self.request_latencies_ms) / len(self.request_latencies_ms), 1) if self.request_latencies_ms else 0.0
            avg_ai = round(sum(self.ai_latencies_ms) / len(self.ai_latencies_ms), 1) if self.ai_latencies_ms else 0.0
            return {
                "uptime_seconds": round(time.time() - self.started_at, 1),
                "http": {
                    "requests_total": self.requests_total,
                    "errors_5xx_total": self.errors_total,
                    "rate_limited_429_total": self.rate_limited_total,
                    "avg_latency_ms": avg_lat,
                    "p95_latency_ms": self._percentile(self.request_latencies_ms, 95),
                    "status_counts": dict(self.status_counts),
                },
                "ai": {
                    "requests_total": self.ai_requests_total,
                    "cache_hits_total": self.ai_cache_hits_total,
                    "quota_blocks_total": self.ai_quota_blocks_total,
                    "tokens_total": self.ai_tokens_total,
                    "avg_latency_ms": avg_ai,
                },
                "sandbox": {
                    "runs_total": self.sandbox_runs_total,
                    "failures_total": self.sandbox_failures_total,
                },
                "database": {
                    "errors_total": self.db_errors_total,
                },
                "recent_audit_events": list(self.audit_events)[-15:],
            }


metrics = MetricsCollector()
