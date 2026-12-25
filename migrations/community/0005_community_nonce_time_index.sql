-- Keep the producer nonce cleanup indexed. The ingest path deletes nonces
-- older than 24 hours on every push (~1,700 pushes/day); without this index
-- each delete full-scans community_nonces, which was the dominant share of
-- the enthusia-community D1 rows-read burn (Dec 2026).
-- Applied live to production on 2026-12-21 ahead of this file; commit this
-- migration into wsg138/enthusia-site under migrations/community/ so a
-- database rebuild keeps the index.
CREATE INDEX IF NOT EXISTS community_nonces_time ON community_nonces(occurred_at);
