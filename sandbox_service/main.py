from __future__ import annotations

import hmac
import json
import logging
import os
import secrets
import shutil
import subprocess
import threading
import time
from typing import Any, Dict, List

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

logger = logging.getLogger("codementor.sandbox_service")

REMOTE_SANDBOX_API_KEY = os.getenv("REMOTE_SANDBOX_API_KEY", "").strip()
SANDBOX_DOCKER_IMAGE = os.getenv("SANDBOX_DOCKER_IMAGE", "codementor-sandbox:latest").strip()
SANDBOX_MAX_CONCURRENCY = max(1, int(os.getenv("SANDBOX_MAX_CONCURRENCY", "4")))
SANDBOX_QUEUE_TIMEOUT_SECONDS = float(os.getenv("SANDBOX_QUEUE_TIMEOUT_SECONDS", "2.0"))
MAX_TIMEOUT_SECONDS = max(1, min(15, int(os.getenv("MAX_TIMEOUT_SECONDS", "10"))))
MAX_CODE_CHARS = int(os.getenv("MAX_CODE_CHARS", "20000"))
MAX_STDIN_CHARS = int(os.getenv("MAX_STDIN_CHARS", "4000"))
MAX_OUTPUT_CHARS = 8000
MAX_OUTPUT_BYTES = MAX_OUTPUT_CHARS * 4
MAX_KILL_OUTPUT_BYTES = MAX_OUTPUT_BYTES * 2
MIN_API_KEY_LENGTH = 16

# Fixed bootstrap reads {code, stdin} JSON from container stdin so no host bind-mount is needed.
_CONTAINER_BOOTSTRAP = (
    "import io, json, sys; "
    "_p = json.loads(sys.stdin.buffer.read().decode('utf-8')); "
    "sys.stdin = io.StringIO(_p.get('stdin', '')); "
    "_code = compile(_p.get('code', ''), '<student_code>', 'exec'); "
    "del _p; "
    "exec(_code, {'__name__': '__main__'})"
)

_SEMAPHORE = threading.BoundedSemaphore(SANDBOX_MAX_CONCURRENCY)
_PROBE_CACHE: Dict[str, Any] = {"ts": 0.0, "available": False, "reason": "unprobed"}
_PROBE_TTL_SECONDS = 10.0

app = FastAPI(title="CodeMentor AI Remote Sandbox", version="1.0.0")


class RunRequest(BaseModel):
    language: str = Field("python", max_length=20)
    code: str = Field(..., min_length=1, max_length=MAX_CODE_CHARS)
    stdin: str = Field("", max_length=MAX_STDIN_CHARS)
    timeout: int = Field(4, ge=1, le=MAX_TIMEOUT_SECONDS)


