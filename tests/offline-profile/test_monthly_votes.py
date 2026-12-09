from datetime import datetime, timezone
import importlib
from pathlib import Path
import sqlite3
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
export = importlib.import_module("export-sftp-monthly-votes")


class MonthlyVotesTest(unittest.TestCase):
    def test_counts_match_the_in_game_month_and_tie_breaker(self):
        capture = datetime(2026, 12, 31, 20, tzinfo=timezone.utc)
        start = int(datetime(2026, 12, 1, tzinfo=timezone.utc).timestamp())
        end = int(datetime(2027, 1, 1, tzinfo=timezone.utc).timestamp())
        with sqlite3.connect(":memory:") as db:
            db.execute("CREATE TABLE votes(id INTEGER PRIMARY KEY, player_uuid, player_name, timestamp)")
            db.executemany("INSERT INTO votes VALUES (?, ?, ?, ?)", [
                (1,"c","Outside",start-1), (2,"a","OldName",start), (3,"b","Second",start+4),
                (4,"b","Second",start+5), (5,"a","Renamed",start+9), (6,"c","NextMonth",end),
            ])
            board = export.standings(db, capture)
            self.assertEqual(board["month"], "2026-12")
            self.assertEqual(board["history"], [{"month":"2026-11","items":[{"name":"Outside","votes":1}]}])
            self.assertEqual(board["items"], [{"name":"Renamed","votes":2},{"name":"Second","votes":2}])
