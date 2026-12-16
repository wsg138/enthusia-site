import sqlite3
import unittest
from datetime import datetime
from market_cards import summaries


class Cards(unittest.TestCase):
    def test_closed_week(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
        CREATE TABLE website_public_sales(sale_id INTEGER, stall_id TEXT, item_key TEXT,
            quantity INTEGER,raw_gold INTEGER,occurred_at INTEGER);
        CREATE TABLE shop_transactions(id INTEGER PRIMARY KEY, buyer TEXT, created_at INTEGER);
        """)
        start = int(datetime.fromisoformat("2026-03-02T05:00:00+00:00").timestamp()*1000)
        end = start + 167*3600000  # spring forward
        for index, (stall, item, n, gold, buyer, at) in enumerate([
            ("stall15","diamond",2,5,1,start), ("stall15","diamond",3,7,1,start+20),
            ("stall15","apple",5,10,2,start+40), ("stall15","dirt",1,3,3,start+60),
            ("stall15","emerald",2,2,3,end-1), ("stall15","stone",30,200,4,end),
            ("stall8","stone",10,25,5,start)]):
            db.execute("INSERT INTO website_public_sales VALUES (?,?,?,?,?,?)",
                       (index,stall,item,n,gold,at))
            db.execute("INSERT INTO shop_transactions VALUES (?,?,?)",
                       (index, f"12340000-0000-4000-8000-{buyer:012d}", at))
        now = datetime.fromtimestamp(end/1000)
        rows = summaries(db, now.astimezone())
        self.assertEqual(rows, [dict(week="2026-03-02", stall="stall15", quantity=13,
                                     gold=27, buyers=3, best=["diamond", "apple", "emerald"])])
        db.execute("DELETE FROM shop_transactions WHERE id=1")
        self.assertIsNone(summaries(db, now.astimezone())[0]["buyers"])


if __name__ == "__main__":
    unittest.main()
