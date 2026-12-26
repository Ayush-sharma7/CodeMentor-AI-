from __future__ import annotations

import ast
import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import urlparse

import requests

from .config import (
    ALLOW_INSECURE_REMOTE_SANDBOX_HTTP,
    IS_PRODUCTION,
    REMOTE_SANDBOX_API_KEY,
    REMOTE_SANDBOX_HEALTH_URL,
    REMOTE_SANDBOX_URL,
    REQUIRE_ISOLATED_SANDBOX,
    SANDBOX_DOCKER_IMAGE,
    SANDBOX_MAX_CONCURRENCY,
    SANDBOX_MODE,
    SANDBOX_QUEUE_TIMEOUT_SECONDS,
    SANDBOX_TIMEOUT_SECONDS,
)

logger = logging.getLogger("codementor.sandbox")

_SANDBOX_SEMAPHORE = threading.BoundedSemaphore(max(1, SANDBOX_MAX_CONCURRENCY))

_DOCKER_PROBE_CACHE: Dict[str, Any] = {"ts": 0.0, "available": False, "reason": "unprobed"}
_DOCKER_PROBE_TTL_SECONDS = 10.0

_REMOTE_PROBE_CACHE: Dict[str, Any] = {"ts": 0.0, "reachable": False, "verified": False, "reason": "unprobed"}
_REMOTE_PROBE_TTL_SECONDS = 10.0

BLOCKED_IMPORTS = {
    "os",
    "sys",
    "subprocess",
    "shutil",
    "socket",
    "urllib",
    "http",
    "requests",
    "pathlib",
    "ctypes",
    "multiprocessing",
    "signal",
    "importlib",
    "builtins",
    "io",
    "tempfile",
}
BLOCKED_CALLS = {
    "open",
    "eval",
    "exec",
    "__import__",
    "compile",
    "breakpoint",
    "globals",
    "locals",
    "vars",
    "getattr",
    "setattr",
    "delattr",
}
MAX_OUTPUT_CHARS = 8000
MAX_OUTPUT_BYTES = MAX_OUTPUT_CHARS * 4  # 32 KB max stored per stream (UTF-8 safe)
MAX_KILL_OUTPUT_BYTES = MAX_OUTPUT_BYTES * 2  # Kill runaway output producer at 64 KB
MAX_REMOTE_RESPONSE_BYTES = MAX_OUTPUT_BYTES * 2  # 64 KB max remote JSON response body
MAX_STDIN_CHARS = 4000


def _validate_remote_url(url: str) -> str | None:
    """Validate REMOTE_SANDBOX_URL format, transport security, and auth key in production."""
    if not url:
        return "SANDBOX_MODE=remote is set but REMOTE_SANDBOX_URL is empty."
    try:
        parsed = urlparse(url)
    except Exception:
        return "REMOTE_SANDBOX_URL is malformed."
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return "REMOTE_SANDBOX_URL must be a valid http:// or https:// URL with a host."
    if IS_PRODUCTION and not ALLOW_INSECURE_REMOTE_SANDBOX_HTTP and parsed.scheme != "https":
        return "REMOTE_SANDBOX_URL must use https:// in production."
    if IS_PRODUCTION and (not REMOTE_SANDBOX_API_KEY or len(REMOTE_SANDBOX_API_KEY) < 16):
        return "REMOTE_SANDBOX_API_KEY (min 16 chars) is required for remote sandbox in production."
    return None


def _derive_remote_health_url() -> str:
    if REMOTE_SANDBOX_HEALTH_URL:
        return REMOTE_SANDBOX_HEALTH_URL
    parsed = urlparse(REMOTE_SANDBOX_URL)
    return f"{parsed.scheme}://{parsed.netloc}/health"


def reset_remote_probe_cache() -> None:
    """Clear cached remote sandbox handshake probe (used in automated tests)."""
    _REMOTE_PROBE_CACHE["ts"] = 0.0
    _REMOTE_PROBE_CACHE["reachable"] = False
    _REMOTE_PROBE_CACHE["verified"] = False
    _REMOTE_PROBE_CACHE["reason"] = "unprobed"


