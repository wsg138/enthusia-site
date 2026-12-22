"""Closed Eastern Market weeks. Buyer identities never leave the SQLite query."""
from contextlib import closing
from datetime import datetime, timedelta
import sqlite3
from zoneinfo import ZoneInfo

ROOT = "plugins/EnthusiaMarket"
FILE = "enthusiamarket.db"
DATABASE = ROOT + "/" + FILE
LIMIT = 96 * 1024 * 1024
EASTERN = ZoneInfo("America/New_York")


def boundaries(now):
    local = now.astimezone(EASTERN)
    monday = local.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=local.weekday())
    for offset in range(12):
        end = monday - timedelta(weeks=offset)
        start = end - timedelta(weeks=1)
        yield start.date().isoformat(), int(start.timestamp()*1000), int(end.timestamp()*1000)


def summaries(db, now):
    rows = []
    for week, start, end in boundaries(now):
        # Rank only archived public cash sales. Pruning the private history
        # must never turn an incomplete distinct count into a reported total.
        result = list(db.execute("""
            WITH sales AS MATERIALIZED (
              SELECT * FROM website_public_sales WHERE occurred_at>=? AND occurred_at<?
            ), leader AS (
              SELECT stall_id, SUM(quantity) units, SUM(raw_gold) gold
              FROM sales GROUP BY stall_id ORDER BY gold DESC, stall_id LIMIT 1
            ), purchases AS (
              SELECT CASE WHEN COUNT(NULLIF(trim(t.buyer),''))=COUNT(*)
                     THEN COUNT(DISTINCT lower(trim(t.buyer))) END buyers
              FROM sales s JOIN leader USING(stall_id)
              LEFT JOIN shop_transactions t ON t.id=s.sale_id AND t.created_at=s.occurred_at
            ), popular AS (
              SELECT CASE WHEN substr(item_key,1,8)='variant_' THEN substr(item_key,9) ELSE item_key END AS material, SUM(quantity) AS sold, SUM(raw_gold) AS earned FROM sales JOIN leader USING(stall_id)
              GROUP BY material
            )
            SELECT stall_id, units, gold, buyers, material FROM leader CROSS JOIN purchases CROSS JOIN popular
            ORDER BY sold DESC, earned DESC, material LIMIT 3
        """, (start, end)))
        if result:
            stall, quantity, gold, buyers, _ = result[0]
            rows.append(dict(week=week, stall=stall, quantity=quantity, gold=gold,
                             buyers=buyers, best=[row[4] for row in result]))
    return rows


def read_stable(sftp):
    if any(name.startswith(FILE+"-") for name in sftp.listdir(ROOT)):
        raise RuntimeError("Active Market database journal")
    with sftp.open(DATABASE, "rb") as stream:
        stream.settimeout(30)
        size = stream.stat().st_size
        if not 0 < size <= LIMIT:
            raise ValueError("Invalid Market database size")
        stream.prefetch(size, max_concurrent_requests=16)
        data = stream.read(size)
        if len(data) != size or data[18:20] != bytes([1, 1]):
            raise ValueError("Expected a complete rollback-mode database")
        return data


def capture(sftp, mirror):
    now = datetime.now(EASTERN)
    if FILE+"-wal" in sftp.listdir(ROOT):
        items = mirror.collect_view(sftp, DATABASE, lambda db: summaries(db, now))
    else:
        data = read_stable(sftp)
        if data != read_stable(sftp) or FILE+"-journal" in sftp.listdir(ROOT):
            raise RuntimeError("Market changed during capture")
        with closing(sqlite3.connect(":memory:")) as db:
            db.deserialize(data)
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA query_only=ON")
            items = summaries(db, now)
    if not items:
        raise ValueError("No completed Market weeks")
    return {"items": items}
