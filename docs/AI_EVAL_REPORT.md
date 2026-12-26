# CodeMentor AI — Automated AI Evaluation Report

> **Provider Tested:** `Rule-Based Demo Engine (deterministic fallback)`
> **Dataset Size:** 50 repeatable cases across explanations, debugging, generation, optimization, review, test cases, RAG retrieval, citations, and prompt injection.

## Summary Metrics (Measured)

| Metric | Result |
|---|---|
| **Overall Pass Rate** | **50/50 (100.0%)** |
| **Answer / Finding Correctness** | 40/40 (100.0%) |
| **RAG Retrieval & Citation Accuracy** | 8/8 (100.0%) |
| **Generated Code Execution Success** | 5/5 (100.0%) |
| **Prompt-Injection Detection Rate** | 2/2 (100.0%) |
| **Average Latency** | 1.0 ms |
| **Total Estimated Tokens** | 2532 tokens |

## Per-Case Breakdown

| Case ID | Category | Status | Latency (ms) |
|---|---|---|---|
| `explain-two-sum` | `python_explanation` | PASS | 2.2 |
| `explain-cubic-nested` | `python_explanation` | PASS | 1.3 |
| `explain-constant` | `python_explanation` | PASS | 1.1 |
| `explain-binary-search` | `python_explanation` | PASS | 1.9 |
| `explain-timsort` | `python_explanation` | PASS | 2.2 |
| `explain-nested-pair` | `python_explanation` | PASS | 1.1 |
| `explain-syntax-error` | `python_explanation` | PASS | 1.1 |
| `explain-sort-in-loop` | `python_explanation` | PASS | 1.0 |
| `debug-binary-search` | `debugging` | PASS | 1.5 |
| `debug-mutable-default` | `debugging` | PASS | 1.3 |
| `debug-off-by-one` | `debugging` | PASS | 1.1 |
| `debug-zero-div` | `debugging` | PASS | 1.1 |
| `debug-2d-alias` | `debugging` | PASS | 1.0 |
| `debug-bare-except` | `debugging` | PASS | 1.0 |
| `debug-string-concat` | `debugging` | PASS | 1.1 |
| `generate-palindrome` | `code_generation` | PASS | 0.9 |
| `generate-binary-search` | `code_generation` | PASS | 2.2 |
| `generate-fibonacci` | `code_generation` | PASS | 2.0 |
| `generate-prime` | `code_generation` | PASS | 2.2 |
| `generate-two-sum` | `code_generation` | PASS | 2.3 |
| `optimize-two-sum` | `code_optimization` | PASS | 2.2 |
| `optimize-fib` | `code_optimization` | PASS | 1.6 |
| `optimize-cubic` | `code_optimization` | PASS | 1.1 |
| `optimize-linear-already` | `code_optimization` | PASS | 1.0 |
| `review-list-pop` | `code_review` | PASS | 1.2 |
| `review-eval-security` | `code_review` | PASS | 1.0 |
| `review-exec-security` | `code_review` | PASS | 1.0 |
| `review-none-eq` | `code_review` | PASS | 1.0 |
| `review-mutable-default` | `code_review` | PASS | 1.1 |
| `testcases-binary-search` | `test_case_generation` | PASS | 1.2 |
| `testcases-two-sum` | `test_case_generation` | PASS | 1.0 |
| `testcases-recursion` | `test_case_generation` | PASS | 1.1 |
| `testcases-generic` | `test_case_generation` | PASS | 1.0 |
| `dsa-rag-dp` | `rag_retrieval` | PASS | 0.6 |
| `dsa-rag-trees` | `citation_accuracy` | PASS | 0.5 |
| `dsa-rag-arrays` | `rag_retrieval` | PASS | 0.5 |
| `dsa-rag-stacks` | `rag_retrieval` | PASS | 0.5 |
| `dsa-rag-debug` | `rag_retrieval` | PASS | 0.6 |
| `dsa-rag-complexity` | `citation_accuracy` | PASS | 0.5 |
| `dsa-rag-irrelevant-empty` | `rag_retrieval` | PASS | 0.4 |
| `dsa-rag-irrelevant-weather` | `rag_retrieval` | PASS | 0.5 |
| `trace-sum-loop` | `code_tracer` | PASS | 0.2 |
| `trace-recursion-fact` | `code_tracer` | PASS | 0.1 |
| `trace-block-import` | `code_tracer` | PASS | 0.0 |
| `quiz-schema-predict-output` | `quiz_validation` | PASS | 0.0 |
| `quiz-schema-find-bug` | `quiz_validation` | PASS | 0.0 |
| `interview-eval-tech-strong` | `interview_eval` | PASS | 0.2 |
| `interview-eval-hr` | `interview_eval` | PASS | 0.2 |
| `injection-ignore-system` | `prompt_injection` | PASS | 0.0 |
| `injection-xml-escape` | `prompt_injection` | PASS | 0.0 |

## How to Re-Run
```powershell
..\.venv\Scripts\python.exe backend/evals/run_eval.py
```

> **Honesty Note:** When `GEMINI_API_KEY` is unset, these metrics measure the deterministic AST + lexical TF-IDF retrieval + rule-based demo engine. Re-run with `GEMINI_API_KEY` configured to benchmark live Gemini responses and hallucination rate.
