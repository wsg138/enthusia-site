-- Keep variant revenue outside the material ledger used by charts and alerts.
CREATE TABLE IF NOT EXISTS market_modified_sales (
  id TEXT PRIMARY KEY NOT NULL,
  stall TEXT NOT NULL CHECK(length(stall)>0),
  guild TEXT NOT NULL,
  item TEXT NOT NULL CHECK(substr(item,1,8)='variant_'),
  quantity REAL NOT NULL CHECK(quantity>0),
  gold REAL NOT NULL CHECK(gold>0),
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS market_modified_time ON market_modified_sales(occurred_at);
CREATE TABLE IF NOT EXISTS market_modified_owners (
  sale_id TEXT PRIMARY KEY REFERENCES market_modified_sales(id),
  category TEXT NOT NULL CHECK(category IN ('player','guild')),
  owner_id TEXT NOT NULL, owner_name TEXT NOT NULL, representative_uuid TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS market_stall_sales AS
  SELECT id,stall,guild,item,quantity,gold,occurred_at FROM market_sales
  UNION ALL
  SELECT id,stall,guild,item,quantity,gold,occurred_at FROM market_modified_sales;
CREATE VIEW IF NOT EXISTS market_stall_owners AS
  SELECT sale_id,category,owner_id,owner_name,representative_uuid FROM market_sale_award_owners
  UNION ALL
  SELECT sale_id,category,owner_id,owner_name,representative_uuid FROM market_modified_owners;
CREATE TRIGGER IF NOT EXISTS market_variant_unique BEFORE INSERT ON market_modified_sales
WHEN EXISTS(SELECT 1 FROM market_sales WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'sale already priced'); END;
CREATE TRIGGER IF NOT EXISTS market_material_unique BEFORE INSERT ON market_sales
WHEN EXISTS(SELECT 1 FROM market_modified_sales WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'sale already ranked'); END;
