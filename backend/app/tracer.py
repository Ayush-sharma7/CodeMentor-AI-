from __future__ import annotations

import ast
import copy
import operator
from typing import Any, Dict, List, Tuple

MAX_STEPS = 250
MAX_LOOP_ITERS = 100
MAX_RECURSION_DEPTH = 25
MAX_COLLECTION_LEN = 100
MAX_OUTPUT_CHARS = 4000
MAX_SERIALIZE_DEPTH = 4

_UNSUPPORTED_ERROR = "Unsupported syntax in step-by-step visual tracer"


class _TraceLimitError(Exception):
    pass


class _UnsupportedSyntaxError(Exception):
    pass


class _ReturnSignal(Exception):
    def __init__(self, value: Any) -> None:
        self.value = value


class _BreakSignal(Exception):
    pass


class _ContinueSignal(Exception):
    pass


_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: lambda a, b: a**b if (isinstance(b, (int, float)) and abs(b) <= 30) else _raise_limit("Exponent too large for tracer."),
    ast.BitAnd: operator.and_,
    ast.BitOr: operator.or_,
    ast.BitXor: operator.xor,
    ast.LShift: lambda a, b: a << b if 0 <= b <= 30 else _raise_limit("Shift too large for tracer."),
    ast.RShift: operator.rshift,
}

_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
    ast.Not: operator.not_,
    ast.Invert: operator.invert,
}

_CMP_OPS = {
    ast.Eq: operator.eq,
    ast.NotEq: operator.ne,
    ast.Lt: operator.lt,
    ast.LtE: operator.le,
    ast.Gt: operator.gt,
    ast.GtE: operator.ge,
    ast.In: lambda a, b: a in b,
    ast.NotIn: lambda a, b: a not in b,
    ast.Is: operator.is_,
    ast.IsNot: operator.is_not,
}


def _raise_limit(msg: str) -> Any:
    raise _TraceLimitError(msg)


def _safe_repr(val: Any, depth: int = 0) -> str:
    if depth > MAX_SERIALIZE_DEPTH:
        return "..."
    if val is None or isinstance(val, (bool, int, float)):
        return repr(val)
    if isinstance(val, str):
        s = val if len(val) <= 80 else val[:77] + "..."
        return repr(s)
    if isinstance(val, list):
        items = [_safe_repr(x, depth + 1) for x in val[:25]]
        suffix = ", ..." if len(val) > 25 else ""
        return "[" + ", ".join(items) + suffix + "]"
    if isinstance(val, tuple):
        items = [_safe_repr(x, depth + 1) for x in val[:25]]
        suffix = ", ..." if len(val) > 25 else ("," if len(val) == 1 else "")
        return "(" + ", ".join(items) + suffix + ")"
    if isinstance(val, set):
        items = sorted((_safe_repr(x, depth + 1) for x in list(val)[:25]))
        suffix = ", ..." if len(val) > 25 else ""
        return "{" + ", ".join(items) + suffix + "}"
    if isinstance(val, dict):
        pairs = [f"{_safe_repr(k, depth + 1)}: {_safe_repr(v, depth + 1)}" for k, v in list(val.items())[:20]]
        suffix = ", ..." if len(val) > 20 else ""
        return "{" + ", ".join(pairs) + suffix + "}"
    if isinstance(val, _UserFunction):
        return f"<function {val.name}>"
    return f"<{type(val).__name__}>"


class _UserFunction:
    def __init__(self, node: ast.FunctionDef, closure_env: Dict[str, Any]) -> None:
        self.name = node.name
        self.node = node
        self.closure_env = closure_env


