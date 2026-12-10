import importlib
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
feeds = importlib.import_module("export-sftp-community-feeds")


class CommunityFeedTest(unittest.TestCase):
    def test_bounties_exclude_hidden_players_and_do_not_export_setters(self):
        row = {"uuid": "44f0d972-a7aa-4145-8bc0-bdd267effed6", "name": "PlayerOne",
               "setters": [{"amount": 12, "items": [], "uuid": "private-setter",
                            "whitelist": {"uuids": [], "blacklist": False}}]}
        hidden = {**row, "name": "HiddenPlayer"}
        self.assertEqual(feeds.public_bounties([row, hidden], ["hiddenplayer"]), [
            {"id": row["uuid"], "name": row["name"], "gold": 12, "state": "open"}
        ])

    def test_quest_projection_decodes_conditions_and_applies_configured_reward(self):
        row = dict(quest_id="q", action="PLACE_BLOCKS", target_id="minecraft:block/orange_wool",
                   target_count=1600, tier="CONDITIONED", provenance_policy="ANY",
                   conditions="ABOVE_Y:LTMy", condition_type=None, condition_value=None,
                   experience_reward=500, item_rewards="", leaderboard=1, leaderboard_payouts="")
        result = feeds.quest_definition(row, 25000)
        self.assertEqual(result["description"], "Place 1,600 Orange Wool above Y=-32")
        self.assertEqual(result["targetCount"], "1600")
        self.assertEqual(result["payouts"], [{"rank": 1, "experience": 25000}])
