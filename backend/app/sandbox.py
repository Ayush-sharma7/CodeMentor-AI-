from __future__ import annotations

import ast
import json
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List

from .config import SANDBOX_DOCKER_IMAGE, SANDBOX_MODE, SANDBOX_TIMEOUT_SECONDS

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
    "input",
    "breakpoint",
    "globals",
    "locals",
    "vars",
    "getattr",
    "setattr",
    "delattr",
}
MAX_OUTPUT_CHARS = 8000


def _validate_safe_python(code: str) -> str | None:
    """AST guard preventing filesystem/network/process abuse when running in local fallback mode."""
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return None  # Let Python report the exact syntax error nicely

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
            if node.func.id in BLOCKED_CALLS:
                return f"Blocked builtin `{node.func.id}()` inside the CodeMentor AI sandbox."
    return None


def _run_subprocess(script_path: Path, stdin_data: str = "") -> Dict[str, Any]:
    start = time.perf_counter()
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
            "--cpus",
            "0.5",
            "--pids-limit",
            "64",
            "--read-only",
            "-v",
            f"{script_path.parent}:/work:ro",
            SANDBOX_DOCKER_IMAGE,
            "python",
            "-I",
            "-u",
            f"/work/{script_path.name}",
        ]
        mode_used = "docker"
    else:
        cmd = [sys.executable, "-I", "-u", str(script_path)]
        mode_used = "local-restricted"

    try:
        proc = subprocess.run(
            cmd,
            input=stdin_data,
            capture_output=True,
            text=True,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            cwd=str(script_path.parent),
        )
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        return {
            "stdout": (proc.stdout or "")[:MAX_OUTPUT_CHARS],
            "stderr": (proc.stderr or "")[:MAX_OUTPUT_CHARS],
            "exit_code": proc.returncode,
            "timed_out": False,
            "runtime_ms": elapsed_ms,
            "sandbox_mode": mode_used,
        }
    except subprocess.TimeoutExpired:
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        return {
            "stdout": "",
            "stderr": f"Execution timed out after {SANDBOX_TIMEOUT_SECONDS}s (possible infinite loop).",
            "exit_code": -1,
            "timed_out": True,
            "runtime_ms": elapsed_ms,
            "sandbox_mode": mode_used,
        }
    except FileNotFoundError:
        # Docker binary unavailable -> fall back safely to restricted local runner
        if SANDBOX_MODE == "docker":
            try:
                proc = subprocess.run(
                    [sys.executable, "-I", "-u", str(script_path)],
                    input=stdin_data,
                    capture_output=True,
                    text=True,
                    timeout=SANDBOX_TIMEOUT_SECONDS,
                    cwd=str(script_path.parent),
                )
                elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
                return {
                    "stdout": (proc.stdout or "")[:MAX_OUTPUT_CHARS],
                    "stderr": (proc.stderr or "")[:MAX_OUTPUT_CHARS],
                    "exit_code": proc.returncode,
                    "timed_out": False,
                    "runtime_ms": elapsed_ms,
                    "sandbox_mode": "local-restricted (docker unavailable)",
                }
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": f"Execution timed out after {SANDBOX_TIMEOUT_SECONDS}s.",
                    "exit_code": -1,
                    "timed_out": True,
                    "runtime_ms": round((time.perf_counter() - start) * 1000, 1),
                    "sandbox_mode": "local-restricted (docker unavailable)",
                }
        raise


def execute_python(code: str, stdin_data: str = "") -> Dict[str, Any]:
    safety_err = _validate_safe_python(code)
    if safety_err:
        return {
            "status": "Error",
            "stdout": "",
            "stderr": safety_err,
            "exit_code": 1,
            "timed_out": False,
            "runtime_ms": 0.0,
            "sandbox_mode": "blocked-by-ast-guard",
        }

    with tempfile.TemporaryDirectory(prefix="cm_sandbox_") as tmpdir:
        script = Path(tmpdir) / "solution.py"
        script.write_text(code, encoding="utf-8")
        res = _run_subprocess(script, stdin_data=stdin_data)
        status = "Timeout" if res["timed_out"] else ("Passed" if res["exit_code"] == 0 else "Error")
        res["status"] = status
        return res


def run_test_cases(code: str, test_cases: List[Dict[str, Any]]) -> Dict[str, Any]:
    safety_err = _validate_safe_python(code)
    if safety_err:
        return {
            "status": "Error",
            "passed": 0,
            "total": len(test_cases),
            "results": [],
            "stderr": safety_err,
            "stdout": "",
            "runtime_ms": 0.0,
            "sandbox_mode": "blocked-by-ast-guard",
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
        "runtime_ms": res["runtime_ms"],
        "sandbox_mode": res["sandbox_mode"],
    }