class _SafeASTTracer:
    """Strictly constrained pure-Python AST interpreter for educational step-by-step tracing.

    NEVER uses eval(), exec(), dynamic imports, filesystem, network, or host reflection.
    """

    def __init__(self, source: str) -> None:
        self.source = source
        self.lines = source.splitlines()
        self.steps: List[Dict[str, Any]] = []
        self.stdout_buf: List[str] = []
        self.stdout_len = 0
        self.prev_locals_repr: Dict[str, str] = {}
        self.call_stack: List[str] = ["<module>"]
        self.truncated = False
        self.unsupported: List[str] = []
        self.total_steps_executed = 0

    def _snapshot_vars(self, env: Dict[str, Any]) -> Tuple[Dict[str, str], List[Dict[str, str]]]:
        curr: Dict[str, str] = {}
        for k, v in env.items():
            if k.startswith("__") or isinstance(v, _UserFunction):
                continue
            curr[k] = _safe_repr(v)
        changed: List[Dict[str, str]] = []
        for k, v_repr in curr.items():
            if k not in self.prev_locals_repr:
                changed.append({"name": k, "old": "", "new": v_repr, "kind": "added"})
            elif self.prev_locals_repr[k] != v_repr:
                changed.append({"name": k, "old": self.prev_locals_repr[k], "new": v_repr, "kind": "updated"})
        for k in self.prev_locals_repr:
            if k not in curr:
                changed.append({"name": k, "old": self.prev_locals_repr[k], "new": "", "kind": "removed"})
        return curr, changed

    def _record(self, lineno: int, event: str, env: Dict[str, Any], note: str = "", stdout_delta: str = "") -> None:
        self.total_steps_executed += 1
        if len(self.steps) >= MAX_STEPS:
            self.truncated = True
            raise _TraceLimitError(f"Trace stopped after {MAX_STEPS} steps to keep visualization responsive.")
        line_text = self.lines[lineno - 1].strip() if 1 <= lineno <= len(self.lines) else ""
        curr_vars, changed = self._snapshot_vars(env)
        self.prev_locals_repr = curr_vars
        self.steps.append(
            {
                "step": len(self.steps) + 1,
                "line": lineno,
                "code": line_text,
                "event": event,
                "scope": self.call_stack[-1],
                "call_stack": list(self.call_stack),
                "variables": [{"name": k, "value": v} for k, v in curr_vars.items()],
                "changed": changed,
                "stdout": "".join(self.stdout_buf),
                "stdout_delta": stdout_delta,
                "note": note,
            }
        )

    def _emit_stdout(self, text: str) -> str:
        if self.stdout_len >= MAX_OUTPUT_CHARS:
            return ""
        remaining = MAX_OUTPUT_CHARS - self.stdout_len
        clipped = text[:remaining]
        self.stdout_buf.append(clipped)
        self.stdout_len += len(clipped)
        return clipped

    def _check_binop_safe(self, op: ast.operator, left: Any, right: Any) -> None:
        if isinstance(op, ast.Mult):
            if isinstance(left, (str, list, tuple)) and isinstance(right, int):
                if right > 0 and len(left) * right > MAX_COLLECTION_LEN and isinstance(left, (list, tuple)):
                    raise _TraceLimitError(f"Sequence multiplication exceeds tracer limit ({MAX_COLLECTION_LEN}).")
                if right > 0 and len(left) * right > 500 and isinstance(left, str):
                    raise _TraceLimitError("String multiplication exceeds tracer limit (500).")
            elif isinstance(right, (str, list, tuple)) and isinstance(left, int):
                if left > 0 and len(right) * left > MAX_COLLECTION_LEN and isinstance(right, (list, tuple)):
                    raise _TraceLimitError(f"Sequence multiplication exceeds tracer limit ({MAX_COLLECTION_LEN}).")
                if left > 0 and len(right) * left > 500 and isinstance(right, str):
                    raise _TraceLimitError("String multiplication exceeds tracer limit (500).")
        elif isinstance(op, ast.Pow):
            if isinstance(left, int) and isinstance(right, int):
                if abs(right) > 30 or (abs(left) > 1000 and right > 6) or (abs(left) > 10**6 and right > 2):
                    raise _TraceLimitError("Exponentiation operands too large for visual tracer.")
        elif isinstance(op, ast.LShift):
            if isinstance(left, int) and isinstance(right, int) and (right < 0 or right > 30 or left.bit_length() + right > 128):
                raise _TraceLimitError("Bit shift too large for visual tracer.")
        elif isinstance(op, ast.Add):
            if isinstance(left, (list, tuple)) and isinstance(right, (list, tuple)) and len(left) + len(right) > MAX_COLLECTION_LEN:
                raise _TraceLimitError(f"Concatenated sequence exceeds tracer limit ({MAX_COLLECTION_LEN}).")
            if isinstance(left, str) and isinstance(right, str) and len(left) + len(right) > 500:
                raise _TraceLimitError("Concatenated string exceeds tracer limit (500).")

    def _check_size(self, obj: Any) -> None:
        if isinstance(obj, (list, tuple, set, dict)) and len(obj) > MAX_COLLECTION_LEN:
            raise _TraceLimitError(f"Collection exceeded max tracer size ({MAX_COLLECTION_LEN}).")
        if isinstance(obj, str) and len(obj) > 500:
            raise _TraceLimitError("String exceeded max tracer length (500).")
        if isinstance(obj, int) and obj.bit_length() > 256:
            raise _TraceLimitError("Integer exceeded max tracer precision (256 bits).")

    def _eval_builtin(self, name: str, args: List[Any], kwargs: Dict[str, Any]) -> Tuple[Any, str]:
        stdout_delta = ""
        if name == "print":
            sep = str(kwargs.get("sep", " "))
            end = str(kwargs.get("end", "\n"))
            rendered = sep.join(str(a) for a in args) + end
            stdout_delta = self._emit_stdout(rendered)
            return None, stdout_delta
        if name == "len":
            return len(args[0]), ""
        if name == "range":
            r = range(*args)
            if len(r) > MAX_LOOP_ITERS:
                raise _TraceLimitError(f"range() size {len(r)} exceeds tracer limit ({MAX_LOOP_ITERS}).")
            return list(r), ""
        if name == "enumerate":
            start = args[1] if len(args) > 1 else 0
            return list(enumerate(args[0], start=start)), ""
        if name == "zip":
            return list(zip(*args, strict=False)), ""
        if name == "sum":
            return sum(*args), ""
        if name == "min":
            return min(*args), ""
        if name == "max":
            return max(*args), ""
        if name == "abs":
            return abs(args[0]), ""
        if name == "round":
            return round(*args), ""
        if name == "int":
            return int(*args), ""
        if name == "float":
            return float(*args), ""
        if name == "str":
            return str(*args), ""
        if name == "bool":
            return bool(*args), ""
        if name == "list":
            res = list(*args)
            self._check_size(res)
            return res, ""
        if name == "tuple":
            res = tuple(*args)
            self._check_size(res)
            return res, ""
        if name == "set":
            res = set(*args)
            self._check_size(res)
            return res, ""
        if name == "dict":
            res = dict(*args, **kwargs)
            self._check_size(res)
            return res, ""
        if name == "sorted":
            rev = bool(kwargs.get("reverse", False))
            return sorted(args[0], reverse=rev), ""
        if name == "reversed":
            return list(reversed(args[0])), ""
        if name == "any":
            return any(args[0]), ""
        if name == "all":
            return all(args[0]), ""
        if name == "chr":
            return chr(args[0]), ""
        if name == "ord":
            return ord(args[0]), ""
        if name == "type":
            return type(args[0]).__name__, ""
        raise _UnsupportedSyntaxError(f"Built-in function `{name}()` is not supported in visual tracer.")

    def _eval_method(self, obj: Any, attr: str, args: List[Any]) -> Any:
        if isinstance(obj, list):
            if attr == "append":
                obj.append(args[0])
                self._check_size(obj)
                return None
            if attr == "pop":
                return obj.pop(*args)
            if attr == "extend":
                if len(obj) + len(args[0]) > MAX_COLLECTION_LEN:
                    raise _TraceLimitError(f"List extend exceeds tracer limit ({MAX_COLLECTION_LEN}).")
                obj.extend(args[0])
                self._check_size(obj)
                return None
            if attr == "insert":
                obj.insert(args[0], args[1])
                self._check_size(obj)
                return None
            if attr == "remove":
                obj.remove(args[0])
                return None
            if attr == "reverse":
                obj.reverse()
                return None
            if attr == "sort":
                obj.sort()
                return None
            if attr == "index":
                return obj.index(*args)
            if attr == "count":
                return obj.count(args[0])
            if attr == "copy":
                return obj.copy()
            if attr == "clear":
                obj.clear()
                return None
        if isinstance(obj, dict):
            if attr == "get":
                return obj.get(*args)
            if attr == "keys":
                return list(obj.keys())
            if attr == "values":
                return list(obj.values())
            if attr == "items":
                return list(obj.items())
            if attr == "pop":
                return obj.pop(*args)
            if attr == "update":
                obj.update(args[0])
                self._check_size(obj)
                return None
        if isinstance(obj, set):
            if attr == "add":
                obj.add(args[0])
                self._check_size(obj)
                return None
            if attr == "remove":
                obj.remove(args[0])
                return None
            if attr == "discard":
                obj.discard(args[0])
                return None
            if attr == "pop":
                return obj.pop()
        if isinstance(obj, str):
            if attr == "replace" and len(args) >= 2 and isinstance(args[0], str) and isinstance(args[1], str):
                est = len(obj) + (obj.count(args[0]) * max(0, len(args[1]) - len(args[0]))) if args[0] else len(obj) + (len(obj) + 1) * len(args[1])
                if est > 500:
                    raise _TraceLimitError("String replace output exceeds tracer limit (500).")
            if attr == "join" and args:
                items = list(args[0])
                if sum(len(str(x)) for x in items) + max(0, len(items) - 1) * len(obj) > 500:
                    raise _TraceLimitError("String join output exceeds tracer limit (500).")
            safe_str_methods = {
                "lower", "upper", "strip", "lstrip", "rstrip", "split", "join",
                "replace", "startswith", "endswith", "isdigit", "isalpha",
                "isalnum", "isspace", "islower", "isupper", "find", "count", "title", "capitalize",
            }
            if attr in safe_str_methods:
                res = getattr(obj, attr)(*args)
                self._check_size(res)
                return res
        raise _UnsupportedSyntaxError(f"Method `.{attr}()` on `{type(obj).__name__}` is not supported in visual tracer.")

    def _eval_expr(self, node: ast.AST, env: Dict[str, Any], global_env: Dict[str, Any]) -> Tuple[Any, str]:
        if isinstance(node, ast.Constant):
            return node.value, ""
        if isinstance(node, ast.Name):
            if node.id in env:
                return env[node.id], ""
            if node.id in global_env:
                return global_env[node.id], ""
            raise NameError(f"name '{node.id}' is not defined")
        if isinstance(node, ast.List):
            vals = []
            sd = ""
            for e in node.elts:
                v, d = self._eval_expr(e, env, global_env)
                sd += d
                vals.append(v)
            self._check_size(vals)
            return vals, sd
        if isinstance(node, ast.Tuple):
            vals = []
            sd = ""
            for e in node.elts:
                v, d = self._eval_expr(e, env, global_env)
                sd += d
                vals.append(v)
            self._check_size(vals)
            return tuple(vals), sd
        if isinstance(node, ast.Set):
            vals = set()
            sd = ""
            for e in node.elts:
                v, d = self._eval_expr(e, env, global_env)
                sd += d
                vals.add(v)
            self._check_size(vals)
            return vals, sd
        if isinstance(node, ast.Dict):
            res: Dict[Any, Any] = {}
            sd = ""
            for k_node, v_node in zip(node.keys, node.values, strict=False):
                if k_node is None:
                    raise _UnsupportedSyntaxError("Dict unpacking (`**`) is not supported in visual tracer.")
                k, d1 = self._eval_expr(k_node, env, global_env)
                v, d2 = self._eval_expr(v_node, env, global_env)
                sd += d1 + d2
                res[k] = v
            self._check_size(res)
            return res, sd
        if isinstance(node, ast.BinOp):
            left, d1 = self._eval_expr(node.left, env, global_env)
            right, d2 = self._eval_expr(node.right, env, global_env)
            op_fn = _BIN_OPS.get(type(node.op))
            if op_fn is None:
                raise _UnsupportedSyntaxError(f"Binary operator `{type(node.op).__name__}` is not supported.")
            self._check_binop_safe(node.op, left, right)
            val = op_fn(left, right)
            self._check_size(val)
            return val, d1 + d2
        if isinstance(node, ast.UnaryOp):
            operand, d1 = self._eval_expr(node.operand, env, global_env)
            op_fn = _UNARY_OPS.get(type(node.op))
            if op_fn is None:
                raise _UnsupportedSyntaxError(f"Unary operator `{type(node.op).__name__}` is not supported.")
            return op_fn(operand), d1
        if isinstance(node, ast.BoolOp):
            sd = ""
            if isinstance(node.op, ast.And):
                val = True
                for v_node in node.values:
                    val, d = self._eval_expr(v_node, env, global_env)
                    sd += d
                    if not val:
                        return val, sd
                return val, sd
            val = False
            for v_node in node.values:
                val, d = self._eval_expr(v_node, env, global_env)
                sd += d
                if val:
                    return val, sd
            return val, sd
        if isinstance(node, ast.Compare):
            left, sd = self._eval_expr(node.left, env, global_env)
            for op, comp_node in zip(node.ops, node.comparators, strict=False):
                right, d = self._eval_expr(comp_node, env, global_env)
                sd += d
                op_fn = _CMP_OPS.get(type(op))
                if op_fn is None:
                    raise _UnsupportedSyntaxError(f"Comparison `{type(op).__name__}` is not supported.")
                if not op_fn(left, right):
                    return False, sd
                left = right
            return True, sd
        if isinstance(node, ast.IfExp):
            test, d1 = self._eval_expr(node.test, env, global_env)
            if test:
                v, d2 = self._eval_expr(node.body, env, global_env)
                return v, d1 + d2
            v, d2 = self._eval_expr(node.orelse, env, global_env)
            return v, d1 + d2
        if isinstance(node, ast.Subscript):
            obj, d1 = self._eval_expr(node.value, env, global_env)
            if isinstance(node.slice, ast.Slice):
                low, dl = self._eval_expr(node.slice.lower, env, global_env) if node.slice.lower else (None, "")
                high, dh = self._eval_expr(node.slice.upper, env, global_env) if node.slice.upper else (None, "")
                step, ds = self._eval_expr(node.slice.step, env, global_env) if node.slice.step else (None, "")
                return obj[low:high:step], d1 + dl + dh + ds
            idx, d2 = self._eval_expr(node.slice, env, global_env)
            return obj[idx], d1 + d2
        if isinstance(node, ast.JoinedStr):
            parts = []
            sd = ""
            for v in node.values:
                val, d = self._eval_expr(v, env, global_env)
                sd += d
                parts.append(str(val))
            res = "".join(parts)
            self._check_size(res)
            return res, sd
        if isinstance(node, ast.FormattedValue):
            val, d = self._eval_expr(node.value, env, global_env)
            return str(val), d
        if isinstance(node, ast.ListComp):
            if len(node.generators) != 1:
                raise _UnsupportedSyntaxError("Nested comprehensions are not supported in visual tracer.")
            gen = node.generators[0]
            if gen.is_async:
                raise _UnsupportedSyntaxError("Async comprehensions are not supported.")
            iterable, sd = self._eval_expr(gen.iter, env, global_env)
            out = []
            local_env = dict(env)
            for idx, item in enumerate(iterable):
                if idx >= MAX_LOOP_ITERS:
                    raise _TraceLimitError("Comprehension exceeded tracer iteration limit.")
                self._assign_target(gen.target, item, local_env, global_env)
                ok = True
                for cond in gen.ifs:
                    cv, cd = self._eval_expr(cond, local_env, global_env)
                    sd += cd
                    if not cv:
                        ok = False
                        break
                if ok:
                    ev, ed = self._eval_expr(node.elt, local_env, global_env)
                    sd += ed
                    out.append(ev)
                    self._check_size(out)
            return out, sd
        if isinstance(node, ast.Call):
            args = []
            sd = ""
            for a in node.args:
                if isinstance(a, ast.Starred):
                    raise _UnsupportedSyntaxError("Starred arguments (`*args`) are not supported in visual tracer.")
                v, d = self._eval_expr(a, env, global_env)
                sd += d
                args.append(v)
            kwargs: Dict[str, Any] = {}
            for kw in node.keywords:
                if kw.arg is None:
                    raise _UnsupportedSyntaxError("Keyword unpacking (`**kwargs`) is not supported in visual tracer.")
                v, d = self._eval_expr(kw.value, env, global_env)
                sd += d
                kwargs[kw.arg] = v

            if isinstance(node.func, ast.Name):
                fname = node.func.id
                if fname in env and isinstance(env[fname], _UserFunction):
                    ret, d = self._call_user_func(env[fname], args, global_env)
                    return ret, sd + d
                if fname in global_env and isinstance(global_env[fname], _UserFunction):
                    ret, d = self._call_user_func(global_env[fname], args, global_env)
                    return ret, sd + d
                val, d = self._eval_builtin(fname, args, kwargs)
                return val, sd + d
            if isinstance(node.func, ast.Attribute):
                target, d1 = self._eval_expr(node.func.value, env, global_env)
                val = self._eval_method(target, node.func.attr, args)
                return val, sd + d1
            raise _UnsupportedSyntaxError("Dynamic function calls are not supported in visual tracer.")
        raise _UnsupportedSyntaxError(f"Expression `{type(node).__name__}` is not supported in visual tracer.")

    def _call_user_func(self, fn: _UserFunction, args: List[Any], global_env: Dict[str, Any]) -> Tuple[Any, str]:
        if len(self.call_stack) >= MAX_RECURSION_DEPTH:
            raise _TraceLimitError(f"Recursion depth exceeded tracer limit ({MAX_RECURSION_DEPTH}).")
        func_env: Dict[str, Any] = {}
        params = [a.arg for a in fn.node.args.args]
        defaults = fn.node.args.defaults
        pad = len(params) - len(defaults)
        for idx, pname in enumerate(params):
            if idx < len(args):
                func_env[pname] = args[idx]
            elif idx >= pad:
                d_val, _ = self._eval_expr(defaults[idx - pad], global_env, global_env)
                func_env[pname] = copy.deepcopy(d_val)
            else:
                raise TypeError(f"{fn.name}() missing required argument: '{pname}'")

        saved_prev = self.prev_locals_repr
        self.prev_locals_repr = {}
        self.call_stack.append(f"{fn.name}({', '.join(_safe_repr(a) for a in args[:4])})")
        self._record(fn.node.lineno, "call", func_env, note=f"Entered function `{fn.name}`")
        ret_val: Any = None
        try:
            self._exec_block(fn.node.body, func_env, global_env)
        except _ReturnSignal as sig:
            ret_val = sig.value
            self._record(fn.node.lineno, "return", func_env, note=f"Function `{fn.name}` returned {_safe_repr(ret_val)}")
        finally:
            self.call_stack.pop()
            self.prev_locals_repr = saved_prev
        return ret_val, ""

    def _assign_target(self, target: ast.AST, value: Any, env: Dict[str, Any], global_env: Dict[str, Any]) -> None:
        if isinstance(target, ast.Name):
            env[target.id] = value
            return
        if isinstance(target, (ast.Tuple, ast.List)):
            items = list(value)
            if len(items) != len(target.elts):
                raise ValueError(f"Cannot unpack {len(items)} values into {len(target.elts)} variables.")
            for t, v in zip(target.elts, items, strict=False):
                self._assign_target(t, v, env, global_env)
            return
        if isinstance(target, ast.Subscript):
            container, _ = self._eval_expr(target.value, env, global_env)
            idx, _ = self._eval_expr(target.slice, env, global_env)
            container[idx] = value
            self._check_size(container)
            return
        raise _UnsupportedSyntaxError(f"Assignment target `{type(target).__name__}` is not supported.")

    def _exec_block(self, stmts: List[ast.stmt], env: Dict[str, Any], global_env: Dict[str, Any]) -> None:
        for stmt in stmts:
            self._exec_stmt(stmt, env, global_env)

    def _exec_stmt(self, stmt: ast.stmt, env: Dict[str, Any], global_env: Dict[str, Any]) -> None:
        if isinstance(stmt, ast.FunctionDef):
            env[stmt.name] = _UserFunction(stmt, env)
            self._record(stmt.lineno, "define", env, note=f"Defined function `{stmt.name}`")
            return
        if isinstance(stmt, ast.Assign):
            val, sd = self._eval_expr(stmt.value, env, global_env)
            for tgt in stmt.targets:
                self._assign_target(tgt, val, env, global_env)
            self._record(stmt.lineno, "assign", env, note="Assigned variable(s)", stdout_delta=sd)
            return
        if isinstance(stmt, ast.AnnAssign) and stmt.value is not None:
            val, sd = self._eval_expr(stmt.value, env, global_env)
            self._assign_target(stmt.target, val, env, global_env)
            self._record(stmt.lineno, "assign", env, note="Assigned typed variable", stdout_delta=sd)
            return
        if isinstance(stmt, ast.AugAssign):
            cur, d1 = self._eval_expr(stmt.target, env, global_env)
            rhs, d2 = self._eval_expr(stmt.value, env, global_env)
            op_fn = _BIN_OPS.get(type(stmt.op))
            if op_fn is None:
                raise _UnsupportedSyntaxError(f"Augmented op `{type(stmt.op).__name__}` is not supported.")
            self._check_binop_safe(stmt.op, cur, rhs)
            new_val = op_fn(cur, rhs)
            self._check_size(new_val)
            self._assign_target(stmt.target, new_val, env, global_env)
            self._record(stmt.lineno, "update", env, note="Updated variable value", stdout_delta=d1 + d2)
            return
        if isinstance(stmt, ast.Expr):
            val, sd = self._eval_expr(stmt.value, env, global_env)
            note = f"Printed: {sd.strip()}" if sd else f"Evaluated expression -> {_safe_repr(val)}"
            self._record(stmt.lineno, "output" if sd else "expr", env, note=note, stdout_delta=sd)
            return
        if isinstance(stmt, ast.If):
            cond, sd = self._eval_expr(stmt.test, env, global_env)
            self._record(stmt.lineno, "branch", env, note=f"Condition is {bool(cond)}", stdout_delta=sd)
            if cond:
                self._exec_block(stmt.body, env, global_env)
            elif stmt.orelse:
                self._exec_block(stmt.orelse, env, global_env)
            return
        if isinstance(stmt, ast.For):
            iterable, sd = self._eval_expr(stmt.iter, env, global_env)
            items = list(iterable)
            if len(items) > MAX_LOOP_ITERS:
                raise _TraceLimitError(f"Loop length {len(items)} exceeds tracer limit ({MAX_LOOP_ITERS}).")
            for idx, item in enumerate(items, start=1):
                self._assign_target(stmt.target, item, env, global_env)
                self._record(stmt.lineno, "loop", env, note=f"Loop iteration {idx}/{len(items)}", stdout_delta=sd if idx == 1 else "")
                try:
                    self._exec_block(stmt.body, env, global_env)
                except _ContinueSignal:
                    continue
                except _BreakSignal:
                    self._record(stmt.lineno, "break", env, note="Exited loop via `break`")
                    return
            if stmt.orelse:
                self._exec_block(stmt.orelse, env, global_env)
            return
        if isinstance(stmt, ast.While):
            iters = 0
            while True:
                iters += 1
                if iters > MAX_LOOP_ITERS:
                    raise _TraceLimitError(f"While loop exceeded tracer limit ({MAX_LOOP_ITERS} iterations).")
                cond, sd = self._eval_expr(stmt.test, env, global_env)
                self._record(stmt.lineno, "loop", env, note=f"While check #{iters}: {bool(cond)}", stdout_delta=sd)
                if not cond:
                    break
                try:
                    self._exec_block(stmt.body, env, global_env)
                except _ContinueSignal:
                    continue
                except _BreakSignal:
                    self._record(stmt.lineno, "break", env, note="Exited loop via `break`")
                    return
            if stmt.orelse:
                self._exec_block(stmt.orelse, env, global_env)
            return
        if isinstance(stmt, ast.Return):
            val, sd = (self._eval_expr(stmt.value, env, global_env) if stmt.value is not None else (None, ""))
            if sd:
                self._record(stmt.lineno, "output", env, note="Output before return", stdout_delta=sd)
            raise _ReturnSignal(val)
        if isinstance(stmt, ast.Break):
            raise _BreakSignal()
        if isinstance(stmt, ast.Continue):
            raise _ContinueSignal()
        if isinstance(stmt, ast.Pass):
            self._record(stmt.lineno, "pass", env, note="No-op (`pass`)")
            return
        if isinstance(stmt, (ast.Import, ast.ImportFrom)):
            raise _UnsupportedSyntaxError("Imports are disabled in the visual dry-run tracer. Use the isolated Playground for scripts requiring imports.")
        if isinstance(stmt, (ast.ClassDef, ast.AsyncFunctionDef, ast.With, ast.Try, ast.Lambda)):
            raise _UnsupportedSyntaxError(f"`{type(stmt).__name__}` statements are not yet supported by the visual dry-run tracer.")
        raise _UnsupportedSyntaxError(f"Statement `{type(stmt).__name__}` is not supported by the visual dry-run tracer.")


