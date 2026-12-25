"""Read public guild quest and bounty data over the existing SMP SFTP mirror."""

import base64
from datetime import datetime, timezone
import importlib
import json
import math
import sys
import time


GUILD_DB = "plugins/LumaGuilds/lumaguilds.db"
BOUNTY_ROOT = "plugins/NotBounties/"
QUEST_ACTIONS = {
    "KILL_PLAYERS": ("Kill", "iron_sword"), "KILL_MOBS": ("Kill", "iron_sword"),
    "HARVEST_CROPS": ("Harvest", "iron_hoe"), "MINE_BLOCKS": ("Mine", "iron_pickaxe"),
    "PLACE_BLOCKS": ("Place", "bricks"), "CRAFT_ITEMS": ("Craft", "crafting_table"),
    "SMELT_ITEMS": ("Smelt", "furnace"), "FISH": ("Catch", "fishing_rod"),
    "ENCHANT_ITEMS": ("Enchant", "enchanting_table"), "DEPOSIT_BANK": ("Deposit", "gold_ingot"),
    "WIN_WARS": ("Win", "nether_star"),
}


def utc(timestamp):
    return datetime.fromtimestamp(timestamp / 1000, timezone.utc).isoformat()


def read_file(sftp, path, limit=2_000_000):
    with sftp.open(path, "rb") as stream:
        stream.settimeout(30)
        content = stream.read(limit + 1)
    if not content or len(content) > limit:
        raise ValueError(f"Invalid size for {path}")
    return content


def stable_files(sftp, *paths):
    for attempt in range(4):
        files = [read_file(sftp, path) for path in paths]
        if files == [read_file(sftp, path) for path in paths]:
            return files
        time.sleep(attempt + 1)
    raise RuntimeError("The public feed source files changed during capture")


def public_cash_amount(setter):
    if setter["items"] or setter["whitelist"]["uuids"]:
        return 0
    amount = setter["amount"]
    if type(amount) not in (int, float) or not math.isfinite(amount) or amount < 0:
        raise ValueError("Invalid NotBounties amount")
    return amount


def public_bounties(records, hidden_names):
    if not (isinstance(records, list) and isinstance(hidden_names, list)):
        raise ValueError("Invalid NotBounties snapshot")
    hidden = {name.casefold() for name in hidden_names}
    rows = []
    for record in records:
        if record["name"].casefold() in hidden:
            continue
        gold = math.fsum(map(public_cash_amount, record["setters"]))
        if gold > 0:
            rows.append({"id": record["uuid"], "name": record["name"], "gold": gold, "state": "open"})
    return rows


def bounty_feed(sftp, yaml):
    config, money, databases, currency, source = stable_files(
        sftp, BOUNTY_ROOT + "config.yml", BOUNTY_ROOT + "settings/money.yml",
        BOUNTY_ROOT + "settings/databases.yml", "plugins/EnthusiaCurrency/config.yml",
        BOUNTY_ROOT + "data/bounties.json")
    config, money, databases, currency = map(yaml.safe_load, (config, money, databases, currency))
    payment = money["currency"]
    if (payment["override-vault"] is not False or payment["manual-economy"] != "AUTOMATIC"
            or payment["object"] != "%vault_eco_balance%" or payment["bounty-items"]["mode"] != "DENY"
            or currency["currency"]["material"] != "RAW_GOLD" or config["bounty-expire"]["time"] != -1
            or databases["auto-connect-interval"] != 0):
        raise ValueError("The SMP bounty currency, expiration or storage configuration has changed")
    return {"items": public_bounties(json.loads(source), config["hide-stats"]), "limited": True}


def label(value):
    return value.rsplit("/", 1)[-1].rsplit(":", 1)[-1].replace("_", " ").replace("-", " ").title()


