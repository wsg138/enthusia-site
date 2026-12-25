import sqlite3
import unittest
from datetime import date
from koth_mirror import cancellations, results


class MirrorTest(unittest.TestCase):
    def test_only_explicit_console_stops(self):
        line = b"[15:05:01] [Server thread/INFO]: [Koth] The KOTH WinterFell has been forcefully ended!"
        rows = list(cancellations(b"\n".join([line, b"chat " + line, line.replace(b"15:", b"12:")]), date(2026,12,12)))
        self.assertEqual([r["at"] for r in rows], ["2026-12-12T20:05:01+00:00"])

    def test_results(self):
        db = sqlite3.connect(":memory:")
        db.executescript("""
        CREATE TABLE koth_matches(id,at,winner,arena,origin,detail);
        CREATE TABLE koth_win_history(event_id,arena,entity_key);
        CREATE TABLE koth_entity_names(entity_key,display_name);
        INSERT INTO koth_matches VALUES ('a',1797185706545,'guild:guild-id-1','koth2','SCHEDULED','private'),
        ('b',1797185706544,NULL,'koth2','ADMIN','UNRANKED:'),
        ('c',1797185706543,NULL,'koth2','SCHEDULED',''),
        ('d',1797185706542,NULL,'koth2','PRIVATE_TEST',''),
        ('e',1797185706541,'guild:unknown','koth2','ADMIN','');
        INSERT INTO koth_win_history VALUES ('a','koth2','guild:guild-id-1');
        """)
        rows = list(results(db, {"guild-id-1":"Example"}))
        self.assertEqual([r["status"] for r in rows], ["won","unranked","no-winner"])
        self.assertEqual(rows[0]["winner"], "Example")
        self.assertNotIn("guild-id-1", str(rows))
        db.close()


if __name__ == "__main__":
    unittest.main()
