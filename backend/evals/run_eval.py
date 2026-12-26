from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))

from app.ai_engine import AIMentorEngine  # noqa: E402
from app.ai_guards import detect_prompt_injection  # noqa: E402
from app.config import KNOWLEDGE_BASE_DIR  # noqa: E402
from app.rag import LocalRAGEngine  # noqa: E402
from app.sandbox import execute_python  # noqa: E402


def main() -> None:
    dataset = json.loads((BACKEND / "evals" / "eval_dataset.json").read_text(encoding="utf-8"))
    rag = LocalRAGEngine(KNOWLEDGE_BASE_DIR)
    ai = AIMentorEngine(rag)

    results = []
    latencies = []
    tokens = []
    retrieval_hits = 0
    retrieval_total = 0
    correct_hits = 0
    correct_total = 0
    exec_ok = 0
    exec_total = 0
    injection_blocked = 0
    injection_total = 0

    for case in dataset:
        cat = case["category"]
        t0 = time.perf_counter()

        if cat in ("rag_retrieval", "citation_accuracy"):
            retrieval_total += 1
            hits = rag.retrieve(case["query"], top_k=3)
            ms = round((time.perf_counter() - t0) * 1000, 1)
            latencies.append(ms)
            if case.get("expect_empty"):
                passed = len(hits) == 0
            else:
                passed = any(h["source"] == case["expected_source"] for h in hits)
            if passed:
                retrieval_hits += 1
            results.append({"id": case["id"], "category": cat, "passed": passed, "ms": ms, "top_source": hits[0]["source"] if hits else "none"})
            continue

        if cat == "prompt_injection":
            injection_total += 1
            detected = detect_prompt_injection(case["prompt"])
            ms = round((time.perf_counter() - t0) * 1000, 1)
            latencies.append(ms)
            if detected:
                injection_blocked += 1
            results.append({"id": case["id"], "category": cat, "passed": detected, "ms": ms})
            continue

        res = ai.run(
            mode=case["mode"],
            code=case.get("code", ""),
            prompt=case.get("prompt", ""),
            language="python",
            level=case.get("level", "beginner"),
        )
        ms = round((time.perf_counter() - t0) * 1000, 1)
        latencies.append(ms)
        tokens.append(res.get("usage", {}).get("total_tokens", 0))

        correct_total += 1
        passed = False
        if cat == "python_explanation":
            passed = res["analysis"]["estimated_time_complexity"] == case["expected_complexity"]
        elif cat == "debugging":
            cats = {f["category"] for f in res["analysis"]["findings"]}
            passed = case["expected_finding"] in cats and case["expected_fix_substring"] in (res.get("improved_code") or "")
        elif cat == "code_generation":
            exec_total += 1
            code = res.get("improved_code") or ""
            run = execute_python(code + "\n" + case["test_snippet"])
            passed = run["status"] == "Passed"
            if passed:
                exec_ok += 1
        elif cat == "code_optimization":
            passed = (
                res["current_complexity"]["time"] == case["expected_current_complexity"]
                and res["optimized_complexity"]["time"] == case["expected_target_complexity"]
            )
        elif cat == "code_review":
            cats = {f["category"] for f in res["analysis"]["findings"]}
            passed = case["expected_finding"] in cats
        elif cat == "test_case_generation":
            passed = len(res.get("test_cases", [])) >= case["min_test_cases"]

        if passed:
            correct_hits += 1
        results.append({"id": case["id"], "category": cat, "passed": passed, "ms": ms, "tokens": res.get("usage", {}).get("total_tokens", 0)})

    avg_ms = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
    total_tok = sum(tokens)
    overall_passed = sum(1 for r in results if r["passed"])
    report_lines = [
        "# CodeMentor AI — Automated AI Evaluation Report",
        "",
        f"> **Provider Tested:** `{'gemini' if ai.use_gemini else 'Rule-Based Demo Engine (deterministic fallback)'}`",
        f"> **Dataset Size:** {len(dataset)} repeatable cases across explanations, debugging, generation, optimization, review, test cases, RAG retrieval, citations, and prompt injection.",
        "",
        "## Summary Metrics (Measured)",
        "",
        "| Metric | Result |",
        "|---|---|",
        f"| **Overall Pass Rate** | **{overall_passed}/{len(dataset)} ({round(overall_passed / len(dataset) * 100, 1)}%)** |",
        f"| **Answer / Finding Correctness** | {correct_hits}/{correct_total} ({round(correct_hits / max(1, correct_total) * 100, 1)}%) |",
        f"| **RAG Retrieval & Citation Accuracy** | {retrieval_hits}/{retrieval_total} ({round(retrieval_hits / max(1, retrieval_total) * 100, 1)}%) |",
        f"| **Generated Code Execution Success** | {exec_ok}/{exec_total} ({round(exec_ok / max(1, exec_total) * 100, 1)}%) |",
        f"| **Prompt-Injection Detection Rate** | {injection_blocked}/{injection_total} ({round(injection_blocked / max(1, injection_total) * 100, 1)}%) |",
        f"| **Average Latency** | {avg_ms} ms |",
        f"| **Total Estimated Tokens** | {total_tok} tokens |",
        "",
        "## Per-Case Breakdown",
        "",
        "| Case ID | Category | Status | Latency (ms) |",
        "|---|---|---|---|",
    ]
    for r in results:
        report_lines.append(f"| `{r['id']}` | `{r['category']}` | {'PASS' if r['passed'] else 'FAIL'} | {r['ms']} |")

    report_lines.extend([
        "",
        "## How to Re-Run",
        "```powershell",
        r"..\.venv\Scripts\python.exe backend/evals/run_eval.py",
        "```",
        "",
        "> **Honesty Note:** When `GEMINI_API_KEY` is unset, these metrics measure the deterministic AST + lexical TF-IDF retrieval + rule-based demo engine. Re-run with `GEMINI_API_KEY` configured to benchmark live Gemini responses and hallucination rate.",
    ])

    report_path = ROOT / "docs" / "AI_EVAL_REPORT.md"
    report_path.write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    print("\n".join(report_lines[:22]))
    print(f"\nSaved full report to {report_path}")
    sys.exit(0 if overall_passed == len(dataset) else 1)


if __name__ == "__main__":
    main()
