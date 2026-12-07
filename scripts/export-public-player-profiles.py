"""Project public gameplay data from private Enthusia SMP snapshots."""
import argparse
import collections
import datetime as dt
import gzip
import json
import re
import sqlite3
import tarfile
import uuid
import zipfile
from pathlib import Path, PurePosixPath


LIFETIME = re.compile(
    r"^\('([a-f0-9-]{36})','(\d{4}-\d\d-\d\d)[^']*','[^']*','[^']*',(\d+),(\d+),(\d+)\)[,;]\s*$"
)
VANILLA = re.compile(r"^minecraft:([a-z0-9_]+)$")
ADVANCEMENT = re.compile(r"^minecraft:(story|nether|end|adventure|husbandry)/([a-z0-9_]+)$")
ROLE_FORMATTING = re.compile(
    r"</?!?(?:[a-z][a-z0-9_-]*|#[0-9a-f]{6})(?::[^<>]*)?>"
    r"|(?:\u00a7x(?:\u00a7[0-9a-f]){6}|&x(?:&[0-9a-f]){6})"
    r"|[&\u00a7]#[0-9a-f]{6}|^[ \t]*#[0-9a-f]{6}|[&\u00a7][0-9a-fk-orx]",
    re.IGNORECASE,
)
COUNTERS = {
    "deaths": "deaths", "playerKills": "player_kills", "mobKills": "mob_kills",
    "jumps": "jump", "fishCaught": "fish_caught", "villagerTrades": "traded_with_villager",
    "animalsBred": "animals_bred", "raidsWon": "raid_win",
    "walkedCm": "walk_one_cm", "sprintedCm": "sprint_one_cm", "flownCm": "aviate_one_cm",
    "swumCm": "swim_one_cm", "damageDealtTenths": "damage_dealt",
    "damageTakenTenths": "damage_taken", "sneakTicks": "sneak_time",
}
CATEGORIES = {
    "mined": "mined", "crafted": "crafted", "used": "used", "broken": "broken",
    "pickedUp": "picked_up", "dropped": "dropped", "mobsDefeated": "killed",
    "killedBy": "killed_by",
}
RANKS = {
    "active-owner": "Founder", "owner": "Founder", "active-developer": "Developer",
    "developer": "Developer", "developer-founder": "Developer",
    "admin": "Admin", "admin-founder": "Admin", "mod": "Moderator", "mod-founder": "Moderator",
    "event": "Event Team", "event-founder": "Event Team", "builder": "Builder",
    "builder-founder": "Builder", "helper": "Helper", "helper-founder": "Helper",
    "media": "Media", "media-founder": "Media", "glorious-founders": "Glorious",
    "glorious": "Glorious", "devotee-founder": "Devotee", "devotee": "Devotee",
    "avid-founder": "Avid", "avid": "Avid", "default": "Member",
}
SUPPORTER = {"Avid", "Devotee", "Glorious"}


def read_lifetime(path):
    active = False
    players = {}
    with path.open(encoding="utf-8") as source:
        for line in source:
            if line.startswith("INSERT INTO "):
                active = line.startswith("INSERT INTO \x60lifetime_agg\x60")
                continue
            if not active:
                continue
            row = LIFETIME.fullmatch(line)
            if not row or row[1] in players:
                raise ValueError("Invalid or duplicate lifetime aggregate")
            players[row[1]] = {
                "firstJoined": row[2],
                **dict(zip(("activeMinutes", "afkMinutes", "totalMinutes"), map(int, row.group(3, 4, 5)))),
            }
            active = not line.rstrip().endswith(";")
    if active or not players:
        raise ValueError("Lifetime aggregates are missing or incomplete")
    return players


def count(value):
    return value if type(value) is int and 0 <= value <= 2_147_483_647 else 0


def project_game_stats(snapshot):
    source = snapshot["stats"]
    custom = source.get("minecraft:custom", {})
    metrics = {label: count(custom.get("minecraft:" + key)) for label, key in COUNTERS.items()}
    categories = {}
    for label, key in CATEGORIES.items():
        rows = [(match[1], count(value)) for item, value in source.get("minecraft:" + key, {}).items()
                if (match := VANILLA.fullmatch(item))]
        rows.sort(key=lambda row: (-row[1], row[0]))
        categories[label] = {
            "total": sum(value for _, value in rows),
            "top": [row for row in rows if row[1] > 0][:5],
        }
    return {**metrics, "categories": categories}


