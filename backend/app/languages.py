from __future__ import annotations

from typing import Any, Dict, List

SUPPORTED_LANGUAGE_REGISTRY: List[Dict[str, Any]] = [
    {
        "id": "python",
        "label": "Python 3",
        "monaco_language": "python",
        "file_extension": ".py",
        "available": True,
        "execution_supported": True,
        "tracer_supported": True,
        "status": "active",
        "starter_code": "def solve(nums):\n    return nums\n",
        "validation_rules": {
            "max_code_chars": 20000,
            "requires_isolated_sandbox": True,
        },
        "note": "Fully supported with AST analysis, visual step tracing, and isolated execution.",
    },
    {
        "id": "javascript",
        "label": "JavaScript (Node.js)",
        "monaco_language": "javascript",
        "file_extension": ".js",
        "available": False,
        "execution_supported": False,
        "tracer_supported": False,
        "status": "coming_soon",
        "starter_code": "function solve(nums) {\n  return nums;\n}\n",
        "validation_rules": {
            "max_code_chars": 20000,
            "requires_isolated_sandbox": True,
        },
        "note": "Coming Soon — isolated Node.js runtime adapter is not yet enabled.",
    },
    {
        "id": "java",
        "label": "Java",
        "monaco_language": "java",
        "file_extension": ".java",
        "available": False,
        "execution_supported": False,
        "tracer_supported": False,
        "status": "coming_soon",
        "starter_code": "class Solution {\n    public static void main(String[] args) {}\n}\n",
        "validation_rules": {
            "max_code_chars": 20000,
            "requires_isolated_sandbox": True,
        },
        "note": "Coming Soon — isolated JVM compile/run container is not yet enabled.",
    },
    {
        "id": "cpp",
        "label": "C++",
        "monaco_language": "cpp",
        "file_extension": ".cpp",
        "available": False,
        "execution_supported": False,
        "tracer_supported": False,
        "status": "coming_soon",
        "starter_code": "#include <iostream>\nint main() { return 0; }\n",
        "validation_rules": {
            "max_code_chars": 20000,
            "requires_isolated_sandbox": True,
        },
        "note": "Coming Soon — isolated g++ compile/run container is not yet enabled.",
    },
]


def list_languages() -> List[Dict[str, Any]]:
    return [dict(lang) for lang in SUPPORTED_LANGUAGE_REGISTRY]


def get_language_config(language_id: str) -> Dict[str, Any] | None:
    norm = (language_id or "").strip().lower()
    for lang in SUPPORTED_LANGUAGE_REGISTRY:
        if lang["id"] == norm:
            return dict(lang)
    return None


def is_execution_enabled(language_id: str) -> bool:
    cfg = get_language_config(language_id)
    return bool(cfg and cfg.get("available") and cfg.get("execution_supported"))