def check_remote_sandbox_health() -> Dict[str, Any]:
    """Perform an authenticated handshake and verify reported hard-isolation capabilities."""
    now = time.time()
    if now - _REMOTE_PROBE_CACHE["ts"] < _REMOTE_PROBE_TTL_SECONDS:
        return dict(_REMOTE_PROBE_CACHE)

    url_err = _validate_remote_url(REMOTE_SANDBOX_URL)
    if url_err:
        res = {"ts": now, "reachable": False, "verified": False, "reason": url_err}
        _REMOTE_PROBE_CACHE.update(res)
        return res

    headers = {"Accept": "application/json"}
    if REMOTE_SANDBOX_API_KEY:
        headers["Authorization"] = f"Bearer {REMOTE_SANDBOX_API_KEY}"

    try:
        resp = requests.get(_derive_remote_health_url(), headers=headers, timeout=6.0)
        if resp.status_code in (401, 403):
            res = {"ts": now, "reachable": True, "verified": False, "reason": f"Remote sandbox rejected auth ({resp.status_code})."}
            _REMOTE_PROBE_CACHE.update(res)
            return res
        if resp.status_code != 200:
            extra = ""
            try:
                err_body = resp.json()
                if isinstance(err_body, dict):
                    raw_reason = err_body.get("reason") or err_body.get("detail") or ""
                    if raw_reason:
                        extra = f" ({str(raw_reason)[:180]})"
            except Exception as exc:
                logger.debug("Could not parse remote sandbox error body: %s", exc)
            res = {"ts": now, "reachable": resp.status_code >= 500, "verified": False, "reason": f"Remote sandbox health returned HTTP {resp.status_code}{extra}."}
            _REMOTE_PROBE_CACHE.update(res)
            return res
        caps = resp.json()
        if not isinstance(caps, dict):
            res = {"ts": now, "reachable": True, "verified": False, "reason": "Remote sandbox health payload is not a JSON object."}
            _REMOTE_PROBE_CACHE.update(res)
            return res
        status_ok = caps.get("status") in ("ok", "ready")
        isolated_ok = caps.get("isolated") is True
        net_off = caps.get("network_disabled") is True
        langs = caps.get("languages") or ([caps.get("language")] if caps.get("language") else [])
        py_ok = "python" in [str(x).lower() for x in langs] if isinstance(langs, list) else False
        if status_ok and isolated_ok and net_off and py_ok:
            res = {"ts": now, "reachable": True, "verified": True, "reason": "Authenticated remote sandbox verified (isolated, network disabled, python)."}
        else:
            res = {
                "ts": now,
                "reachable": True,
                "verified": False,
                "reason": "Remote sandbox failed capability verification (requires status=ok, isolated=true, network_disabled=true, python).",
            }
    except Exception as exc:
        res = {"ts": now, "reachable": False, "verified": False, "reason": f"Remote sandbox unreachable: {exc}"}

    _REMOTE_PROBE_CACHE.update(res)
    return res


def _read_stream_bounded(
    pipe,
    buffer_out: bytearray,
    truncated_flag: List[bool],
    overflow_event: threading.Event,
    max_store_bytes: int = MAX_OUTPUT_BYTES,
    max_kill_bytes: int = MAX_KILL_OUTPUT_BYTES,
) -> None:
    """Read subprocess pipe in small chunks, capping memory usage and signaling runaway output."""
    total_read = 0
    try:
        while True:
            chunk = pipe.read(4096)
            if not chunk:
                break
            total_read += len(chunk)
            remaining = max_store_bytes - len(buffer_out)
            if remaining > 0:
                buffer_out.extend(chunk[:remaining])
            if len(chunk) > remaining or total_read > max_store_bytes:
                truncated_flag[0] = True
            if total_read >= max_kill_bytes:
                overflow_event.set()
                break
    except Exception as exc:
        logger.debug("Sandbox stream reader stopped: %s", exc)
    finally:
        try:
            pipe.close()
        except Exception as exc:
            logger.debug("Sandbox pipe close failed: %s", exc)


