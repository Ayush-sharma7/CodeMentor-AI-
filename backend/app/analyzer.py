from __future__ import annotations

import ast
import re
from typing import Any, Dict, List


class LoopDepthVisitor(ast.NodeVisitor):
    """Estimates structural loop nesting, recursion, sorting, and common Python patterns."""

    def __init__(self) -> None:
        self.current_loop_depth = 0
        self.max_loop_depth = 0
        self.functions: List[str] = []
        self.current_func: str | None = None
        self.recursive_funcs: List[str] = []
        self.recursive_call_counts: Dict[str, int] = {}
        self.has_memo = False
        self.findings: List[Dict[str, Any]] = []
        self.uses_dict_or_set = False
        self.uses_deque = False
        self.uses_sort = False
        self.sort_in_loop = False
        self.has_binary_mid = False
        self.loop_lines: List[int] = []
        self.for_loop_count = 0
        self.while_loop_count = 0
        self.has_constant_range_loop = False
        self.in_loop = False
        self.external_calls: List[str] = []

    def visit_FunctionDef(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        self.functions.append(node.name)
        prev = self.current_func
        self.current_func = node.name

        for dec in node.decorator_list:
            dec_str = ast.unparse(dec) if hasattr(ast, "unparse") else ""
            if "cache" in dec_str or "lru_cache" in dec_str:
                self.has_memo = True

        for default in list(node.args.defaults) + list(filter(None, node.args.kw_defaults)):
            if isinstance(default, (ast.List, ast.Dict, ast.Set)):
                self.findings.append(
                    {
                        "line": node.lineno,
                        "severity": "warning",
                        "category": "Mutable Default Argument",
                        "message": f"Function `{node.name}` uses a mutable default argument (`[]`, `{{}}`, or `set()`). It is shared across calls!",
                        "fix": "Use `None` as the default value and initialize inside the function body.",
                    }
                )

        for child in node.body:
            if isinstance(child, (ast.For, ast.While)):
                for stmt in child.body:
                    if isinstance(stmt, ast.Return):
                        self.findings.append(
                            {
                                "line": stmt.lineno,
                                "severity": "info",
                                "category": "Early Return Inside Loop",
                                "message": "This `return` executes unconditionally at the end of the first loop iteration. Make sure it's indented properly if you meant to return after the loop.",
                                "fix": "Verify indentation so `return` runs after all iterations unless you intentionally return immediately.",
                            }
                        )

        self.generic_visit(node)
        self.current_func = prev

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self.visit_FunctionDef(node)

    def _is_constant_range(self, iter_node: ast.AST) -> bool:
        if (
            isinstance(iter_node, ast.Call)
            and isinstance(iter_node.func, ast.Name)
            and iter_node.func.id == "range"
            and iter_node.args
        ):
            return all(isinstance(arg, ast.Constant) and isinstance(arg.value, int) for arg in iter_node.args)
        return False

    def visit_For(self, node: ast.For) -> None:
        self.for_loop_count += 1
        if self._is_constant_range(node.iter):
            self.has_constant_range_loop = True
        self.current_loop_depth += 1
        self.max_loop_depth = max(self.max_loop_depth, self.current_loop_depth)
        self.loop_lines.append(node.lineno)
        was_in_loop = self.in_loop
        self.in_loop = True
        self.generic_visit(node)
        self.in_loop = was_in_loop
        self.current_loop_depth -= 1

    def visit_While(self, node: ast.While) -> None:
        self.while_loop_count += 1
        self.current_loop_depth += 1
        self.max_loop_depth = max(self.max_loop_depth, self.current_loop_depth)
        self.loop_lines.append(node.lineno)
        was_in_loop = self.in_loop
        self.in_loop = True
        self.generic_visit(node)
        self.in_loop = was_in_loop
        self.current_loop_depth -= 1

    def _contains_string_expr(self, node: ast.AST) -> bool:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return True
        if isinstance(node, ast.JoinedStr):
            return True
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "str":
            return True
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            return self._contains_string_expr(node.left) or self._contains_string_expr(node.right)
        return False

    def visit_AugAssign(self, node: ast.AugAssign) -> None:
        if self.in_loop and isinstance(node.op, ast.Add) and self._contains_string_expr(node.value):
            self.findings.append(
                {
                    "line": node.lineno,
                    "severity": "warning",
                    "category": "O(n²) String Concatenation",
                    "message": "Concatenating strings with `+=` inside a loop allocates a new string every iteration.",
                    "fix": "Append chunks to a list and call `''.join(parts)` once after the loop.",
                }
            )
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        if isinstance(node.func, ast.Name):
            fname = node.func.id
            if fname in {"eval", "exec"}:
                self.findings.append(
                    {
                        "line": node.lineno,
                        "severity": "error",
                        "category": "Unsafe Dynamic Execution",
                        "message": f"Calling `{fname}()` executes arbitrary code and is a serious security vulnerability.",
                        "fix": "Use safe parsing (e.g., `ast.literal_eval` or explicit conditionals) instead.",
                    }
                )
            if self.current_func and fname == self.current_func:
                if self.current_func not in self.recursive_funcs:
                    self.recursive_funcs.append(self.current_func)
                self.recursive_call_counts[self.current_func] = self.recursive_call_counts.get(self.current_func, 0) + 1
            elif fname not in {
                "len", "range", "print", "enumerate", "zip", "min", "max", "sum", "abs", "int",
                "str", "float", "bool", "list", "dict", "set", "tuple", "sorted", "reversed",
                "append", "Counter", "defaultdict", "deque", "any", "all", "isinstance", "type",
            } and fname not in self.functions:
                if fname not in self.external_calls:
                    self.external_calls.append(fname)

            if fname in {"dict", "set", "Counter", "defaultdict"}:
                self.uses_dict_or_set = True
            if fname == "deque":
                self.uses_deque = True
            if fname == "sorted":
                self.uses_sort = True
                if self.in_loop:
                    self.sort_in_loop = True
        elif isinstance(node.func, ast.Attribute):
            if node.func.attr == "sort":
                self.uses_sort = True
                if self.in_loop:
                    self.sort_in_loop = True
            if node.func.attr == "pop" and node.args:
                if isinstance(node.args[0], ast.Constant) and node.args[0].value == 0:
                    self.findings.append(
                        {
                            "line": node.lineno,
                            "severity": "warning",
                            "category": "O(n) list.pop(0)",
                            "message": "Calling `list.pop(0)` shifts every remaining element in memory (O(n)).",
                            "fix": "Use `collections.deque` and call `popleft()` for O(1) queue operations.",
                        }
                    )
        self.generic_visit(node)

    def visit_Dict(self, node: ast.Dict) -> None:
        self.uses_dict_or_set = True
        self.generic_visit(node)

    def visit_Set(self, node: ast.Set) -> None:
        self.uses_dict_or_set = True
        self.generic_visit(node)

    def visit_BinOp(self, node: ast.BinOp) -> None:
        if isinstance(node.op, ast.FloorDiv) and isinstance(node.right, ast.Constant) and node.right.value == 2:
            self.has_binary_mid = True
        if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)):
            if isinstance(node.right, ast.Constant) and node.right.value == 0:
                self.findings.append(
                    {
                        "line": node.lineno,
                        "severity": "error",
                        "category": "Division by Zero",
                        "message": "Literal division by zero will raise `ZeroDivisionError` at runtime.",
                        "fix": "Guard against zero divisors before dividing.",
                    }
                )
        self.generic_visit(node)

    def visit_ExceptHandler(self, node: ast.ExceptHandler) -> None:
        if node.type is None:
            self.findings.append(
                {
                    "line": node.lineno,
                    "severity": "warning",
                    "category": "Bare Except Clause",
                    "message": "A bare `except:` catches every exception (including typos and interrupts) and hides real bugs.",
                    "fix": "Catch specific exceptions like `except ValueError:` or `except KeyError:`.",
                }
            )
        self.generic_visit(node)

    def visit_Compare(self, node: ast.Compare) -> None:
        for op, comp in zip(node.ops, node.comparators, strict=False):
            if isinstance(op, (ast.Eq, ast.NotEq)) and isinstance(comp, ast.Constant) and comp.value is None:
                self.findings.append(
                    {
                        "line": node.lineno,
                        "severity": "info",
                        "category": "None Comparison Style (PEP 8)",
                        "message": "Use `is None` or `is not None` instead of `== None` / `!= None`.",
                        "fix": "Replace `== None` with `is None` (or `!= None` with `is not None`).",
                    }
                )
        self.generic_visit(node)


