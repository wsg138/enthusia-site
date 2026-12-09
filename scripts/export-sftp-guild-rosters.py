"""Project the roster through read-only SFTP range reads of the Bloom SQLite WAL view."""
import base64
from contextlib import closing, contextmanager, ExitStack
from functools import lru_cache
import hashlib
import importlib
import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import time
from urllib.parse import urlsplit

import apsw
import paramiko

export = importlib.import_module("export-live-guild-rosters")
DATABASE = "plugins/LumaGuilds/lumaguilds.db"
BLOCK = 64 * 1024
MAX_READ = 24 * 1024 * 1024


class UnstableView(Exception):
    pass


def read_at(file, offset, length):
    file.seek(offset)
    content = file.read(length)
    if len(content) != length:
        raise UnstableView("The SQLite view was truncated during capture")
    return content


def index_header(file):
    raw = read_at(file, 0, 132)
    if raw[:48] != raw[48:96] or struct.unpack_from("<I", raw)[0] != 3007000 or raw[12] != 1:
        raise UnstableView("SQLite WAL index header is changing or unsupported")
    return raw


def checksum(data, endian, state=(0, 0)):
    first, second = state
    for left, right in struct.iter_unpack(endian + "II", data):
        first = (first + left + second) & 0xffffffff
        second = (second + right + first) & 0xffffffff
    return first, second


def wal_pages(wal, index, page_size, frame_count):
    if not frame_count:
        return {}
    frame_size = 24 + page_size
    if 32 + frame_count * frame_size > MAX_READ:
        raise UnstableView("SQLite WAL exceeds the capture limit")
    data = read_at(wal, 0, 32 + frame_count * frame_size)
    magic, version, wal_page_size = struct.unpack_from(">III", data)
    endian = "<" if magic == 0x377f0682 else ">"
    salts = data[16:24]
    state = checksum(data[:24], endian)
    if magic not in (0x377f0682, 0x377f0683) or version != 3007000 or wal_page_size != page_size:
        raise UnstableView("Unsupported SQLite WAL format")
    if salts != index[32:40] or state != struct.unpack_from(">II", data, 24):
        raise UnstableView("SQLite WAL header does not match the index")
    pages = {}
    for offset in range(32, len(data), frame_size):
        page, commit_size = struct.unpack_from(">II", data, offset)
        contents = data[offset + 24:offset + frame_size]
        state = checksum(contents, endian, checksum(data[offset:offset + 8], endian, state))
        if page < 1 or data[offset + 8:offset + 16] != salts or state != struct.unpack_from(">II", data, offset + 16):
            raise UnstableView("SQLite WAL frame failed validation")
        pages[page - 1] = contents
    if not commit_size or commit_size != struct.unpack_from("<I", index, 20)[0]:
        raise UnstableView("SQLite WAL did not end on the indexed commit")
    if state != struct.unpack_from("<II", index, 24):
        raise UnstableView("SQLite WAL commit checksum does not match the index")
    return pages


class DatabaseView:
    def __init__(self, main, wal, shm):
        self.main, self.wal, self.shm = main, wal, shm
        self.header = read_at(main, 0, 100)
        if self.header[:16] != b"SQLite format 3\x00" or self.header[18:20] != b"\x02\x02":
            raise UnstableView("Expected a SQLite database in WAL mode")
        self.page_size = int.from_bytes(self.header[16:18], "big") or 65536
        if self.page_size == 1:
            self.page_size = 65536
        self.index = index_header(shm)
        self.frames, page_count = struct.unpack_from("<II", self.index, 16)
        self.main_size = main.stat().st_size
        self.size = page_count * self.page_size if self.frames else self.main_size
        self.pages = wal_pages(wal, self.index, self.page_size, self.frames)
        self.total = 0
        self.block = lru_cache(maxsize=128)(self.read_block)

    def read_block(self, start):
        length = min(BLOCK, self.main_size - start)
        self.total += length
        if self.total > MAX_READ:
            raise UnstableView("SQLite page reads exceeded the capture limit")
        return read_at(self.main, start, length)

    def read(self, amount, offset):
        end = offset + amount
        if end > self.size:
            raise apsw.IOError("Read outside the captured SQLite view")
        chunks = []
        while offset < end:
            page, in_page = divmod(offset, self.page_size)
            take = min(end - offset, self.page_size - in_page)
            if page in self.pages:
                chunks.append(self.pages[page][in_page:in_page + take])
            else:
                start = offset // BLOCK * BLOCK
                take = min(take, BLOCK - (offset - start))
                chunk = self.block(start)[offset - start:offset - start + take]
                if len(chunk) != take:
                    raise UnstableView("Missing database page in SQLite capture")
                chunks.append(chunk)
            offset += take
        return b"".join(chunks)

    def verify(self):
        latest = index_header(self.shm)
        if not self.frames:
            if latest[:48] != self.index[:48] or read_at(self.main, 0, 100) != self.header:
                raise UnstableView("SQLite changed during a capture with an empty WAL")
            return
        backfill, attempted = (struct.unpack_from("<I", latest, offset)[0] for offset in (96, 128))
        if latest[32:40] != self.index[32:40] or max(backfill, attempted) > self.frames:
            raise UnstableView("SQLite reset or checkpointed past the captured commit")
        if struct.unpack_from("<I", latest, 16)[0] < self.frames:
            raise UnstableView("SQLite WAL moved behind the captured commit")


