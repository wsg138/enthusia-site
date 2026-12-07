from contextlib import closing, ExitStack
import importlib
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
try:
    mirror = importlib.import_module("export-sftp-guild-rosters")
except ModuleNotFoundError as error:
    if error.name not in ("apsw", "paramiko"):
        raise
    mirror = None


class File:
    def __init__(self, file):
        self.file = file
        self.seek = file.seek
        self.read = file.read

    def stat(self):
        return os.fstat(self.file.fileno())


@unittest.skipIf(mirror is None, "Install the mirror's APSW and Paramiko dependencies")
class TestSftpRoster(unittest.TestCase):
    def test_committed_wal_view_and_checkpoint_race(self):
        guild = "11111111-1111-4111-8111-111111111111"
        player = "22222222-2222-4222-8222-222222222222"
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "roster.db"
            with closing(sqlite3.connect(path)) as db:
                db.execute("PRAGMA journal_mode=WAL")
                db.executescript("""
                    CREATE TABLE guilds(id, name);
                    CREATE TABLE ranks(id, guild_id, name, priority);
                    CREATE TABLE members(player_id, guild_id, rank_id);
                """)
                db.execute("INSERT INTO guilds VALUES (?, 'Sample')", (guild,))
                db.execute("INSERT INTO ranks VALUES (1, ?, 'Owner', 0)", (guild,))
                db.execute("INSERT INTO members VALUES (?, ?, 1)", (player, guild))
                db.commit()
                with ExitStack() as files:
                    view = mirror.DatabaseView(*(File(files.enter_context(
                        Path(str(path) + suffix).open("rb", buffering=0))) for suffix in ("", "-wal", "-shm")))
                    db.execute("UPDATE ranks SET name='Founder'")
                    db.commit()
                    result = mirror.query(view, [{"id": player, "name": "SamplePlayer"}])
                    group = result["items"][0]["rankGroups"][0]
                    self.assertEqual(group, {"name": "Owner", "priority": 0, "members": ["SamplePlayer"]})
                    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                    with self.assertRaises(mirror.UnstableView):
                        view.verify()
