"""Keep a small history of successful evaluations within an interview session."""

from typing import Any


def public_feedback(feedback: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in feedback.items() if not key.startswith("_")}


def interview_status(row: dict[str, Any]) -> str:
    """Distinguish a zero score, an unscored evaluation, and a pending session."""
    if row.get("score") is not None:
        return "scored"
    if row.get("evaluated_at") or row.get("verdict"):
        return "unscored"
    return "pending"


def saved_evaluations(feedback: dict[str, Any], previous_answer: str) -> list[dict[str, Any]]:
    raw = feedback.get("_evaluations", [])
    entries = [
        entry for entry in raw
        if isinstance(entry, dict) and isinstance(entry.get("answer"), str)
        and isinstance(entry.get("feedback"), dict)
        and entry["feedback"].get("scoring_method") == "ai_criteria"
    ] if isinstance(raw, list) else []
    answer = previous_answer.strip()
    if answer and feedback.get("scoring_method") == "ai_criteria":
        entries = remember_evaluation(entries, answer, public_feedback(feedback))
    return entries


def remember_evaluation(
    entries: list[dict[str, Any]], answer: str, feedback: dict[str, Any],
) -> list[dict[str, Any]]:
    answer = answer.strip()
    if not answer or feedback.get("scoring_method") != "ai_criteria":
        return entries
    return [entry for entry in entries if entry["answer"] != answer][-5:] + [
        {"answer": answer, "feedback": public_feedback(feedback)}
    ]
