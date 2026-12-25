from __future__ import annotations

import ast
import re
from typing import Any, Dict, List


class LoopDepthVisitor(ast.NodeVisitor):
    """Estimates structural loop nesting, recursion, and common Python smells."""

    def __init__(self) -> None:
        self.current_loop_depth = 0
        self.max_loop_depth = 0
        self.functions: List[str] = []
        self.current_func: str | None = None
        self.recursive_funcs: List[str] = []
        self.has_memo = False
        self.findings: List[Dict[str, Any]] = []
        self.uses_dict_or_set = False
        self.uses_deque = False
        self.uses_sort = False
        self.has_binary_mid = False
        self.loop_lines: List[int] = []
        self.in_loop = False

    def visit_FunctionDef(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        self.functions.append(node.name)
        prev = self.current_func
        self.current_func = node.name

        # Check decorators for memoization
        for dec in node.decorator_list:
            dec_str = ast.unparse(dec) if hasattr(ast, "unparse") else ""
            if "cache" in dec_str or "lru_cache" in dec_str:
                self.has_memo = True

        # Mutable default arguments check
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

        # Check early return directly inside a for/while loop (common beginner bug)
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

    def visit_For(self, node: ast.For) -> None:
        self.current_loop_depth += 1
        self.max_loop_depth = max(self.max_loop_depth, self.current_loop_depth)
        self.loop_lines.append(node.lineno)
        was_in_loop = self.in_loop
        self.in_loop = True
        self.generic_visit(node)
        self.in_loop = was_in_loop
        self.current_loop_depth -= 1

    def visit_While(self, node: ast.While) -> None:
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
            if self.current_func and node.func.id == self.current_func:
                if self.current_func not in self.recursive_funcs:
                    self.recursive_funcs.append(self.current_func)
            if node.func.id in {"dict", "set", "Counter", "defaultdict"}:
                self.uses_dict_or_set = True
            if node.func.id == "deque":
                self.uses_deque = True
            if node.func.id == "sorted":
                self.uses_sort = True
        elif isinstance(node.func, ast.Attribute):
            if node.func.attr == "sort":
                self.uses_sort = True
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

            # Time complexity estimate
            if visitor.recursive_funcs and not visitor.has_memo:
                if code.count(f"{visitor.recursive_funcs[0]}(") >= 3:
                    estimated_time = "O(2^n)"
                    findings.append(
                        {
                            "line": _find_line(lines, f"def {visitor.recursive_funcs[0]}"),
                            "severity": "warning",
                            "category": "Unmemoized Branching Recursion",
                            "message": f"`{visitor.recursive_funcs[0]}` appears to make multiple recursive calls without memoization.",
                            "fix": "Cache results with `@functools.lru_cache` or convert to bottom-up Dynamic Programming.",
                        }
                    )
                else:
                    estimated_time = "O(n)"
                estimated_space = "O(n)"
            elif visitor.has_binary_mid and max_loop_depth == 1 and "while" in code:
                estimated_time = "O(log n)"
            elif max_loop_depth >= 3:
                estimated_time = "O(n^3)"
            elif max_loop_depth == 2:
                estimated_time = "O(n^2)"
            elif visitor.uses_sort and max_loop_depth <= 1:
                estimated_time = "O(n log n)"
            elif max_loop_depth == 1:
                estimated_time = "O(n)"

            if visitor.uses_dict_or_set or visitor.uses_deque:
                estimated_space = "O(n)"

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
        # Lightweight heuristic analysis for JS / C++ / Java
        loop_count = len(re.findall(r"\b(for|while)\s*\(", code))
        max_loop_depth = min(loop_count, 3)
        estimated_time = "O(n^2)" if loop_count >= 2 else ("O(n)" if loop_count == 1 else "O(1)")
        estimated_space = "O(n)" if re.search(r"\b(Map|Set|HashMap|unordered_map|vector|dp)\b", code) else "O(1)"
        if "var " in code and "for" in code and "setTimeout" in code:
            findings.append(
                {
                    "line": _find_line(lines, "var "),
                    "severity": "warning",
                    "category": "Async Loop Closure Bug",
                    "message": "`var` is function-scoped, so async callbacks see the final loop value.",
                    "fix": "Replace `var` with block-scoped `let`.",
                }
            )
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