def reset_docker_probe_cache() -> None:
    """Clear cached Docker availability probe (used in automated tests)."""
    _DOCKER_PROBE_CACHE["ts"] = 0.0
    _DOCKER_PROBE_CACHE["available"] = False
    _DOCKER_PROBE_CACHE["reason"] = "unprobed"


def check_docker_available() -> Dict[str, Any]:
    """Actively verify that the Docker CLI exists AND the daemon responds."""
    now = time.time()
    if now - _DOCKER_PROBE_CACHE["ts"] < _DOCKER_PROBE_TTL_SECONDS:
        return dict(_DOCKER_PROBE_CACHE)

    if shutil.which("docker") is None:
        result = {"ts": now, "available": False, "reason": "Docker CLI not found on PATH."}
        _DOCKER_PROBE_CACHE.update(result)
        return result

    try:
        proc = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            timeout=2.5,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            result = {"ts": now, "available": True, "reason": f"Docker daemon {proc.stdout.strip()} ready."}
        else:
            detail = (proc.stderr or proc.stdout or "daemon unreachable").strip().splitlines()[0][:120]
            result = {"ts": now, "available": False, "reason": f"Docker daemon unavailable: {detail}"}
    except Exception as exc:
        result = {"ts": now, "available": False, "reason": f"Docker probe failed: {exc}"}

    _DOCKER_PROBE_CACHE.update(result)
    return result


def get_sandbox_info() -> Dict[str, Any]:
    """Return honest, verified capability & isolation status (configured != reachable != verified)."""
    if SANDBOX_MODE == "remote":
        url_err = _validate_remote_url(REMOTE_SANDBOX_URL)
        if url_err:
            return {
                "mode": "remote-misconfigured",
                "configured": False,
                "reachable": False,
                "is_hard_isolated": False,
                "isolation_note": url_err,
            }
        probe = check_remote_sandbox_health()
        if probe["verified"]:
            return {
                "mode": "remote",
                "configured": True,
                "reachable": True,
                "is_hard_isolated": True,
                "isolation_note": probe["reason"],
            }
        if probe["reachable"]:
            return {
                "mode": "remote-unverified",
                "configured": True,
                "reachable": True,
                "is_hard_isolated": False,
                "isolation_note": probe["reason"],
            }
        return {
            "mode": "remote-unreachable",
            "configured": True,
            "reachable": False,
            "is_hard_isolated": False,
            "isolation_note": probe["reason"],
        }

    if SANDBOX_MODE == "docker":
        probe = check_docker_available()
        if probe["available"]:
            return {
                "mode": "docker",
                "configured": True,
                "reachable": True,
                "is_hard_isolated": True,
                "isolation_note": (
                    f"Verified Docker isolation ({SANDBOX_DOCKER_IMAGE}): "
                    "--network none, --cap-drop=ALL, no-new-privileges, 128 MB RAM, 0.5 CPU, read-only FS."
                ),
            }
        return {
            "mode": "docker-unavailable",
            "configured": True,
            "reachable": False,
            "is_hard_isolated": False,
            "isolation_note": f"SANDBOX_MODE=docker configured, but Docker is unavailable: {probe['reason']}",
        }

    if SANDBOX_MODE == "disabled":
        return {
            "mode": "disabled",
            "configured": False,
            "reachable": False,
            "is_hard_isolated": False,
            "isolation_note": (
                "Live Python execution is safely disabled in production until an isolated remote sandbox "
                "(REMOTE_SANDBOX_URL + REMOTE_SANDBOX_API_KEY) is attached."
            ),
        }

    return {
        "mode": "local-restricted",
        "configured": True,
        "reachable": True,
        "is_hard_isolated": False,
        "isolation_note": (
            "Trusted local development only — NOT a security boundary. "
            "AST checks are bypassable (e.g. collections._sys.modules['os']) and must never run untrusted public code. "
            "Set SANDBOX_MODE=docker or REMOTE_SANDBOX_URL for hard isolation."
        ),
    }


