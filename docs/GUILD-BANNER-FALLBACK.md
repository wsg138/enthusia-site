# Guild banner fallback

SPEAR scope: if the guild directory lacks a banner, use only a validated public market banner matched by guild UUID; preserve existing banners and fail safely on unavailable or conflicting data. Do not infer prestige, ELO, member names or server availability.

Evidence: on 28 October the live guild directory returned Vibe level 100, 24 members and no banner; public Market stall 7 returned the same guild UUID with a black/yellow banner. The checked-in server-side join produces the expected banner from those two public captures, but the live response lacked it; whether this is caused by deployment configuration or a failed optional fetch is unproven. A browser-side fallback uses the public market endpoint with no credentials. The market may not cover guilds with no market stall, and full profiles still require an authoritative guild export.

Focused tests cover exact UUID, preserving supplied designs, conflicting/invalid banners and player owners. Real public captures produced Vibe, WeOnTop and Asgard banner matches locally. A sample-only preview provides available and unavailable states. No project EARS/state helpers were found; no production change was made.

## December 2026 recovery

The public directory was limited to 50 guilds with no banner designs. The live Market supplied two designs. The December 4 SMP database backup contained 171 guilds and 26 serialized Minecraft banner items in the legacy guild column. The dedicated banner table in that backup was empty. Other nonempty legacy values were plain text.

The backup projection stores only the guild UUID, base dye, and ordered pattern and dye pairs. It excludes the original item data and other guild fields. The limited directory uses the live leaderboard or Market design first, then the saved design matched by guild UUID. Market cards can also look up a saved design for an owner outside the limited directory. The authenticated full directory remains the source for current data once connected.

The regression and Market tests verify matching by UUID, precedence for live designs, and missing designs staying unavailable. The backup is dated and cannot reflect banner edits made after December 4. This recovery does not change the SMP database or require a restart.