def decode(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()


def pairs(raw):
    return [part.split(":", 1) for part in (raw or "").split(",") if part]


def condition_text(kind, value):
    if kind in ("X_WITHIN", "Z_WITHIN"):
        center, radius = value.split(":", 1)
        return f"within {radius} blocks of {kind[0]}={center}"
    if kind in ("ABOVE_Y", "BELOW_Y"):
        return f"{kind.split('_')[0].lower()} Y={value}"
    if kind == "WITHOUT_ELYTRA":
        return "without Elytra"
    prefix = {"IN_DIMENSION": "in", "IN_BIOME": "in", "WITH_TOOL": "using",
              "WITHOUT_TOOL": "without", "USING_TRANSPORT": "using"}[kind]
    return f"{prefix} {label(value)}"


def quest_objective(row):
    action, target_id = row["action"], row["target_id"]
    verb, icon = QUEST_ACTIONS[action]
    target = label(target_id)
    if action == "FISH" and target == "Any":
        target = "Any Fish"
    target = {"KILL_PLAYERS": "Players", "DEPOSIT_BANK": "Gold Ore", "WIN_WARS": "Wars"}.get(action, target)
    conditions = quest_conditions(row)
    description = f"{verb} {row['target_count']:,} {target}"
    if conditions:
        description += " " + " and ".join(conditions)
    if action == "MINE_BLOCKS" and row["provenance_policy"] == "NATURAL_ONLY":
        description += " (blocks placed by players don't count)"
    return f"{verb} {target}", description, icon, conditions


def quest_conditions(row):
    if row["conditions"]:
        return [condition_text(kind, decode(value)) for kind, value in pairs(row["conditions"])]
    if row["condition_type"]:
        return [condition_text(row["condition_type"], row["condition_value"] or "")]
    return []


def quest_payouts(row, winner_xp):
    payouts = [{"rank": int(rank), "experience": int(xp)} for rank, xp in pairs(row["leaderboard_payouts"])]
    if row["leaderboard"] and not payouts and winner_xp > 0:
        return [{"rank": 1, "experience": winner_xp}]
    return payouts


def quest_definition(row, winner_xp):
    name, description, icon, conditions = quest_objective(row)
    rewards = []
    for amount, encoded in pairs(row["item_rewards"]):
        item = decode(encoded)
        rewards.append({"item": item, "name": label(item), "amount": int(amount)})
    return {"id": row["quest_id"], "name": name, "description": description,
            "action": row["action"], "tier": row["tier"], "icon": icon, "targetCount": str(row["target_count"]),
            "experienceReward": row["experience_reward"], "conditions": conditions,
            "provenance": row["provenance_policy"], "itemRewards": rewards,
            "leaderboard": bool(row["leaderboard"]), "payouts": quest_payouts(row, winner_xp), "standings": []}


def quest_snapshot(db, config):
    active = db.execute("SELECT week_id, starts_at, ends_at FROM weekly_quest_sets WHERE active=1").fetchone()
    if active is None:
        return {"currentWeekId": None, "items": [], "limited": True}
    week_id, starts_at, ends_at = active
    cursor = db.execute("""SELECT quest_id, action, target_id, target_count, tier, provenance_policy,
        conditions, condition_type, condition_value, experience_reward, item_rewards, leaderboard, leaderboard_payouts
        FROM weekly_quest_definitions WHERE week_id=? ORDER BY quest_order, quest_id""", (week_id,))
    quests = {}
    for row in cursor:
        names = [column[0] for column in cursor.description]
        definition = quest_definition(dict(zip(names, row)), config["leaderboard_winner_xp"])
        quests[definition["id"]] = definition
    guilds = {}
    for quest_id, guild_id, name, count, claimed, delivered in db.execute("""WITH ranks AS (
        SELECT p.quest_id, p.guild_id, g.name, p.current_count, p.claimed, p.reward_delivered,
            ROW_NUMBER() OVER (PARTITION BY p.quest_id ORDER BY p.current_count DESC, p.guild_id) AS rank
        FROM guild_quest_progress p JOIN guilds g ON g.id=p.guild_id WHERE p.week_id=?
        ) SELECT quest_id, guild_id, name, current_count, claimed, reward_delivered FROM ranks
        WHERE rank<=50 ORDER BY quest_id, rank""", (week_id,)):
        if quest_id not in quests:
            continue
        guilds[guild_id] = {"id": guild_id, "name": name}
        standings = quests[quest_id]["standings"]
        standings.append({"guildId": guild_id, "rank": len(standings) + 1, "count": str(count),
                          "claimed": bool(claimed), "rewardDelivered": bool(delivered)})
    return {"currentWeekId": week_id, "limited": True,
            "items": [{"id": week_id, "startsAt": utc(starts_at), "endsAt": utc(ends_at),
                       "fullSetBonusExperience": config["full_set_bonus_xp"],
                       "guilds": list(guilds.values()), "quests": list(quests.values())}]}


def main(kind):
    import yaml

    mirror = importlib.import_module("export-sftp-guild-rosters")
    started = datetime.now(timezone.utc).isoformat()
    with mirror.connect() as sftp:
        if kind == "guildquests":
            progression, = stable_files(sftp, "plugins/LumaGuilds/progression.yml")
            config = yaml.safe_load(progression)["quests"]
            data = mirror.collect_view(sftp, GUILD_DB, lambda db: quest_snapshot(db, config))
        elif kind == "market-cards":
            import market_cards
            data = market_cards.capture(sftp, mirror)
        elif kind == "koth":
            import koth_mirror
            data = koth_mirror.capture(sftp, mirror, stable_files, GUILD_DB)
            started = datetime.now(timezone.utc).isoformat()
        elif kind == "bounties":
            data = bounty_feed(sftp, yaml)
        else:
            raise ValueError("Unrecognized feed")
    json.dump({"kind": kind, "schemaVersion": 1, "generatedAt": started, **data}, sys.stdout,
              separators=(",", ":"), allow_nan=False)


if __name__ == "__main__":
    main(sys.argv[1])