def _format_error_summary(stderr: str) -> str:
    text = (stderr or "").strip()
    if not text:
        return ""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    last_line = lines[-1]
    line_match = re.search(r"line\s+(\d+)", text)
    if line_match and "line " not in last_line.lower():
        return f"Line {line_match.group(1)}: {last_line}"
    return last_line


def _validate_safe_python(code: str, allow_input: bool = False) -> str | None:
    """Best-effort lint/guardrail for trusted local development ONLY.

    WARNING: Never treat this AST blocklist as a security boundary. Indirect module
    references (e.g., ``collections._sys.modules['os']``) trivially bypass AST
    import checks. Real isolation requires Docker or a hardened remote sandbox.
    """
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return None

    blocked_calls = set(BLOCKED_CALLS)
    if not allow_input:
        blocked_calls.add("input")

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root in BLOCKED_IMPORTS:
                    return f"Blocked import `{root}` inside the CodeMentor AI sandbox."
        elif isinstance(node, ast.ImportFrom):
            root = (node.module or "").split(".")[0]
            if root in BLOCKED_IMPORTS:
                return f"Blocked import `{root}` inside the CodeMentor AI sandbox."
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id in blocked_calls:
                return f"Blocked builtin `{node.func.id}()` inside the CodeMentor AI sandbox."
    return None


def _run_remote(code: str, stdin_data: str = "") -> Dict[str, Any]:
    start = time.perf_counter()
    url_err = _validate_remote_url(REMOTE_SANDBOX_URL)
    if url_err:
        return {
            "stdout": "",
            "stderr": url_err,
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "remote-misconfigured",
            "is_hard_isolated": False,
            "http_status": 503,
        }

    headers = {"Content-Type": "application/json"}
    if REMOTE_SANDBOX_API_KEY:
        headers["Authorization"] = f"Bearer {REMOTE_SANDBOX_API_KEY}"
    resp = None
    try:
        resp = requests.post(
            REMOTE_SANDBOX_URL,
            json={"language": "python", "code": code, "stdin": stdin_data[:MAX_STDIN_CHARS], "timeout": SANDBOX_TIMEOUT_SECONDS},
            headers=headers,
            timeout=(5, max(25, SANDBOX_TIMEOUT_SECONDS + 20)),
            stream=True,
        )
        if isinstance(resp.status_code, int) and resp.status_code >= 400:
            detail = ""
            try:
                err_data = resp.json()
                if isinstance(err_data, dict) and err_data.get("detail"):
                    detail = str(err_data["detail"])[:240]
            except Exception as exc:
                logger.debug("Could not parse remote sandbox error body: %s", exc)
            return {
                "stdout": "",
                "stderr": detail or f"Remote sandbox error (HTTP {resp.status_code}).",
                "exit_code": -1,
                "timed_out": False,
                "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
                "sandbox_mode": "remote-unavailable",
                "is_hard_isolated": False,
                "http_status": 503 if resp.status_code >= 500 else resp.status_code,
            }
        resp.raise_for_status()

        # Stream response body with strict memory bound before JSON parsing
        raw_buf = bytearray()
        for chunk in resp.iter_content(chunk_size=4096):
            if not chunk:
                continue
            raw_buf.extend(chunk)
            if len(raw_buf) > MAX_REMOTE_RESPONSE_BYTES:
                return {
                    "stdout": "",
                    "stderr": "Remote sandbox response exceeded maximum allowed size.",
                    "exit_code": -1,
                    "timed_out": False,
                    "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
                    "sandbox_mode": "remote-unavailable",
                    "is_hard_isolated": False,
                    "http_status": 503,
                }

        data = json.loads(raw_buf.decode("utf-8", errors="replace"))
        if not isinstance(data, dict):
            raise ValueError("Remote sandbox returned non-object JSON payload.")

        stdout = str(data.get("stdout", ""))[:MAX_OUTPUT_CHARS]
        stderr = str(data.get("stderr", ""))[:MAX_OUTPUT_CHARS]
        exit_code = int(data.get("exit_code", 0 if not stderr else 1))
        timed_out = bool(data.get("timed_out", False))
        return {
            "stdout": stdout,
            "stderr": stderr,
            "exit_code": exit_code,
            "timed_out": timed_out,
            "runtime_ms": round(float(data.get("runtime_ms", (time.perf_counter() - start) * 1000)), 1),
            "sandbox_mode": "remote",
            "is_hard_isolated": True,
        }
    except Exception as exc:
        # Honest reporting: execution did NOT occur in an isolated sandbox
        return {
            "stdout": "",
            "stderr": f"Remote sandbox unavailable: {exc}",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
            "sandbox_mode": "remote-unavailable",
            "is_hard_isolated": False,
            "http_status": 503,
        }
    finally:
        if resp is not None:
            try:
                resp.close()
            except Exception as exc:
                logger.debug("Remote sandbox response close failed: %s", exc)