def _require_auth(authorization: str | None) -> None:
    if len(REMOTE_SANDBOX_API_KEY) < MIN_API_KEY_LENGTH:
        raise HTTPException(
            status_code=503,
            detail="REMOTE_SANDBOX_API_KEY (min 16 chars) is not configured on sandbox service.",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing or malformed Authorization header.")
    token = authorization.split(" ", 1)[1].strip()
    if not token or not hmac.compare_digest(token, REMOTE_SANDBOX_API_KEY):
        raise HTTPException(status_code=403, detail="Invalid sandbox API key.")


def reset_probe_cache() -> None:
    _PROBE_CACHE["ts"] = 0.0
    _PROBE_CACHE["available"] = False
    _PROBE_CACHE["reason"] = "unprobed"


def probe_docker_ready() -> Dict[str, Any]:
    now = time.time()
    if now - _PROBE_CACHE["ts"] < _PROBE_TTL_SECONDS:
        return dict(_PROBE_CACHE)

    if shutil.which("docker") is None:
        res = {"ts": now, "available": False, "reason": "Docker CLI not found on PATH."}
        _PROBE_CACHE.update(res)
        return res

    try:
        proc = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            text=True,
            timeout=2.5,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            img = subprocess.run(
                ["docker", "image", "inspect", SANDBOX_DOCKER_IMAGE, "--format", "{{.Id}}"],
                capture_output=True,
                text=True,
                timeout=2.5,
            )
            if img.returncode == 0 and img.stdout.strip():
                res = {"ts": now, "available": True, "reason": f"Docker {proc.stdout.strip()} ready."}
            else:
                res = {
                    "ts": now,
                    "available": False,
                    "reason": f"Sandbox image '{SANDBOX_DOCKER_IMAGE}' is not built/pulled locally.",
                }
        else:
            detail = (proc.stderr or proc.stdout or "daemon unavailable").strip().splitlines()[0][:120]
            res = {"ts": now, "available": False, "reason": f"Docker daemon unavailable: {detail}"}
    except Exception as exc:
        res = {"ts": now, "available": False, "reason": f"Docker probe failed: {exc}"}

    _PROBE_CACHE.update(res)
    return res


def _read_stream_bounded(
    pipe,
    buffer_out: bytearray,
    truncated_flag: List[bool],
    overflow_event: threading.Event,
) -> None:
    total_read = 0
    try:
        while True:
            chunk = pipe.read(4096)
            if not chunk:
                break
            total_read += len(chunk)
            remaining = MAX_OUTPUT_BYTES - len(buffer_out)
            if remaining > 0:
                buffer_out.extend(chunk[:remaining])
            if len(chunk) > remaining or total_read > MAX_OUTPUT_BYTES:
                truncated_flag[0] = True
            if total_read >= MAX_KILL_OUTPUT_BYTES:
                overflow_event.set()
                break
    except Exception as exc:
        logger.debug("Stream reader stopped: %s", exc)
    finally:
        try:
            pipe.close()
        except Exception as exc:
            logger.debug("Pipe close skipped: %s", exc)


def _force_remove_container(container_name: str) -> None:
    try:
        subprocess.run(
            ["docker", "rm", "-f", container_name],
            capture_output=True,
            text=True,
            timeout=3.0,
        )
    except Exception as exc:
        logger.debug("Container cleanup skipped for %s: %s", container_name, exc)


def build_docker_command(container_name: str) -> List[str]:
    return [
        "docker",
        "run",
        "--rm",
        "--name",
        container_name,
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
        "/tmp:noexec,nosuid,size=16m",  # noqa: S108 - isolated container tmpfs mount
        SANDBOX_DOCKER_IMAGE,
        "python",
        "-I",
        "-u",
        "-c",
        _CONTAINER_BOOTSTRAP,
    ]


def _run_docker_python(code: str, stdin_data: str, timeout_seconds: int) -> Dict[str, Any]:
    start = time.perf_counter()
    container_name = f"cm-sb-{secrets.token_hex(8)}"
    payload_bytes = json.dumps(
        {"code": code, "stdin": (stdin_data or "")[:MAX_STDIN_CHARS]}
    ).encode("utf-8")

    cmd = build_docker_command(container_name)
    clean_env = {
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PATH": os.environ.get("PATH", ""),
    }

    try:
        proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=clean_env,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=f"Docker CLI unavailable: {exc}") from exc

    out_buf = bytearray()
    err_buf = bytearray()
    out_trunc = [False]
    err_trunc = [False]
    overflow = threading.Event()

    t_out = threading.Thread(
        target=_read_stream_bounded, args=(proc.stdout, out_buf, out_trunc, overflow), daemon=True
    )
    t_err = threading.Thread(
        target=_read_stream_bounded, args=(proc.stderr, err_buf, err_trunc, overflow), daemon=True
    )
    t_out.start()
    t_err.start()

    try:
        if proc.stdin is not None:
            proc.stdin.write(payload_bytes)
            proc.stdin.close()
    except OSError:
        pass

    timed_out = False
    deadline = start + timeout_seconds
    try:
        while proc.poll() is None:
            if overflow.is_set():
                proc.kill()
                _force_remove_container(container_name)
                break
            if time.perf_counter() >= deadline:
                timed_out = True
                proc.kill()
                _force_remove_container(container_name)
                break
            time.sleep(0.01)

        try:
            proc.wait(timeout=1.5)
        except subprocess.TimeoutExpired:
            proc.kill()
            _force_remove_container(container_name)
            proc.wait(timeout=1.0)
    finally:
        t_out.join(timeout=1.0)
        t_err.join(timeout=1.0)
        if timed_out or overflow.is_set():
            _force_remove_container(container_name)

    elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
    stdout_text = out_buf.decode("utf-8", errors="replace")[:MAX_OUTPUT_CHARS]
    stderr_text = err_buf.decode("utf-8", errors="replace")[:MAX_OUTPUT_CHARS]

    if out_trunc[0] or overflow.is_set():
        stdout_text = (stdout_text[: MAX_OUTPUT_CHARS - 60] + "\n[stdout truncated: output limit exceeded]").strip()
    if err_trunc[0]:
        stderr_text = (stderr_text[: MAX_OUTPUT_CHARS - 60] + "\n[stderr truncated: output limit exceeded]").strip()

    if timed_out:
        return {
            "stdout": stdout_text,
            "stderr": f"Execution timed out after {timeout_seconds}s.",
            "exit_code": -1,
            "timed_out": True,
            "runtime_ms": elapsed_ms,
        }

    rc = proc.returncode if proc.returncode is not None else -1
    return {
        "stdout": stdout_text,
        "stderr": stderr_text,
        "exit_code": -1 if overflow.is_set() else rc,
        "timed_out": False,
        "runtime_ms": elapsed_ms,
    }


@app.get("/health")
def health(authorization: str | None = Header(default=None)):
    _require_auth(authorization)
    probe = probe_docker_ready()
    if not probe["available"]:
        return JSONResponse(
            status_code=503,
            content={
                "status": "degraded",
                "isolated": False,
                "network_disabled": False,
                "languages": [],
                "reason": probe["reason"],
            },
        )
    return {
        "status": "ok",
        "isolated": True,
        "network_disabled": True,
        "languages": ["python"],
    }


@app.post("/run")
def run_code(req: RunRequest, authorization: str | None = Header(default=None)) -> Dict[str, Any]:
    _require_auth(authorization)
    if req.language.strip().lower() != "python":
        raise HTTPException(status_code=400, detail="Only Python execution is supported.")
    probe = probe_docker_ready()
    if not probe["available"]:
        raise HTTPException(status_code=503, detail=probe["reason"])

    if not _SEMAPHORE.acquire(timeout=SANDBOX_QUEUE_TIMEOUT_SECONDS):
        raise HTTPException(status_code=429, detail="Sandbox concurrency limit reached. Please retry.")
    try:
        return _run_docker_python(req.code, req.stdin, req.timeout)
    finally:
        _SEMAPHORE.release()
