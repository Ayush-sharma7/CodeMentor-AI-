from __future__ import annotations

import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

ROOT = Path(__file__).resolve().parent.parent.parent
SERVICE_DIR = ROOT / "sandbox_service"
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

import main as sb_svc  # noqa: E402


class _FakeProc:
    def __init__(self, stdout: bytes = b"", stderr: bytes = b"", returncode: int = 0) -> None:
        self.stdin = io.BytesIO()
        self.stdout = io.BytesIO(stdout)
        self.stderr = io.BytesIO(stderr)
        self.returncode = returncode
        self.killed = False

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        return self.returncode

    def kill(self):
        self.killed = True
        self.returncode = -9


class RemoteSandboxServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        sb_svc.reset_probe_cache()

    def test_auth_fails_closed_when_key_missing_or_wrong(self) -> None:
        with patch.object(sb_svc, "REMOTE_SANDBOX_API_KEY", ""):
            with self.assertRaises(HTTPException) as ctx:
                sb_svc.health(authorization="Bearer " + "a" * 24)
            self.assertEqual(ctx.exception.status_code, 503)

        with patch.object(sb_svc, "REMOTE_SANDBOX_API_KEY", "s" * 24):
            with self.assertRaises(HTTPException) as ctx:
                sb_svc.health(authorization=None)
            self.assertEqual(ctx.exception.status_code, 401)
            with self.assertRaises(HTTPException) as ctx2:
                sb_svc.health(authorization="Bearer wrong-key-1234567890")
            self.assertEqual(ctx2.exception.status_code, 403)

    def test_health_reports_honest_status(self) -> None:
        with patch.object(sb_svc, "REMOTE_SANDBOX_API_KEY", "k" * 24):
            with patch.object(sb_svc.shutil, "which", return_value=None):
                resp = sb_svc.health(authorization="Bearer " + "k" * 24)
                self.assertEqual(resp.status_code, 503)
                body = json.loads(resp.body)
                self.assertFalse(body["isolated"])
                self.assertFalse(body["network_disabled"])

            sb_svc.reset_probe_cache()
            ok_proc = MagicMock(returncode=0, stdout="27.3.1\n", stderr="")
            img_proc = MagicMock(returncode=0, stdout="sha256:abc\n", stderr="")
            with patch.object(sb_svc.shutil, "which", return_value="/usr/bin/docker"), \
                 patch.object(sb_svc.subprocess, "run", side_effect=[ok_proc, img_proc]):
                body = sb_svc.health(authorization="Bearer " + "k" * 24)
                self.assertEqual(body["status"], "ok")
                self.assertTrue(body["isolated"])
                self.assertTrue(body["network_disabled"])
                self.assertIn("python", body["languages"])

    def test_docker_command_enforces_hard_isolation_flags_without_bind_mount(self) -> None:
        cmd = sb_svc.build_docker_command("cm-sb-test1234")
        for flag in ("--network", "none", "--ipc=none", "--user", "10001:10001", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges:true", "--pids-limit", "64"):
            self.assertIn(flag, cmd)
        self.assertNotIn("-v", cmd)

    def test_run_rejects_non_python_and_sends_stdin_json(self) -> None:
        key = "z" * 24
        with patch.object(sb_svc, "REMOTE_SANDBOX_API_KEY", key):
            req_js = sb_svc.RunRequest(language="javascript", code="console.log(1)", stdin="", timeout=2)
            with self.assertRaises(HTTPException) as ctx:
                sb_svc.run_code(req_js, authorization=f"Bearer {key}")
            self.assertEqual(ctx.exception.status_code, 400)

            captured = {}

            def fake_popen(cmd, **kwargs):
                fp = _FakeProc(stdout=b"hello\n", returncode=0)
                captured["proc"] = fp
                captured["cmd"] = cmd
                return fp

            with patch.object(sb_svc, "probe_docker_ready", return_value={"available": True, "reason": "ok"}), \
                 patch.object(sb_svc.subprocess, "Popen", side_effect=fake_popen):
                req = sb_svc.RunRequest(language="python", code="print(input())", stdin="hello\n", timeout=3)
                res = sb_svc.run_code(req, authorization=f"Bearer {key}")
                self.assertEqual(res["stdout"], "hello\n")
                self.assertEqual(res["exit_code"], 0)
                self.assertFalse(res["timed_out"])

    def test_run_truncates_excessive_stdout(self) -> None:
        key = "t" * 24
        huge = b"A" * (sb_svc.MAX_KILL_OUTPUT_BYTES + 1024)
        with patch.object(sb_svc, "REMOTE_SANDBOX_API_KEY", key), \
             patch.object(sb_svc, "probe_docker_ready", return_value={"available": True, "reason": "ok"}), \
             patch.object(sb_svc.subprocess, "Popen", return_value=_FakeProc(stdout=huge, returncode=0)), \
             patch.object(sb_svc.subprocess, "run") as mock_rm:
            req = sb_svc.RunRequest(language="python", code="print('A'*100000)", stdin="", timeout=3)
            res = sb_svc.run_code(req, authorization=f"Bearer {key}")
            self.assertIn("truncated", res["stdout"].lower())
            self.assertEqual(res["exit_code"], -1)
            self.assertTrue(mock_rm.called)


if __name__ == "__main__":
    unittest.main()