def _run_subprocess(script_path: Path, stdin_data: str = "") -> Dict[str, Any]:
    start = time.perf_counter()
    capped_stdin = (stdin_data or "")[:MAX_STDIN_CHARS]

    if SANDBOX_MODE == "docker":
        cmd = [
            "docker",
            "run",
            "--rm",
            "-i",
            "--network",
            "none",
            "--ipc=none",
            "--user",
            "10001:10001",
            "--memory",
            "128m",
            "--memory-swap",
            "128m",
            "--cpus",
            "0.5",
            "--pids-limit",
            "64",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges:true",
            "--tmpfs",
            "/tmp:noexec,nosuid,size=16m",  # noqa: S108 - isolated container tmpfs mount with noexec,nosuid
            "-v",
            f"{script_path.parent}:/work:ro",
            SANDBOX_DOCKER_IMAGE,
            "python",
            "-I",
            "-u",
            f"/work/{script_path.name}",
        ]
        mode_used = "docker"
        is_hard_isolated = True
        clean_env = {"PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1", "PATH": os.environ.get("PATH", "")}
    else:
        cmd = [sys.executable, "-I", "-u", str(script_path)]
        mode_used = "local-restricted"
        is_hard_isolated = False
        clean_env = {"PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1"}

    try:
        proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(script_path.parent),
            env=clean_env,
        )
    except FileNotFoundError as exc:
        # NEVER silently fall back to local execution when docker mode is requested!
        return {
            "stdout": "",
            "stderr": f"Docker sandbox unavailable — refusing silent fallback to local execution: {exc}",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
            "sandbox_mode": "docker-unavailable",
            "is_hard_isolated": False,
            "http_status": 503,
        }

    out_buf = bytearray()
    err_buf = bytearray()
    out_trunc = [False]
    err_trunc = [False]
    overflow = threading.Event()

    t_out = threading.Thread(
        target=_read_stream_bounded,
        args=(proc.stdout, out_buf, out_trunc, overflow),
        daemon=True,
    )
    t_err = threading.Thread(
        target=_read_stream_bounded,
        args=(proc.stderr, err_buf, err_trunc, overflow),
        daemon=True,
    )
    t_out.start()
    t_err.start()

    # Feed capped stdin without blocking forever if child exits early
    try:
        if proc.stdin is not None:
            if capped_stdin:
                proc.stdin.write(capped_stdin.encode("utf-8", errors="replace"))
            proc.stdin.close()
    except OSError:
        pass

    timed_out = False
    deadline = start + SANDBOX_TIMEOUT_SECONDS
    while proc.poll() is None:
        if overflow.is_set():
            proc.kill()
            break
        if time.perf_counter() >= deadline:
            timed_out = True
            proc.kill()
            break
        time.sleep(0.01)

    try:
        proc.wait(timeout=1.5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=1.0)
    t_out.join(timeout=1.0)
    t_err.join(timeout=1.0)

    elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
    stdout_text = out_buf.decode("utf-8", errors="replace")[:MAX_OUTPUT_CHARS]
    stderr_text = err_buf.decode("utf-8", errors="replace")[:MAX_OUTPUT_CHARS]
    if out_trunc[0] or overflow.is_set():
        stdout_text = (stdout_text[: MAX_OUTPUT_CHARS - 60] + "\n[stdout truncated: output limit exceeded]").strip()
    if err_trunc[0]:
        stderr_text = (stderr_text[: MAX_OUTPUT_CHARS - 60] + "\n[stderr truncated: output limit exceeded]").strip()
    rc = proc.returncode if proc.returncode is not None else -1

    if timed_out:
        return {
            "stdout": "",
            "stderr": f"Execution timed out after {SANDBOX_TIMEOUT_SECONDS}s (possible infinite loop or waiting for input).",
            "exit_code": -1,
            "timed_out": True,
            "runtime_ms": elapsed_ms,
            "sandbox_mode": mode_used,
            "is_hard_isolated": is_hard_isolated,
        }

    # Docker daemon/engine startup failure codes (125: docker error, 126: permission/not exec, 127: not found)
    if SANDBOX_MODE == "docker" and rc in (125, 126, 127):
        return {
            "stdout": "",
            "stderr": f"Docker sandbox startup failed (exit {rc}): {stderr_text.strip()[:400]}",
            "exit_code": rc,
            "timed_out": False,
            "runtime_ms": elapsed_ms,
            "sandbox_mode": "docker-startup-failed",
            "is_hard_isolated": False,
            "http_status": 503,
        }

    return {
        "stdout": stdout_text,
        "stderr": stderr_text,
        "exit_code": -1 if overflow.is_set() else rc,
        "timed_out": False,
        "runtime_ms": elapsed_ms,
        "sandbox_mode": mode_used,
        "is_hard_isolated": is_hard_isolated,
    }


