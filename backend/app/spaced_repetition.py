from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict

MIN_EASE_FACTOR = 1.3
DEFAULT_EASE_FACTOR = 2.5


def compute_next_review(
    *,
    repetitions: int = 0,
    interval_days: int = 1,
    ease_factor: float = DEFAULT_EASE_FACTOR,
    quality: int = 3,
    now: datetime | None = None,
) -> Dict[str, Any]:
    """SM-2 inspired spaced repetition scheduler.

    Quality scale (0-5):
      - 0-2: Struggled / incorrect answer -> reset repetitions, review soon (1 day)
      - 3:   Hard / passed with hints     -> shorter growth
      - 4:   Good / passed cleanly        -> standard SM-2 interval growth
      - 5:   Easy / mastered / understood -> faster interval growth
    """
    q = max(0, min(5, int(quality)))
    ef = max(MIN_EASE_FACTOR, float(ease_factor or DEFAULT_EASE_FACTOR))
    reps = max(0, int(repetitions or 0))
    prev_interval = max(1, int(interval_days or 1))
    ref_time = now or datetime.now(timezone.utc)

    if q < 3:
        new_reps = 0
        new_interval = 1
    else:
        new_reps = reps + 1
        if new_reps == 1:
            new_interval = 1
        elif new_reps == 2:
            new_interval = 3 if q == 3 else 6
        else:
            mult = ef * (0.85 if q == 3 else (1.15 if q == 5 else 1.0))
            new_interval = max(1, int(round(prev_interval * mult)))

    # Standard SM-2 ease update clamped at MIN_EASE_FACTOR
    new_ef = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    new_ef = round(max(MIN_EASE_FACTOR, new_ef), 2)
    next_due = (ref_time + timedelta(days=new_interval)).date().isoformat()

    return {
        "repetitions": new_reps,
        "interval_days": new_interval,
        "ease_factor": new_ef,
        "next_review_date": next_due,
        "last_quality": q,
        "last_reviewed_at": ref_time.isoformat(),
    }


def is_due_for_review(next_review_date: str | None, today: str | None = None) -> bool:
    if not next_review_date:
        return True
    ref_today = today or datetime.now(timezone.utc).date().isoformat()
    return str(next_review_date)[:10] <= ref_today
