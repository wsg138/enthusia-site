# Enthusia Wrapped

A personal year recap at `/wrapped/#<token>`. It is **off in production** until `WRAPPED_ENABLED` is `"true"`: the page and its API both answer 404.

- `public/assets/wrapped/wrapped-model.js` cleans a player record, decides which scenes that player earned and writes the sentences. It has no DOM code, so tests cover it directly.
- `public/assets/wrapped/wrapped-story.js` plays the scenes. `wrapped.js` loads the record, skin and icons.
- `functions/api/wrapped` returns one record for one token. The token travels in the URL fragment and an `Authorization` header, never in a URL path. The database stores only its SHA-256 hash.

## Before launch

1. Create a D1 database, bind it as `WRAPPED_DB` with `migrations_dir = "migrations/wrapped"`, and apply the migration.
2. Fill `wrapped_players` from the year-end copy. Record format: see `functions/lib/wrapped/samples.js`. Store the skin as a PNG data URI, including Bedrock skins. Never include IPs, chat, punishments, purchases or Discord details.
3. Recalculate `TYPICAL` in `wrapped-model.js` from real players. The current values are provisional.
4. Add `/wrapped` on the Minecraft server to hand out each player's link.
5. Decide on sounds. The page is silent for now: the original clips came from Minecraft, so they are not in this repository. To add sounds, load a script that sets `window.MCS` (clip name to a list of base64 audio files) at the end of `open()` in `wrapped.js`, and remove `hidden` from the `#snd` button.
6. Set `WRAPPED_ENABLED` to `"true"`.

`WRAPPED_SAMPLES="true"` also serves three made-up players at `#sample-veteran`, `#sample-new` and `#sample-bedrock`. Never set it in production.