def _check_isolation_gate() -> Dict[str, Any] | None:
    info = get_sandbox_info()
    if (REQUIRE_ISOLATED_SANDBOX or IS_PRODUCTION) and not info["is_hard_isolated"]:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": f"Isolated sandbox required in this environment. {info['isolation_note']}",
            "error_summary": "Isolated sandbox required (503).",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": info["mode"],
            "is_hard_isolated": False,
            "http_status": 503,
        }
    if SANDBOX_MODE == "docker" and not info["is_hard_isolated"]:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": f"Docker sandbox is unavailable — refusing fallback to local execution. {info['isolation_note']}",
            "error_summary": "Docker sandbox unavailable (503).",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "docker-unavailable",
            "is_hard_isolated": False,
            "http_status": 503,
        }
    if SANDBOX_MODE == "remote" and not REMOTE_SANDBOX_URL:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": "SANDBOX_MODE=remote is set but REMOTE_SANDBOX_URL is missing.",
            "error_summary": "Remote sandbox misconfigured (503).",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "remote-misconfigured",
            "is_hard_isolated": False,
            "http_status": 503,
        }
    return None


def _execute_with_semaphore(code: str, stdin_data: str = "", prefix: str = "cm_sandbox_") -> Dict[str, Any]:
    acquired = _SANDBOX_SEMAPHORE.acquire(timeout=SANDBOX_QUEUE_TIMEOUT_SECONDS)
    if not acquired:
        info = get_sandbox_info()
        return {
            "stdout": "",
            "stderr": "Sandbox busy — concurrency limit reached. Please retry shortly.",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": info["mode"],
            "is_hard_isolated": False,
            "http_status": 429,
        }
    try:
        if SANDBOX_MODE == "remote" and REMOTE_SANDBOX_URL:
            return _run_remote(code, stdin_data=stdin_data)
        with tempfile.TemporaryDirectory(prefix=prefix) as tmpdir:
            script = Path(tmpdir) / "solution.py"
            script.write_text(code, encoding="utf-8")
            return _run_subprocess(script, stdin_data=stdin_data)
    finally:
        _SANDBOX_SEMAPHORE.release()