def _explain_python_line(line: str, line_no: int) -> Dict[str, Any]:
    stripped = line.strip()
    if not stripped:
        return {"line": line_no, "code": line, "explanation": "Blank line for visual readability."}
    if stripped.startswith("#"):
        return {"line": line_no, "code": line, "explanation": f"Comment documenting intent: {stripped.lstrip('#').strip()}"}
    if stripped.startswith(("import ", "from ")):
        return {"line": line_no, "code": line, "explanation": "Imports external modules or utilities needed by the algorithm."}
    if stripped.startswith("def "):
        name_match = re.match(r"def\s+(\w+)\((.*?)\)", stripped)
        if name_match:
            return {
                "line": line_no,
                "code": line,
                "explanation": f"Defines function `{name_match.group(1)}` taking parameters `({name_match.group(2)})`.",
            }
    if stripped.startswith("class "):
        return {"line": line_no, "code": line, "explanation": "Defines a class/data structure blueprint."}
    if stripped.startswith("for "):
        return {"line": line_no, "code": line, "explanation": f"Starts a `for` loop iterating through elements: `{stripped}`."}
    if stripped.startswith("while "):
        return {"line": line_no, "code": line, "explanation": f"Repeats the block as long as the condition holds: `{stripped[6:].rstrip(':')}`."}
    if stripped.startswith("if "):
        return {"line": line_no, "code": line, "explanation": f"Branches when condition `{stripped[3:].rstrip(':')}` is true."}
    if stripped.startswith("elif "):
        return {"line": line_no, "code": line, "explanation": f"Checks fallback condition `{stripped[5:].rstrip(':')}`."}
    if stripped.startswith("else:"):
        return {"line": line_no, "code": line, "explanation": "Runs when all preceding `if`/`elif` conditions are false."}
    if stripped.startswith("return"):
        val = stripped[6:].strip() or "None"
        return {"line": line_no, "code": line, "explanation": f"Exits the function and returns `{val}` to the caller."}
    if re.search(r"\bprint\(", stripped):
        return {"line": line_no, "code": line, "explanation": "Outputs result/state to standard output for inspection."}
    if re.match(r"^[a-zA-Z_][\w,\s]*\s*=\s*", stripped):
        return {"line": line_no, "code": line, "explanation": f"Assigns/updates state variable(s): `{stripped}`."}
    return {"line": line_no, "code": line, "explanation": f"Executes statement `{stripped}`."}


