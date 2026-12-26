from __future__ import annotations

import ipaddress
import json
import logging
import os
import time
from collections import OrderedDict, deque
from typing import Deque, Dict, List, Tuple

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import IS_VERCEL, MAX_REQUEST_BYTES, TRUST_PROXY_HEADERS, TRUSTED_PROXY_IPS
from .metrics import metrics

logger = logging.getLogger("codementor.http")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

RATE_LIMIT_PER_MINUTE = int(os.getenv("RATE_LIMIT_PER_MINUTE", "90"))
AUTH_RATE_LIMIT_PER_MINUTE = int(os.getenv("AUTH_RATE_LIMIT_PER_MINUTE", "25"))
MAX_RATE_LIMIT_KEYS = int(os.getenv("MAX_RATE_LIMIT_KEYS", "5000"))

_LIMITED_PATHS = (
    "/api/assistant",
    "/api/chat",
    "/api/playground/run",
    "/api/playground/trace",
    "/api/quiz/generate",
    "/api/interview/",
    "/api/knowledge",
    "/api/metrics",
    "/api/snippets",
    "/api/feedback",
    "/api/revision",
    "/api/dsa/problems/",
    "/api/auth/signout-all",
    "/api/auth/export",
    "/api/reports/",
)
_AUTH_PATHS = (
    "/api/auth/signin",
    "/api/auth/signup",
    "/api/auth/change-password",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
)

_buckets: OrderedDict[str, Deque[float]] = OrderedDict()
_last_prune_ts = 0.0
_RATE_LIMIT_STORE = None


def configure_rate_limit_store(store) -> None:
    """Attach a persistent shared rate-limit store for multi-instance enforcement."""
    global _RATE_LIMIT_STORE
    _RATE_LIMIT_STORE = store


def reset_rate_limits(clear_store: bool = True) -> None:
    """Clear in-memory (and optionally attached shared store) rate-limit buckets."""
    global _last_prune_ts
    _buckets.clear()
    _last_prune_ts = 0.0
    if clear_store and _RATE_LIMIT_STORE is not None and hasattr(_RATE_LIMIT_STORE, "clear_rate_limits"):
        try:
            _RATE_LIMIT_STORE.clear_rate_limits()
        except Exception as exc:
            logger.debug("Rate limit store reset skipped: %s", exc)


def _parse_ip(raw: str) -> str | None:
    try:
        return str(ipaddress.ip_address(raw.strip()))
    except ValueError:
        return None


def _build_trusted_networks(entries: List[str]):
    nets = []
    for entry in entries:
        try:
            nets.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            logger.warning("Ignoring invalid TRUSTED_PROXY_IPS entry: %s", entry)
    return nets


def _is_trusted_proxy(ip_str: str, networks) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return any(addr in net for net in networks)


def resolve_client_ip(
    peer_host: str,
    headers: Dict[str, str],
    trusted_proxy_ips: List[str] | None = None,
    trust_proxy_headers: bool | None = None,
    is_vercel: bool | None = None,
) -> str:
    """Determine client IP safely without trusting arbitrary client-supplied X-Forwarded-For.

    - By default, ignores X-Forwarded-For completely and uses the socket peer IP.
    - When TRUSTED_PROXY_IPS matches the socket peer, walks X-Forwarded-For right-to-left
      and returns the first valid IP not in the trusted proxy list.
    - When running on Vercel with TRUST_PROXY_HEADERS=true, prefers platform-set
      X-Vercel-Forwarded-For (rightmost valid IP) or rightmost X-Forwarded-For hop.
    """
    peer = _parse_ip(peer_host) or (peer_host or "unknown")
    use_vercel = IS_VERCEL if is_vercel is None else is_vercel
    trust_hdrs = TRUST_PROXY_HEADERS if trust_proxy_headers is None else trust_proxy_headers
    proxies = TRUSTED_PROXY_IPS if trusted_proxy_ips is None else trusted_proxy_ips

    if not trust_hdrs and not proxies:
        return peer

    lower_headers = {k.lower(): v for k, v in headers.items()}

    # Explicit trusted proxy list: trust forwarding ONLY when immediate peer is trusted
    if proxies:
        nets = _build_trusted_networks(proxies)
        if not _is_trusted_proxy(peer, nets):
            return peer
        xff = lower_headers.get("x-forwarded-for", "")
        if xff:
            hops = [h.strip() for h in xff.split(",") if h.strip()]
            for hop in reversed(hops):
                parsed = _parse_ip(hop)
                if parsed and not _is_trusted_proxy(parsed, nets):
                    return parsed
        return peer

    # Vercel edge runtime sets X-Vercel-Forwarded-For / overwrites rightmost hop
    if use_vercel and trust_hdrs:
        for hdr_name in ("x-vercel-forwarded-for", "x-forwarded-for"):
            raw = lower_headers.get(hdr_name, "")
            if raw:
                hops = [h.strip() for h in raw.split(",") if h.strip()]
                for hop in reversed(hops):
                    parsed = _parse_ip(hop)
                    if parsed:
                        return parsed
    return peer