def trace_python_code(code: str) -> Dict[str, Any]:
    """Produce a safe, accurate step-by-step execution trace for beginner Python code.

    Returns exact variable snapshots, loop iterations, changed variables, and stdout.
    Clearly reports unsupported syntax or runtime errors instead of guessing.
    """
    src = code or ""
    if not src.strip():
        return {
            "status": "error",
            "supported": False,
            "error": "Code cannot be empty.",
            "steps": [],
            "final_output": "",
            "truncated": False,
            "limitations": [],
        }
    if len(src) > 10000:
        return {
            "status": "error",
            "supported": False,
            "error": "Visual tracer supports snippets up to 10,000 characters.",
            "steps": [],
            "final_output": "",
            "truncated": False,
            "limitations": [],
        }

    try:
        tree = ast.parse(src)
    except SyntaxError as exc:
        return {
            "status": "error",
            "supported": True,
            "error": f"SyntaxError on line {exc.lineno or 1}: {exc.msg}",
            "error_line": exc.lineno or 1,
            "steps": [],
            "final_output": "",
            "truncated": False,
            "limitations": [],
        }

    tracer = _SafeASTTracer(src)
    global_env: Dict[str, Any] = {}
    error_msg: str | None = None
    status = "ok"
    supported = True

    try:
        tracer._exec_block(tree.body, global_env, global_env)
    except _UnsupportedSyntaxError as exc:
        supported = False
        status = "unsupported"
        error_msg = str(exc)
    except _TraceLimitError as exc:
        status = "truncated"
        error_msg = str(exc)
    except Exception as exc:
        status = "runtime_error"
        error_msg = f"{type(exc).__name__}: {exc}"

    return {
        "status": status,
        "supported": supported,
        "error": error_msg,
        "step_count": len(tracer.steps),
        "truncated": tracer.truncated,
        "final_output": "".join(tracer.stdout_buf),
        "steps": tracer.steps,
        "limitations": [
            "Constrained AST tracer (no imports, file I/O, network, eval/exec, classes, or try/except).",
            f"Limits: max {MAX_STEPS} steps, {MAX_LOOP_ITERS} loop iterations, recursion depth {MAX_RECURSION_DEPTH}.",
        ],
    }
