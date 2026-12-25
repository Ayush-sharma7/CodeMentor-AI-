"""Controlled, idempotent Supabase DSA problem seeder (run during deploy/migrations, not cold starts).

Usage:
    cd backend
    python -m scripts.seed_supabase
"""
from __future__ import annotations

import sys

from app.config import SUPABASE_CONFIGURED, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL
from app.db_supabase import SupabaseDatabase


def main() -> int:
    if not SUPABASE_CONFIGURED:
        print("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.", file=sys.stderr)
        return 1
    db = SupabaseDatabase(
        url=SUPABASE_URL,
        service_key=SUPABASE_SERVICE_ROLE_KEY,
        seed_on_init=False,
    )
    status = db.seed_problems()
    if not status.get("ok"):
        print(f"ERROR: Problem seeding failed: {status.get('error')}", file=sys.stderr)
        return 1
    print(f"OK: Seeded/verified {status['count']} DSA problems in Supabase.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
