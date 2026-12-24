from __future__ import annotations

from typing import Any, Dict, List

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .dsa_data import DSA_PROBLEMS, DSA_TOPICS


class ProblemRecommender:
    """Real ML Semantic Search (TF-IDF + Cosine) + Adaptive Topic Recommendation Engine."""

    def __init__(self, problems: List[Dict[str, Any]] | None = None) -> None:
        self.problems = problems or DSA_PROBLEMS
        corpus = [
            f"{p['title']} {p['topic']} {p['difficulty']} {p['description']} {' '.join(p['tags'])}"
            for p in self.problems
        ]
        self.vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
        self.matrix = self.vectorizer.fit_transform(corpus)

    def find_similar(self, query: str, exclude_id: str | None = None, top_k: int = 3) -> List[Dict[str, Any]]:
        if not query.strip():
            return []
        q_vec = self.vectorizer.transform([query])
        scores = cosine_similarity(q_vec, self.matrix).flatten()
        order = np.argsort(scores)[::-1]
        results = []
        for idx in order:
            prob = self.problems[idx]
            if exclude_id and prob["id"] == exclude_id:
                continue
            score = float(scores[idx])
            if score <= 0.01:
                continue
            results.append(
                {
                    "id": prob["id"],
                    "title": prob["title"],
                    "topic": prob["topic"],
                    "difficulty": prob["difficulty"],
                    "similarity": round(score, 3),
                }
            )
            if len(results) >= top_k:
                break
        return results

    def recommend_next(
        self,
        progress_rows: List[Dict[str, Any]],
        overall_accuracy: float,
    ) -> Dict[str, Any]:
        """Scores each DSA topic using mastery gap + prerequisite readiness."""
        mastery_map = {row["topic"]: float(row.get("mastery_score", 0.0)) for row in progress_rows}

        if overall_accuracy >= 82:
            target_difficulty = "Advanced"
        elif overall_accuracy >= 58:
            target_difficulty = "Intermediate"
        else:
            target_difficulty = "Beginner"

        best_topic = None
        best_score = -1.0
        reason = ""

        topic_scores = []
        for topic in DSA_TOPICS:
            t_name = topic["name"]
            current = mastery_map.get(t_name, 0.0)
            prereqs = topic["prerequisites"]
            if prereqs:
                prereq_avg = sum(mastery_map.get(p, 0.0) for p in prereqs) / len(prereqs)
            else:
                prereq_avg = 100.0

            # High score when mastery is low AND prerequisites are ready
            gap = 100.0 - current
            readiness = 0.4 + 0.6 * (prereq_avg / 100.0)
            score = gap * readiness
            topic_scores.append(
                {
                    "topic": t_name,
                    "mastery": round(current, 1),
                    "readiness": round(prereq_avg, 1),
                    "priority_score": round(score, 1),
                }
            )
            if score > best_score:
                best_score = score
                best_topic = topic
                if current < 45:
                    reason = f"Your mastery in {t_name} is {current:.0f}% — strengthening it now unlocks later topics."
                elif prereq_avg >= 65:
                    reason = f"You have strong prerequisite mastery ({prereq_avg:.0f}%). {t_name} is your best next leap."
                else:
                    reason = f"Consistent practice in {t_name} will balance your overall DSA profile."

        recommended_problem = next(
            (p for p in self.problems if best_topic and p["topic"] == best_topic["name"]),
            self.problems[0],
        )

        # Sort weak / strong topics for analytics
        ordered_by_mastery = sorted(topic_scores, key=lambda x: x["mastery"])
        weaknesses = ordered_by_mastery[:3]
        strengths = list(reversed(ordered_by_mastery[-3:]))

        return {
            "recommended_topic": best_topic["name"] if best_topic else "Arrays",
            "recommended_reason": reason,
            "adaptive_quiz_difficulty": target_difficulty,
            "recommended_problem": {
                "id": recommended_problem["id"],
                "title": recommended_problem["title"],
                "topic": recommended_problem["topic"],
                "difficulty": recommended_problem["difficulty"],
            },
            "strengths": strengths,
            "weaknesses": weaknesses,
            "topic_priorities": sorted(topic_scores, key=lambda x: x["priority_score"], reverse=True),
        }
