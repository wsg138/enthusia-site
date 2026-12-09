"""Publish the same UTC top ten as EnthusiaVotes /votetop month from a verified read-only SMP capture."""
from contextlib import closing
from datetime import datetime, timezone
import importlib
import json
import sqlite3
import sys
import time

DATABASE = "plugins/EnthusiaVotes/votes.db"


def standings(db, capture_time):
    month = capture_time.strftime("%Y-%m")
    rows = db.execute("""
        WITH grouped AS (
            SELECT strftime('%Y-%m', timestamp, 'unixepoch') AS month, player_uuid,
                COUNT(*) AS votes, MIN(timestamp) AS first_vote, MAX(id) AS last_id
            FROM votes WHERE timestamp > 0 AND timestamp <= ? GROUP BY month, player_uuid
        ), ranked AS (
            SELECT month, votes, last_id, ROW_NUMBER() OVER (
                PARTITION BY month ORDER BY votes DESC, first_vote ASC, player_uuid ASC
            ) AS rank FROM grouped
        )
        SELECT ranked.month, votes.player_name, ranked.votes
        FROM ranked JOIN votes ON votes.id = ranked.last_id
        WHERE ranked.rank <= 10 ORDER BY ranked.month DESC, ranked.rank ASC
    """, (int(capture_time.timestamp()),))
    months = {month: []}
    for month_key, name, count in rows:
        months.setdefault(month_key, []).append({"name": name, "votes": count})
    current_items = months.pop(month)
    return {
        "kind": "monthly-votes",
        "month": month,
        "generatedAt": capture_time.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "items": current_items,
        "history": [{"month": key, "items": items} for key, items in list(months.items())[:120]],
    }


def require_no_journal(sftp, mirror):
    journal = DATABASE + "-journal"
    try:
        sftp.stat(journal)
    except FileNotFoundError:
        pass
    else:
        raise mirror.UnstableView("A vote transaction is modifying the rollback database")


def rollback_image(sftp, mirror):
    require_no_journal(sftp, mirror)
    with sftp.open(DATABASE, "rb") as db:
        db.settimeout(30)
        length = db.stat().st_size
        if not 100 <= length <= mirror.MAX_READ:
            raise mirror.UnstableView("Vote database size is outside the capture limit")
        image = mirror.read_at(db, 0, length)
    if image[18:20] != b"\x01\x01":
        raise mirror.UnstableView("Expected SQLite rollback journal format")
    return image


def capture_rollback(sftp, mirror, capture_time):
    for attempt in range(4):
        try:
            before = rollback_image(sftp, mirror)
            after = rollback_image(sftp, mirror)
            require_no_journal(sftp, mirror)
            if before != after:
                raise mirror.UnstableView("Vote database changed during capture")
            with closing(sqlite3.connect(":memory:")) as db:
                db.deserialize(after)
                db.execute("PRAGMA trusted_schema=OFF")
                db.execute("PRAGMA query_only=ON")
                return standings(db, capture_time)
        except (mirror.UnstableView, sqlite3.DatabaseError):
            if attempt == 3:
                raise
            time.sleep(attempt + 1)


def main():
    mirror = importlib.import_module("export-sftp-guild-rosters")
    with mirror.connect() as sftp:
        capture_time = datetime.now(timezone.utc)
        with sftp.open(DATABASE, "rb") as db:
            db.settimeout(30)
            format_bytes = mirror.read_at(db, 18, 2)
        if format_bytes == b"\x02\x02":
            result = mirror.collect_view(sftp, DATABASE, lambda db: standings(db, capture_time))
        else:
            result = capture_rollback(sftp, mirror, capture_time)
        json.dump(result, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