def read_world(path):
    data = collections.defaultdict(dict)
    with tarfile.open(path, "r:gz") as archive:
        for entry in archive:
            file = PurePosixPath(entry.name)
            folder = file.parent.name
            if not entry.isfile() or file.suffix != ".json" or folder not in {"stats", "advancements"}:
                continue
            if entry.size > 2_000_000:
                raise ValueError("Unexpected size for a player record")
            player = str(uuid.UUID(file.stem))
            record = json.load(archive.extractfile(entry))
            if folder == "stats":
                data[player]["stats"] = project_game_stats(record)
            else:
                data[player]["advancements"] = sorted(
                    key.removeprefix("minecraft:") for key, value in record.items()
                    if ADVANCEMENT.fullmatch(key) and isinstance(value, dict) and value.get("done") is True
                )
    return data


def read_guilds(path):
    grouped = collections.defaultdict(list)
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        total = db.execute("SELECT COUNT(*) FROM members").fetchone()[0]
        rows = db.execute("""
            SELECT m.player_id, g.id, g.name, COALESCE(p.current_level, g.level), r.name
            FROM members m JOIN guilds g ON g.id=m.guild_id
            JOIN ranks r ON r.id=m.rank_id AND r.guild_id=g.id
            LEFT JOIN guild_progression p ON p.guild_id=g.id
            ORDER BY g.name, g.id
        """).fetchall()
        if not total or total != len(rows):
            raise ValueError("The guild roster has incomplete membership links")
        for player, guild, name, level, role in rows:
            grouped[str(uuid.UUID(player))].append({
                "id": str(uuid.UUID(guild)), "name": name[:96], "level": level,
                "role": ROLE_FORMATTING.sub("", role).strip()[:48],
            })
    return grouped


def read_ranks(path, now):
    with gzip.open(path, "rt", encoding="utf-8") as source:
        export = json.load(source)
    weights = {
        group: max((int(n["key"][7:]) for n in value["nodes"]
                    if re.fullmatch(r"weight\.\d+", n.get("key", ""))), default=0)
        for group, value in export["groups"].items() if group in RANKS
    }
    ranks = {}
    for id, user in export["users"].items():
        groups = {"default"}
        for node in user["nodes"]:
            group = node.get("key", "").removeprefix("group.")
            if node.get("type") != "inheritance" or node.get("value") is not True or group not in weights:
                continue
            if node.get("context") or node.get("expiry", 0) and node["expiry"] <= now:
                continue
            groups.add(group)
        labels = list(dict.fromkeys(RANKS[group] for group in sorted(groups, key=lambda key: (-weights.get(key, 0), key))))
        rank = labels[0]
        ranks[str(uuid.UUID(id))] = (rank, [label for label in labels if label in SUPPORTER])
    return ranks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("playtime", "world", "guilds", "ranks", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--captured-at", required=True)
    parser.add_argument("--minecraft-client", type=Path)
    args = parser.parse_args()
    captured = dt.datetime.fromisoformat(args.captured_at.replace("Z", "+00:00"))
    if captured.utcoffset() is None or args.output.resolve() in {
        path.resolve() for path in (args.playtime, args.world, args.guilds, args.ranks)
    }:
        parser.error("Provide a timezone and use a separate output path")
    lifetime = read_lifetime(args.playtime)
    world = read_world(args.world)
    guilds = read_guilds(args.guilds)
    ranks = read_ranks(args.ranks, captured.timestamp())
    titles = {}
    if args.minecraft_client:
        with zipfile.ZipFile(args.minecraft_client) as client:
            lang = json.loads(client.read("assets/minecraft/lang/en_us.json"))
        advancements = {key for row in world.values() for key in row.get("advancements", [])}
        titles = {
            key: title for key in sorted(advancements)
            if (title := lang.get("advancements." + key.replace("/", ".") + ".title"))
        }
    header = json.dumps(captured.isoformat())
    with args.output.open("w", encoding="utf-8") as out:
        out.write(f"// Generated by scripts/export-public-player-profiles.py.\nexport const capturedAt = {header};\n")
        out.write(f"export const advancementTitles = {json.dumps(titles, separators=(',', ':'))};\nexport default {{\n")
        for player, playtime in sorted(lifetime.items()):
            rank, supporter = ranks.get(player, ("Member", []))
            row = {"playtime": playtime, "rank": rank, "supporterRanks": supporter,
                   "guilds": guilds.get(player, []), **world.get(player, {})}
            out.write(f"  {json.dumps(player)}: {json.dumps(row, separators=(',', ':'))},\n")
        out.write("};\n")
    print(f"Public coverage across {len(lifetime)} players")
    for data, label in [(world, "world stats and advancements"), (guilds, "in a guild"), (ranks, "explicit network ranks")]:
        print(f"{label}: {len(lifetime.keys() & data.keys())}")


if __name__ == "__main__":
    main()
