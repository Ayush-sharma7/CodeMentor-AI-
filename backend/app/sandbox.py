from __future__ import annotations

import ast
import json
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List

import requests

from .config import (
    REMOTE_SANDBOX_API_KEY,
    REMOTE_SANDBOX_URL,
    REQUIRE_ISOLATED_SANDBOX,
    SANDBOX_DOCKER_IMAGE,
    SANDBOX_MAX_CONCURRENCY,
    SANDBOX_MODE,
    SANDBOX_TIMEOUT_SECONDS,
)

_SANDBOX_SEMAPHORE = threading.BoundedSemaphore(max(1, SANDBOX_MAX_CONCURRENCY))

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
MAX_STDIN_CHARS = 4000


def get_sandbox_info() -> Dict[str, Any]:
    """Return honest capability & isolation status for the configured execution backend."""
    if SANDBOX_MODE == "remote" and REMOTE_SANDBOX_URL:
        return {
            "mode": "remote",
            "is_hard_isolated": True,
            "isolation_note": "Executes inside configured external isolated sandbox service.",
        }
    if SANDBOX_MODE == "docker":
        return {
            "mode": "docker",
            "is_hard_isolated": True,
            "isolation_note": f"Executes inside isolated container ({SANDBOX_DOCKER_IMAGE}) with --network none, 128 MB RAM, 0.5 CPU, read-only FS.",
        }
    return {
        "mode": "local-restricted",
        "is_hard_isolated": False,
        "isolation_note": (
            "Running in AST-guarded restricted subprocess fallback (timeout-bounded, dangerous imports blocked). "
            "Set SANDBOX_MODE=docker or configure REMOTE_SANDBOX_URL for full OS container isolation."
        ),
    }


def _format_error_summary(stderr: str) -> str:
    """Produce a concise, beginner-readable summary from a Python traceback."""
    text = (stderr or "").strip()
    if not text:
        return ""
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    last_line = lines[-1]
    line_match = re.search(r"line\s+(\d+)", text)
    if line_match and "line " not in last_line.lower():
        return f"Line {line_match.group(1)}: {last_line}"
    return last_line


def _validate_safe_python(code: str, allow_input: bool = False) -> str | None:
    """AST guard preventing filesystem/network/process abuse in local fallback mode."""
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return None  # Let Python report exact syntax error nicely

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
    """Integration hook for an external isolated Python runner (e.g., Judge0 / Piston / custom microservice)."""
    start = time.perf_counter()
    headers = {"Content-Type": "application/json"}
    if REMOTE_SANDBOX_API_KEY:
        headers["Authorization"] = f"Bearer {REMOTE_SANDBOX_API_KEY}"
    try:
        resp = requests.post(
            REMOTE_SANDBOX_URL,
            json={"language": "python", "code": code, "stdin": stdin_data[:MAX_STDIN_CHARS], "timeout": SANDBOX_TIMEOUT_SECONDS},
            headers=headers,
            timeout=SANDBOX_TIMEOUT_SECONDS + 4,
        )
        resp.raise_for_status()
        data = resp.json()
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
        return {
            "stdout": "",
            "stderr": f"Remote sandbox unavailable: {exc}",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
            "sandbox_mode": "remote",
            "is_hard_isolated": True,
        }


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
            "/tmp:noexec,nosuid,size=16m",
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
    else:
        cmd = [sys.executable, "-I", "-u", str(script_path)]
        mode_used = "local-restricted"
        is_hard_isolated = False

    import os as _os
    # Strip host environment secrets from child processes (preserve PATH only for locating docker binary)
    clean_env = {"PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1"}
    if SANDBOX_MODE == "docker":
        clean_env["PATH"] = _os.environ.get("PATH", "")

    try:
        proc = subprocess.run(
            cmd,
            input=capped_stdin,
            capture_output=True,
            text=True,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            cwd=str(script_path.parent),
            env=clean_env,
        )
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        return {
            "stdout": (proc.stdout or "")[:MAX_OUTPUT_CHARS],
            "stderr": (proc.stderr or "")[:MAX_OUTPUT_CHARS],
            "exit_code": proc.returncode,
            "timed_out": False,
            "runtime_ms": elapsed_ms,
            "sandbox_mode": mode_used,
            "is_hard_isolated": is_hard_isolated,
        }
    except subprocess.TimeoutExpired:
        return {
            "stdout": "",
            "stderr": f"Execution timed out after {SANDBOX_TIMEOUT_SECONDS}s (possible infinite loop or waiting for input).",
            "exit_code": -1,
            "timed_out": True,
            "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
            "sandbox_mode": mode_used,
            "is_hard_isolated": is_hard_isolated,
        }
    except FileNotFoundError:
        if SANDBOX_MODE == "docker":
            try:
                proc = subprocess.run(
                    [sys.executable, "-I", "-u", str(script_path)],
                    input=capped_stdin,
                    capture_output=True,
                    text=True,
                    timeout=SANDBOX_TIMEOUT_SECONDS,
                    cwd=str(script_path.parent),
                )
                return {
                    "stdout": (proc.stdout or "")[:MAX_OUTPUT_CHARS],
                    "stderr": (proc.stderr or "")[:MAX_OUTPUT_CHARS],
                    "exit_code": proc.returncode,
                    "timed_out": False,
                    "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
                    "sandbox_mode": "local-restricted (docker unavailable)",
                    "is_hard_isolated": False,
                }
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": f"Execution timed out after {SANDBOX_TIMEOUT_SECONDS}s.",
                    "exit_code": -1,
                    "timed_out": True,
                    "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
                    "sandbox_mode": "local-restricted (docker unavailable)",
                    "is_hard_isolated": False,
                }
        raise


def _check_isolation_gate() -> Dict[str, Any] | None:
    if REQUIRE_ISOLATED_SANDBOX and not get_sandbox_info()["is_hard_isolated"]:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": "Isolated sandbox required in this environment. Configure SANDBOX_MODE=docker or REMOTE_SANDBOX_URL.",
            "error_summary": "Isolated sandbox required (503).",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "disabled-require-isolated",
            "is_hard_isolated": False,
            "http_status": 503,
        }
    return None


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

    acquired = _SANDBOX_SEMAPHORE.acquire(timeout=2.0)
    if not acquired:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": "Sandbox busy — concurrency limit reached. Please retry shortly.",
            "error_summary": "Sandbox concurrency limit reached.",
            "exit_code": -1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": get_sandbox_info()["mode"],
            "is_hard_isolated": get_sandbox_info()["is_hard_isolated"],
        }
    try:
        if SANDBOX_MODE == "remote" and REMOTE_SANDBOX_URL:
            res = _run_remote(code, stdin_data=stdin_data)
        else:
            with tempfile.TemporaryDirectory(prefix="cm_sandbox_") as tmpdir:
                script = Path(tmpdir) / "solution.py"
                script.write_text(code, encoding="utf-8")
                res = _run_subprocess(script, stdin_data=stdin_data)
    finally:
        _SANDBOX_SEMAPHORE.release()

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

    if SANDBOX_MODE == "remote" and REMOTE_SANDBOX_URL:
        res = _run_remote(harness)
    else:
        with tempfile.TemporaryDirectory(prefix="cm_test_") as tmpdir:
            script = Path(tmpdir) / "test_runner.py"
            script.write_text(harness, encoding="utf-8")
            res = _run_subprocess(script)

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
    return {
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
