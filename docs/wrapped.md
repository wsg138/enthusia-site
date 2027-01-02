# Enthusia Wrapped

A personal year recap at `/wrapped/#<code>`. It is **off in production** until `WRAPPED_ENABLED` is `"true"`: the page and its API both answer 404.

- `public/assets/wrapped/wrapped-model.js` cleans a player record, decides which scenes that player earned and writes the sentences. It has no DOM code, so tests cover it directly.
- `public/assets/wrapped/wrapped-story.js` plays the scenes. `wrapped.js` loads the record, skin and icons.
- `functions/api/wrapped` returns one record for one code. The code travels in the URL fragment and an `Authorization` header, never in a URL path. The database stores only its SHA-256 hash.
- Codes are 12 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, shown as `ABCD-EFGH-JKLM`. Players can open a link or type the code at `/wrapped`; case, spaces and dashes do not matter. The hash is lower-case hex SHA-256 of the 12 upper-case characters without dashes, and the server plugin must compute the same one.

- `public/assets/wrapped/vendor/sounds.js` holds sound clips from Minecraft. It loads after the first scene, and players can turn sound off with the header button.

## Before launch

1. The D1 database `enthusia-wrapped` is bound as `WRAPPED_DB` for production only, and its migration is already applied. It holds real player records, so never bind it to a preview or development site. Use `WRAPPED_SAMPLES` there instead.
2. Fill `wrapped_players` from the year-end copy. Record format: see `functions/lib/wrapped/samples.js`. Store the skin as a PNG data URI, including Bedrock skins. Never include IPs, chat, punishments, purchases or Discord details.
3. `TYPICAL` in `wrapped-model.js` is set from the final 2026 records: lightly rounded medians among players with 10 or more hours who did the activity. `sold` is set below its median of 114 so that some players are The Merchant. Recalculate these values for a new year.
4. Staff run `/wrapped export` on the Minecraft server. It writes `wrapped-2026-hashes.csv` with `player_uuid,token_hash`, which fills `token_hash` in `wrapped_players`. The codes themselves are not in it.
5. Set `WRAPPED_ENABLED` to `"true"`.

`WRAPPED_SAMPLES="true"` also serves three made-up players at `#sample-veteran`, `#sample-new` and `#sample-bedrock`. Never set it in production.