def analyze_code(code: str, language: str = "python") -> Dict[str, Any]:
    lines = code.splitlines()
    non_empty_lines = [line for line in lines if line.strip() and not line.strip().startswith("#")]
    line_explanations = [_explain_python_line(line, i + 1) for i, line in enumerate(lines) if line.strip()]

    findings: List[Dict[str, Any]] = []
    syntax_error: Dict[str, Any] | None = None
    estimated_time = "O(1)"
    estimated_space = "O(1)"
    complexity_confidence = "medium"
    complexity_uncertain = False
    complexity_explanation = "Estimate derived from static AST pattern heuristics (not a formal mathematical proof)."
    complexity_assumptions: List[str] = ["Input size is denoted by n."]
    detected_patterns: List[str] = []
    detected_topics: List[str] = []
    functions: List[str] = []
    recursive_funcs: List[str] = []
    max_loop_depth = 0

    if language.lower() == "python":
        try:
            tree = ast.parse(code)
            visitor = LoopDepthVisitor()
            visitor.visit(tree)
            findings.extend(visitor.findings)
            functions = visitor.functions
            recursive_funcs = visitor.recursive_funcs
            max_loop_depth = visitor.max_loop_depth

            # Heuristic regex checks for subtle beginner bugs
            if re.search(r"range\(\s*len\([^)]+\)\s*\+\s*1\s*\)", code):
                findings.append(
                    {
                        "line": _find_line(lines, "len("),
                        "severity": "error",
                        "category": "Off-by-One Loop Bound",
                        "message": "`range(len(arr) + 1)` iterates past the last valid index `len(arr) - 1`, risking `IndexError`.",
                        "fix": "Use `range(len(arr))` instead.",
                    }
                )
            if re.search(r"\[\s*\[.*\]\s*\*\s*\w+\s*\]\s*\*\s*\w+|\[\s*\[0\]\s*\*\s*\w+\s*\]\s*\*\s*\w+", code):
                findings.append(
                    {
                        "line": _find_line(lines, "*"),
                        "severity": "warning",
                        "category": "2D List Aliasing Bug",
                        "message": "Multiplying a nested list (`[[0]*m]*n`) shares references to the same inner row!",
                        "fix": "Use `[[0]*m for _ in range(n)]` so every row is independent.",
                    }
                )
            if "while" in code and "left" in code and "right" in code and "mid" in code:
                bad_left = bool(re.search(r"\bleft\s*=\s*mid\b(?!\s*\+\s*1)", code))
                bad_right = bool(re.search(r"\bright\s*=\s*mid\b(?!\s*-\s*1)", code))
                if (bad_left or bad_right) and re.search(r"while\s+left\s*<=\s*right", code):
                    findings.append(
                        {
                            "line": _find_line(lines, "left = mid") if bad_left else _find_line(lines, "right = mid"),
                            "severity": "error",
                            "category": "Binary Search Infinite Loop",
                            "message": "Updating `left = mid` or `right = mid` without `+1`/`-1` can loop forever when `left <= right`.",
                            "fix": "Update `left = mid + 1` and `right = mid - 1` when using `while left <= right:`.",
                        }
                    )

            # Time complexity estimate with honest explanation & confidence
            if visitor.recursive_funcs:
                detected_patterns.append("recursion")
                if visitor.has_memo:
                    detected_patterns.append("memoization")
                rec_name = visitor.recursive_funcs[0]
                rec_calls = visitor.recursive_call_counts.get(rec_name, 1)
                if not visitor.has_memo and rec_calls >= 2:
                    estimated_time = "O(2^n)"
                    complexity_confidence = "low"
                    complexity_uncertain = True
                    complexity_explanation = (
                        f"Estimated exponential time because `{rec_name}` makes {rec_calls} self-recursive calls without memoization."
                    )
                    complexity_assumptions.append("Assumes subproblems are not halved or cached; exact branching factor depends on recursion depth.")
                    findings.append(
                        {
                            "line": _find_line(lines, f"def {rec_name}"),
                            "severity": "warning",
                            "category": "Unmemoized Branching Recursion",
                            "message": f"`{rec_name}` appears to make multiple recursive calls without memoization.",
                            "fix": "Cache results with `@functools.lru_cache` or convert to bottom-up Dynamic Programming.",
                        }
                    )
                else:
                    estimated_time = "O(n)"
                    complexity_confidence = "low"
                    complexity_uncertain = True
                    complexity_explanation = (
                        f"Estimated linear recursive complexity for `{rec_name}`"
                        + (" with memoization/caching detected." if visitor.has_memo else " based on single recursive call per frame.")
                    )
                    complexity_assumptions.append("Assumes each recursive step shrinks the problem by a constant amount rather than dividing it.")
                estimated_space = "O(n)"
                complexity_assumptions.append("Recursion call stack grows linearly with recursion depth.")
            elif visitor.has_binary_mid and max_loop_depth == 1 and visitor.while_loop_count >= 1:
                detected_patterns.append("binary_halving")
                estimated_time = "O(log n)"
                complexity_confidence = "medium"
                complexity_explanation = (
                    "Detected a `while` loop computing a midpoint with `// 2`, which typically indicates binary-search halving."
                )
                complexity_assumptions.append("Assumes the search interval actually halves on every iteration and never stalls.")
            elif visitor.sort_in_loop:
                detected_patterns.extend(["sorting", "sort_in_loop"])
                estimated_time = "O(n^2 log n)"
                complexity_confidence = "low"
                complexity_uncertain = True
                complexity_explanation = (
                    "Detected `sort()`/`sorted()` called inside a loop. If the outer loop scales with n and inner data scales with n, work grows as O(n² log n)."
                )
                complexity_assumptions.append("Assumes both outer loop iterations and sorted collection size scale with n.")
            elif max_loop_depth >= 3:
                detected_patterns.append("nested_loops_3plus")
                estimated_time = "O(n^3)"
                complexity_confidence = "low" if visitor.has_constant_range_loop else "medium"
                complexity_uncertain = True
                complexity_explanation = (
                    f"Detected loop nesting depth of {max_loop_depth} (lines {visitor.loop_lines[:4]}), suggesting cubic growth if every loop scales with n."
                )
                complexity_assumptions.append("Assumes each nested loop executes O(n) times; constant-bounded loops lower actual complexity.")
            elif max_loop_depth == 2:
                detected_patterns.append("nested_loops_2")
                estimated_time = "O(n^2)"
                complexity_confidence = "low" if visitor.has_constant_range_loop else "medium"
                complexity_uncertain = bool(visitor.has_constant_range_loop or visitor.while_loop_count > 0)
                complexity_explanation = (
                    f"Detected 2 levels of nested loops (lines {visitor.loop_lines[:3]}), commonly O(n²) when both depend on input size n."
                )
                complexity_assumptions.append("Assumes inner and outer loops both scale with n (not fixed constant bounds or two-pointer shrinkage).")
            elif visitor.uses_sort and max_loop_depth <= 1:
                detected_patterns.append("sorting")
                estimated_time = "O(n log n)"
                complexity_confidence = "medium"
                complexity_explanation = (
                    "Detected Python's Timsort (`sorted()` / `.sort()`), which runs in O(n log n) worst-case time."
                )
                complexity_assumptions.append("Assumes sorting dominates any separate linear loop and comparisons are O(1).")
            elif max_loop_depth == 1:
                detected_patterns.append("single_loop")
                estimated_time = "O(n)"
                if visitor.has_constant_range_loop and visitor.while_loop_count == 0:
                    complexity_uncertain = True
                    complexity_confidence = "low"
                    complexity_explanation = (
                        "Detected a single loop with a constant `range(...)` bound — actual runtime may be O(1) if the bound does not depend on input size."
                    )
                elif visitor.while_loop_count > 0:
                    complexity_uncertain = True
                    complexity_confidence = "low"
                    detected_patterns.append("while_loop_unbounded")
                    complexity_explanation = (
                        "Detected a single `while` loop without an obvious binary halving pattern; estimated as O(n)."
                    )
                    complexity_assumptions.append("Assumes the `while` loop advances toward termination in O(n) steps.")
                else:
                    complexity_confidence = "medium"
                    complexity_explanation = (
                        f"Detected a single loop (line {visitor.loop_lines[0]}), suggesting linear growth with the iterable length."
                    )
                    complexity_assumptions.append("Assumes operations inside the loop run in O(1) average time.")
            else:
                detected_patterns.append("constant_statements")
                estimated_time = "O(1)"
                complexity_confidence = "high" if not visitor.external_calls else "low"
                complexity_uncertain = bool(visitor.external_calls)
                complexity_explanation = (
                    "No loops, recursion, or sorting calls were found in the AST."
                    if not visitor.external_calls
                    else f"No loops or recursion found directly, but external/helper call(s) ({', '.join(visitor.external_calls[:3])}) could have non-constant cost."
                )

            if visitor.uses_dict_or_set or visitor.uses_deque:
                detected_patterns.append("hashmap_or_set" if visitor.uses_dict_or_set else "deque")
                estimated_space = "O(n)"
                complexity_assumptions.append("Auxiliary space accounts for dict/set/deque allocations that may grow with input size.")

            if visitor.external_calls and estimated_time != "O(1)":
                complexity_uncertain = True
                complexity_assumptions.append(
                    f"Assumes unanalyzed call(s) ({', '.join(visitor.external_calls[:3])}) do not add higher-order hidden complexity."
                )

            # Detect DSA topics for RAG routing
            lower = code.lower()
            if visitor.uses_dict_or_set or "seen" in lower or "freq" in lower or "counter" in lower:
                detected_topics.append("HashMap")
            if "left" in lower and "right" in lower:
                detected_topics.append("Two Pointers" if "mid" not in lower else "Arrays")
            if "window" in lower or "max_sum" in lower or ("left" in lower and "r " in lower):
                detected_topics.append("Sliding Window")
            if "dp" in lower or "memo" in lower or "lru_cache" in lower:
                detected_topics.append("Dynamic Programming")
            if "root" in lower or ".left" in lower or ".right" in lower:
                detected_topics.append("Trees")
            if "graph" in lower or "adj" in lower or "visited" in lower or "bfs" in lower:
                detected_topics.append("Graphs")
            if "stack" in lower or "queue" in lower or "deque" in lower:
                detected_topics.append("Stack and Queue")
            if "head" in lower and ".next" in lower:
                detected_topics.append("Linked Lists")
            if not detected_topics:
                detected_topics.append("Arrays")

        except SyntaxError as exc:
            syntax_error = {
                "line": exc.lineno or 1,
                "offset": exc.offset or 0,
                "message": exc.msg,
                "text": (exc.text or "").strip(),
            }
            estimated_time = "Unknown"
            estimated_space = "Unknown"
            complexity_confidence = "low"
            complexity_uncertain = True
            complexity_explanation = "Cannot estimate complexity reliably until the Python SyntaxError is fixed."
            findings.append(
                {
                    "line": exc.lineno or 1,
                    "severity": "error",
                    "category": "SyntaxError",
                    "message": f"Syntax error on line {exc.lineno}: {exc.msg}.",
                    "fix": "Check missing colons `:`, unmatched parentheses/brackets, quotes, or indentation.",
                }
            )
            detected_topics = ["Debugging"]
    else:
        loop_count = len(re.findall(r"\b(for|while)\s*\(", code))
        max_loop_depth = min(loop_count, 3)
        estimated_time = "O(n^2)" if loop_count >= 2 else ("O(n)" if loop_count == 1 else "O(1)")
        estimated_space = "O(n)" if re.search(r"\b(Map|Set|HashMap|unordered_map|vector|dp)\b", code) else "O(1)"
        complexity_confidence = "low"
        complexity_uncertain = True
        complexity_explanation = "Regex-only rough estimate (full AST analysis is only available for Python)."
        detected_topics = ["Arrays"]

    return {
        "language": language,
        "line_count": len(lines),
        "code_lines": len(non_empty_lines),
        "functions": functions,
        "recursive_functions": recursive_funcs,
        "max_loop_depth": max_loop_depth,
        "estimated_time_complexity": estimated_time,
        "estimated_space_complexity": estimated_space,
        "complexity_confidence": complexity_confidence,
        "complexity_uncertain": complexity_uncertain,
        "complexity_explanation": complexity_explanation,
        "complexity_assumptions": complexity_assumptions,
        "detected_patterns": detected_patterns,
        "detected_topics": detected_topics,
        "syntax_error": syntax_error,
        "findings": findings,
        "line_explanations": line_explanations,
    }


def _find_line(lines: List[str], token: str) -> int:
    for i, line in enumerate(lines, start=1):
        if token in line:
            return i
    return 1