def execute_python(code: str, stdin_data: str = "") -> Dict[str, Any]:
    gate_err = _check_isolation_gate()
    if gate_err:
        return gate_err

    allow_input = bool(stdin_data) or (SANDBOX_MODE in {"docker", "remote"})
    safety_err = _validate_safe_python(code, allow_input=allow_input)
    if safety_err:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": safety_err,
            "error_summary": safety_err,
            "exit_code": 1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "blocked-by-ast-guard",
            "is_hard_isolated": False,
        }

    res = _execute_with_semaphore(code, stdin_data=stdin_data, prefix="cm_sandbox_")
    res["status"] = "Timeout" if res["timed_out"] else ("Passed" if res["exit_code"] == 0 else "Error")
    res["error_summary"] = _format_error_summary(res["stderr"])
    return res


def run_test_cases(code: str, test_cases: List[Dict[str, Any]]) -> Dict[str, Any]:
    gate_err = _check_isolation_gate()
    if gate_err:
        return {**gate_err, "passed": 0, "total": len(test_cases), "results": []}

    safety_err = _validate_safe_python(code, allow_input=False)
    if safety_err:
        return {
            "status": "Error",
            "passed": 0,
            "total": len(test_cases),
            "results": [],
            "stderr": safety_err,
            "error_summary": safety_err,
            "stdout": "",
            "runtime_ms": 0.0,
            "sandbox_mode": "blocked-by-ast-guard",
            "is_hard_isolated": False,
        }

    marker = f"__CM_JSON_{secrets.token_hex(8)}__"
    harness = (
        code
        + "\n\nimport json as _cm_json\n"
        + f"_cm_cases = {repr(test_cases)}\n"
        + "_cm_out = []\n"
        + "if not callable(globals().get('solve')):\n"
        + f"    print('{marker}' + _cm_json.dumps({{'missing_solve': True}}))\n"
        + "else:\n"
        + "    for _idx, _c in enumerate(_cm_cases):\n"
        + "        try:\n"
        + "            _actual = solve(*_c['args'])\n"
        + "            _ok = (_actual == _c['expected'])\n"
        + "            _cm_out.append({'index': _idx + 1, 'args': _c['args'], 'expected': _c['expected'], 'actual': _actual, 'passed': _ok, 'error': None})\n"
        + "        except Exception as _exc:\n"
        + "            _cm_out.append({'index': _idx + 1, 'args': _c['args'], 'expected': _c['expected'], 'actual': None, 'passed': False, 'error': f'{type(_exc).__name__}: {_exc}'})\n"
        + f"    print('{marker}' + _cm_json.dumps(_cm_out, default=str))\n"
    )

    res = _execute_with_semaphore(harness, prefix="cm_test_")

    raw_stdout = res["stdout"]
    parsed_results: List[Dict[str, Any]] = []
    clean_stdout = raw_stdout
    extra_err = ""
    if marker in raw_stdout:
        before, after = raw_stdout.split(marker, 1)
        clean_stdout = before.strip()
        try:
            payload = json.loads(after.strip().splitlines()[0])
            if isinstance(payload, dict) and payload.get("missing_solve"):
                extra_err = "Missing required function `solve(...)`. Define `def solve(...):` to grade automated test cases."
            elif isinstance(payload, list):
                parsed_results = payload
        except (ValueError, IndexError):
            parsed_results = []

    passed_count = sum(1 for r in parsed_results if r.get("passed"))
    if res["timed_out"]:
        status = "Timeout"
    elif extra_err or res["exit_code"] != 0 or not parsed_results:
        status = "Error"
    elif passed_count == len(test_cases):
        status = "Passed"
    else:
        status = "Failed"

    combined_err = (extra_err + ("\n" if extra_err and res["stderr"] else "") + res["stderr"]).strip()
    out: Dict[str, Any] = {
        "status": status,
        "passed": passed_count,
        "total": len(test_cases),
        "results": parsed_results,
        "stdout": clean_stdout,
        "stderr": combined_err,
        "error_summary": _format_error_summary(combined_err),
        "runtime_ms": res["runtime_ms"],
        "sandbox_mode": res["sandbox_mode"],
        "is_hard_isolated": res.get("is_hard_isolated", False),
    }
    if "http_status" in res:
        out["http_status"] = res["http_status"]
    return out
