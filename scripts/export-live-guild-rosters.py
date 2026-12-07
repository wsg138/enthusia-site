"""Read a consistent LumaGuilds roster and emit only public profile data."""
import argparse
from collections import defaultdict
from datetime import datetime, timezone
import importlib
import json
from pathlib import Path
import sqlite3
import sys
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
import uuid

formatting = importlib.import_module("export-public-player-profiles").ROLE_FORMATTING


def capture_connection(db, players):
    names = {str(uuid.UUID(player["id"])): player["name"] for player in players}
    captured_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    entries = {
        guild_id: {"id": str(uuid.UUID(guild_id)), "name": name, "members": 0, "rankGroups": []}
        for guild_id, name in db.execute("SELECT id, name FROM guilds ORDER BY id")
    }
    groups = {}
    for rank_id, guild_id, label, position in db.execute(
        "SELECT id, guild_id, name, priority FROM ranks ORDER BY priority, name COLLATE NOCASE, id"
    ):
        group = {"name": formatting.sub("", label).strip()[:48], "priority": position, "members": []}
        groups[guild_id, rank_id] = group
        entries[guild_id]["rankGroups"].append(group)
    seen = defaultdict(set)
    for player_id, guild_id, rank_id in db.execute("SELECT player_id, guild_id, rank_id FROM members"):
        entry = entries[guild_id]
        group = groups[guild_id, rank_id]
        entry["members"] += 1
        name = names.get(str(uuid.UUID(player_id)))
        if name and name.casefold() not in seen[guild_id]:
            group["members"].append(name)
            seen[guild_id].add(name.casefold())
    return {"kind": "guild-rosters", "generatedAt": captured_at, "items": list(entries.values())}


def capture(database, players):
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        return capture_connection(db, players)


def public_players(origin):
    site = urlsplit(origin)
    if site.scheme != "https" or not site.hostname or site.username or site.password or site.path not in ("", "/"):
        raise ValueError("Use an HTTPS website origin")
    request = Request(f"https://{site.netloc}/api/community/players",
                      headers={"User-Agent": "EnthusiaRosterPublisher/1.0", "Accept": "application/json"})
    with urlopen(request, timeout=15) as response:
        payload = json.loads(response.read(20_000_000))
    players = payload["items"]
    if not players:
        raise ValueError("The public player directory returned no identities")
    return players


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("site", help="HTTPS origin of the public player directory")
    args = parser.parse_args()
    json.dump(capture(args.database, public_players(args.site)), sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
