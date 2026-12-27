from __future__ import annotations

from typing import Any, Dict, List

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .dsa_data import DSA_PROBLEMS, DSA_TOPICS


class ProblemRecommender:
    """Lexical TF-IDF + cosine similarity problem matcher & adaptive topic recommendation engine.

    Note: Uses scikit-learn TF-IDF lexical matching (not embedding-based semantic search).
    """

    def __init__(self, problems: List[Dict[str, Any]] | None = None) -> None:
        self.problems = problems or DSA_PROBLEMS
        corpus = [
            f"{p['title']} {p['topic']} {p['difficulty']} {p['description']} {' '.join(p['tags'])}"
            for p in self.problems
        ]
        self.vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
        self.matrix = self.vectorizer.fit_transform(corpus)

    def find_similar(
        self, query: str, exclude_id: str | None = None, top_k: int = 3,
        available_ids: set[str] | None = None,
    ) -> List[Dict[str, Any]]:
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
            if available_ids is not None and prob["id"] not in available_ids:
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
        status_map: Dict[str, str] | None = None,
        available_ids: set[str] | None = None,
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
        # Only recommend problems that can be opened and have not been passed.
        # Prefer topics whose prerequisites are ready, then their mastery gap.
        status_map = status_map or {}
        topic_by_name = {t['name']: t for t in DSA_TOPICS}
        candidates = [
            p for p in self.problems
            if (available_ids is None or p['id'] in available_ids)
            and status_map.get(p['id']) != 'Passed'
            and p['topic'] in topic_by_name
        ]
        has_blocked_candidates = bool(candidates)
        candidates = [p for p in candidates if all(
            mastery_map.get(prereq, 0.0) >= 40
            for prereq in topic_by_name[p['topic']]['prerequisites']
        )]
        topic_order = {t['name']: i for i, t in enumerate(DSA_TOPICS)}
        priorities = {row['topic']: row['priority_score'] for row in topic_scores}
        difficulty_rank = {'Easy': 0, 'Medium': 1, 'Hard': 2}

        def candidate_rank(p: Dict[str, Any]) -> tuple:
            topic = p['topic']
            mastery = mastery_map.get(topic, 0.0)
            priority = priorities[topic]
            target = 2 if mastery >= 70 and overall_accuracy >= 82 else 1 if mastery >= 40 else 0
            difficulty = difficulty_rank.get(p['difficulty'], 0)
            return (-priority, topic_order[topic], abs(difficulty - target),
                    difficulty, status_map.get(p['id']) != 'Attempted', p['id'])

        recommended_problem = min(candidates, key=candidate_rank) if candidates else None
        if recommended_problem:
            best_topic = topic_by_name[recommended_problem['topic']]
            topic_name = best_topic['name']
            mastery = mastery_map.get(topic_name, 0.0)
            difficulty = recommended_problem['difficulty']
            reason = (f"Practice {topic_name} with a {difficulty.lower()} problem. "
                      f"Your topic mastery is {mastery:.0f}%."
                      + (" Resume a previously attempted problem." if status_map.get(recommended_problem['id']) == 'Attempted' else ""))
        else:
            reason = ("Review prerequisite topics before moving to the remaining problems."
                      if has_blocked_candidates else
                      "No unpassed problems are currently available in the catalog. Review your topic progress or revisit a solved problem.")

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
            } if recommended_problem else None,
            "strengths": strengths,
            "weaknesses": weaknesses,
            "topic_priorities": sorted(topic_scores, key=lambda x: x["priority_score"], reverse=True),
        }

    def build_roadmap(
        self,
        progress_rows: List[Dict[str, Any]],
        target_level: str = "Beginner",
    ) -> Dict[str, Any]:
        """Generate a personalized, prerequisite-ordered 11-topic Python DSA roadmap."""
        mastery_map = {row["topic"]: float(row.get("mastery_score", 0.0)) for row in progress_rows}
        solved_map = {row["topic"]: int(row.get("problems_solved", 0)) for row in progress_rows}

        level_order = {"Beginner": 0, "Intermediate": 1, "Advanced": 2}
        target_rank = level_order.get(target_level, 0)

        items: List[Dict[str, Any]] = []
        completed_count = 0
        next_focus = None
        total_hours = 0

        for idx, topic in enumerate(DSA_TOPICS, start=1):
            t_name = topic["name"]
            mastery = round(mastery_map.get(t_name, 0.0), 1)
            solved = solved_map.get(t_name, 0)
            prereqs = topic.get("prerequisites", [])
            prereqs_met = all(mastery_map.get(p, 0.0) >= 40.0 for p in prereqs)
            est_hours = int(topic.get("est_hours", 4))
            total_hours += est_hours

            if mastery >= 70.0:
                status = "completed"
                completed_count += 1
            elif prereqs_met or level_order.get(topic["level"], 0) <= target_rank:
                status = "in_progress"
                if next_focus is None:
                    next_focus = t_name
            else:
                status = "upcoming"

            is_weak = mastery < 45.0 and (prereqs_met or mastery > 0)
            items.append(
                {
                    "order": idx,
                    "topic": t_name,
                    "level": topic["level"],
                    "summary": topic["summary"],
                    "prerequisites": prereqs,
                    "est_hours": est_hours,
                    "mastery_score": mastery,
                    "problems_solved": solved,
                    "status": status,
                    "is_weak_area": is_weak,
                    "recommended_next": t_name == next_focus,
                }
            )

        if next_focus is None and items:
            first_incomplete = next((it["topic"] for it in items if it["status"] != "completed"), items[0]["topic"])
            next_focus = first_incomplete
            for it in items:
                it["recommended_next"] = it["topic"] == next_focus

        return {
            "target_level": target_level,
            "completed_topics": completed_count,
            "total_topics": len(items),
            "overall_progress": round((completed_count / len(items)) * 100.0, 1) if items else 0.0,
            "total_estimated_hours": total_hours,
            "next_recommended_topic": next_focus,
            "weak_areas": [it["topic"] for it in items if it["is_weak_area"]][:4],
            "steps": items,
        }
