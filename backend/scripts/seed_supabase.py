"""Controlled, idempotent Supabase DSA problem seeder (run during deploy/migrations, not cold starts).

Usage:
    cd backend
    python -m scripts.seed_supabase
    python -m scripts.seed_supabase --check
"""
from __future__ import annotations

import argparse
import sys

from app.config import SUPABASE_CONFIGURED, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL
from app.db_supabase import SupabaseDatabase


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Insert missing DSA problems and verify the catalog.")
    parser.add_argument("--check", action="store_true", help="Verify the catalog without writing rows.")
    args = parser.parse_args(argv)
    if not SUPABASE_CONFIGURED:
        print("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.", file=sys.stderr)
        return 1
    db = SupabaseDatabase(
        url=SUPABASE_URL,
        service_key=SUPABASE_SERVICE_ROLE_KEY,
        seed_on_init=False,
    )
    status = db.seed_status if args.check else db.seed_problems()
    if not status.get("ok"):
        print(f"ERROR: Catalog verification failed: {status.get('error')}", file=sys.stderr)
        if status.get("missing_ids"):
            print(f"Missing IDs: {', '.join(status['missing_ids'])}", file=sys.stderr)
        return 1
    print(f"OK: Verified {status['count']}/{status['expected']} curated DSA problems in Supabase.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