def query_view(view, project):
    class ReadFile(apsw.VFSFile):
        def xRead(self, amount, offset):
            return view.read(amount, offset)

        def xFileSize(self):
            return view.size

        def xDeviceCharacteristics(self):
            return apsw.SQLITE_IOCAP_IMMUTABLE

    with tempfile.TemporaryDirectory() as folder:
        stub = Path(folder) / "reader.db"
        stub.touch()

        class ReadVFS(apsw.VFS):
            def xOpen(self, name, flags):
                if not flags[0] & apsw.SQLITE_OPEN_MAIN_DB:
                    raise apsw.CantOpenError("Ancillary files are disabled for the SQLite view")
                return ReadFile("", str(stub), flags)

        vfs = ReadVFS("bloom-roster", "")
        try:
            with closing(apsw.Connection(stub.as_uri() + "?immutable=1", vfs="bloom-roster",
                                        flags=apsw.SQLITE_OPEN_READONLY | apsw.SQLITE_OPEN_URI)) as db:
                db.execute("PRAGMA trusted_schema=OFF")
                db.execute("PRAGMA query_only=ON")
                result = project(db)
            view.verify()
            return result
        finally:
            vfs.unregister()


def query(view, players):
    return query_view(view, lambda db: export.capture_connection(db, players))


def collect_view(sftp, database, project):
    for attempt in range(6):
        try:
            with ExitStack() as stack:
                files = [stack.enter_context(sftp.open(database + suffix, "rb")) for suffix in ("", "-wal", "-shm")]
                for file in files:
                    file.settimeout(30)
                return query_view(DatabaseView(*files), project)
        except (UnstableView, apsw.CorruptError, apsw.IOError, FileNotFoundError) as error:
            if attempt == 5:
                raise RuntimeError("No verifiable SQLite WAL view was available") from error
            time.sleep(attempt + 1)


def collect(sftp, players):
    return collect_view(sftp, DATABASE, lambda db: export.capture_connection(db, players))


@contextmanager
def connect():
    address = urlsplit("//" + os.environ["BLOOM_SFTP_HOST"].removeprefix("sftp://").strip().rstrip(":"))
    port = int(os.getenv("BLOOM_SFTP_PORT", "").strip() or address.port or 2022)
    expected = os.getenv("BLOOM_ROSTER_HOST_KEY", "")
    with paramiko.Transport((address.hostname, port)) as transport:
        transport.start_client(timeout=15)
        fingerprint = "SHA256:" + base64.b64encode(hashlib.sha256(
            transport.get_remote_server_key().asbytes()).digest()).decode().rstrip("=")
        if sys.argv[1:] == ["--fingerprint"]:
            print(fingerprint)
            yield None
            return
        if fingerprint != expected:
            raise RuntimeError("Bloom SFTP host key did not match the pinned key")
        transport.auth_password(os.environ["BLOOM_SFTP_USER"], os.environ["BLOOM_SFTP_PASSWORD"], fallback=False)
        with paramiko.SFTPClient.from_transport(transport) as sftp:
            yield sftp


def main():
    with connect() as sftp:
        if sftp is not None:
            players = export.public_players("https://enthusia.info")
            json.dump(collect(sftp, players), sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
