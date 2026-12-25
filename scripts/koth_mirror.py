"""Read-only projection of the public WinterFell calendar from Bloom SMP."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import io
import re
import sqlite3
from zoneinfo import ZoneInfo

EAST = ZoneInfo("America/New_York")
OPEN = datetime(2026, 12, 12, 15, tzinfo=EAST)
DATABASE = "plugins/EnthusiaKOTH/koth_stats.db"
STOP = re.compile(rb"\[(\d\d:\d\d:\d\d)\] \[Server thread/INFO\]: \[Koth\] The KOTH WinterFell has been forcefully ended!")
ARCHIVE = re.compile(r"(\d{4}-\d\d-\d\d)-\d+[.]log[.]gz")
LIMIT = 48 * 1024 * 1024


def record(key, when, status):
    return {"id": "bloom-" + hashlib.sha256(key.encode()).hexdigest()[:24],
            "at": when.astimezone(timezone.utc).isoformat(), "status": status}


def cancellations(data, day):
    for line in data.splitlines():
        match = STOP.fullmatch(line)
        if match:
            clock = datetime.strptime(match[1].decode(), "%H:%M:%S").time()
            when = datetime.combine(day, clock, EAST)
            if when >= OPEN:
                yield record("stop-" + when.isoformat(), when, "cancelled")


def read_log(sftp, entry):
    size = min(entry.st_size, LIMIT)
    with sftp.open("logs/" + entry.filename, "rb") as stream:
        stream.settimeout(30)
        stream.seek(entry.st_size - size)
        stream.prefetch(entry.st_size, max_concurrent_requests=12)
        data = stream.read(size)
    if entry.filename == "latest.log":
        return data
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as archive:
        return archive.read(LIMIT)


def stops(sftp, today):
    cutoff = today - timedelta(days=2)
    entries = sorted(sftp.listdir_attr("logs"), key=lambda item: item.st_mtime, reverse=True)
    for item in entries[:24]:
        archive = ARCHIVE.fullmatch(item.filename)
        if item.filename == "latest.log":
            day = datetime.fromtimestamp(item.st_mtime, EAST).date()
        elif archive and item.st_size <= LIMIT:
            day = datetime.strptime(archive[1], "%Y-%m-%d").date()
        else:
            continue
        if day >= cutoff:
            yield from cancellations(read_log(sftp, item), day)


def victory(key, when, winner, guilds, name):
    row = record(key, when, "won")
    label = guilds.get(winner[6:]) if winner.startswith("guild:") else name
    if label and len(label) <= 80:
        row["winner"] = label
    return row


def results(db, guilds):
    # Challenge eligibility is independent of the published win ledger.
    rows = db.execute("""SELECT m.id,m.at,m.winner,h.entity_key,n.display_name,
        instr(m.detail,'UNRANKED:') FROM koth_matches m
        LEFT JOIN koth_win_history h ON h.event_id=m.id AND h.arena=m.arena
        LEFT JOIN koth_entity_names n ON n.entity_key=h.entity_key
        WHERE m.arena='koth2' AND m.origin IN ('SCHEDULED','ADMIN','PLAYER_COMMAND','GUI','FLARE')
        AND m.at>=? ORDER BY m.at DESC LIMIT 100""", (int(OPEN.timestamp()*1000),))
    for key, stamp, winner, confirmed, name, unranked in rows:
        when = datetime.fromtimestamp(stamp/1000, timezone.utc)
        if winner and winner == confirmed:
            yield victory(key, when, winner, guilds, name)
        elif not winner and not confirmed:
            yield record(key, when, "unranked" if unranked else "no-winner")


def read_database(sftp, stable):
    def check():
        if any(name.startswith("koth_stats.db-") for name in sftp.listdir("plugins/EnthusiaKOTH")):
            raise RuntimeError("KOTH has an active journal")
    check()
    data, = stable(sftp, DATABASE)
    check()
    return data


def capture(sftp, mirror, stable, guild_db):
    data = read_database(sftp, stable)
    guilds = mirror.collect_view(sftp, guild_db, lambda db: dict(db.execute("SELECT id,name FROM guilds")))
    with closing(sqlite3.connect(":memory:")) as db:
        db.deserialize(data)
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
            raise ValueError("Invalid KOTH database")
        matches = list(results(db, guilds))
    matches.extend(stops(sftp, datetime.now(EAST).date()))
    unique = {row["id"]: row for row in matches}
    return {"items": sorted(unique.values(), key=lambda row: row["at"], reverse=True)[:100]}