def _prune_buckets(now: float) -> None:
    global _last_prune_ts
    if now - _last_prune_ts < 30.0 and len(_buckets) < MAX_RATE_LIMIT_KEYS:
        return
    _last_prune_ts = now
    cutoff = now - 60.0
    empty_keys = []
    for k, q in _buckets.items():
        while q and q[0] < cutoff:
            q.popleft()
        if not q:
            empty_keys.append(k)
    for k in empty_keys:
        _buckets.pop(k, None)
    while len(_buckets) > MAX_RATE_LIMIT_KEYS:
        _buckets.popitem(last=False)


async def _send_json_error(send: Send, status: int, detail: str, headers: List[Tuple[bytes, bytes]] | None = None) -> None:
    body = json.dumps({"detail": detail}).encode("utf-8")
    resp_headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode("ascii")),
        (b"x-content-type-options", b"nosniff"),
        (b"x-frame-options", b"DENY"),
        (b"referrer-policy", b"strict-origin-when-cross-origin"),
    ]
    if headers:
        resp_headers.extend(headers)
    await send({"type": "http.response.start", "status": status, "headers": resp_headers})
    await send({"type": "http.response.body", "body": body})


class ProductionMiddleware:
    """Pure ASGI middleware: true body-size enforcement (incl. chunked), safe IP rate limits, security headers."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        raw_headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        peer_host = scope["client"][0] if scope.get("client") else "unknown"
        client_ip = resolve_client_ip(peer_host, raw_headers)
        now = time.time()

        # 1. Fast-path Content-Length check
        cl_header = raw_headers.get("content-length")
        if cl_header:
            try:
                if int(cl_header) > MAX_REQUEST_BYTES:
                    metrics.record_http(413, 0.0)
                    await _send_json_error(
                        send, 413, f"Request payload too large (max {MAX_REQUEST_BYTES} bytes)."
                    )
                    return
            except ValueError:
                await _send_json_error(send, 400, "Invalid Content-Length header.")
                return

        # 2. Bounded sliding-window rate limit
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
            allowed = True
            if _RATE_LIMIT_STORE is not None and hasattr(_RATE_LIMIT_STORE, "check_and_increment_rate_limit"):
                try:
                    allowed = _RATE_LIMIT_STORE.check_and_increment_rate_limit(bucket_key, limit, window_seconds=60)
                except Exception as exc:
                    logger.error("Shared rate-limit store failed for %s: %s", bucket_key, exc)
                    await _send_json_error(send, 503, "Rate limiter temporarily unavailable.")
                    return
            else:
                _prune_buckets(now)
                q = _buckets.get(bucket_key)
                if q is None:
                    q = deque()
                    _buckets[bucket_key] = q
                else:
                    _buckets.move_to_end(bucket_key)
                cutoff = now - 60.0
                while q and q[0] < cutoff:
                    q.popleft()
                allowed = len(q) < limit
                if allowed:
                    q.append(now)

            if not allowed:
                metrics.record_http(429, 0.0)
                await _send_json_error(
                    send,
                    429,
                    "Rate limit exceeded. Please wait a moment and try again.",
                    headers=[(b"retry-after", b"60")],
                )
                return

        # 3. Actual streamed body size enforcement (catches chunked & spoofed Content-Length)
        method = scope.get("method", "GET").upper()
        replay_messages: List[Message] = []
        if method in ("POST", "PUT", "PATCH"):
            total_bytes = 0
            while True:
                msg = await receive()
                if msg["type"] == "http.request":
                    chunk = msg.get("body", b"")
                    total_bytes += len(chunk)
                    if total_bytes > MAX_REQUEST_BYTES:
                        metrics.record_http(413, 0.0)
                        await _send_json_error(
                            send, 413, f"Request payload too large (max {MAX_REQUEST_BYTES} bytes)."
                        )
                        return
                    replay_messages.append(msg)
                    if not msg.get("more_body", False):
                        break
                else:
                    replay_messages.append(msg)
                    break

            idx = 0

            async def replay_receive() -> Message:
                nonlocal idx
                if idx < len(replay_messages):
                    m = replay_messages[idx]
                    idx += 1
                    return m
                return await receive()

            downstream_receive = replay_receive
        else:
            downstream_receive = receive

        start = time.perf_counter()
        status_code = 500

        async def send_with_headers(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message.get("status", 500))
                hdrs = list(message.get("headers", []))
                existing = {k.lower() for k, _ in hdrs}
                for key, val in (
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                ):
                    if key not in existing:
                        hdrs.append((key, val))
                message = {**message, "headers": hdrs}
            await send(message)

        try:
            await self.app(scope, downstream_receive, send_with_headers)
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000, 1)
            if path.startswith("/api/"):
                metrics.record_http(status_code, duration_ms)
                logger.info("%s %s -> %s (%.1fms)", method, path, status_code, duration_ms)
