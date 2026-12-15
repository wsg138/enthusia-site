// Public Chapter 2 release notes supplement the October import. Staff records stay editable.
const stages = {live:'Live now', next:'Coming next', later:'Later in Chapter 2'};
function card(slug, stage, category, title, body, path = '') {
  return {kind:'roadmap', slug, title, body, category, tags:[stage, 'stage:'+stages[stage]],
    target:path ? 'https://enthusia.info/'+path : '', verification:'verified'};
}

// Sources: Phase 2 announcement, WinterFell announcement and December 11–15 changelogs.
export const chapterTwoRoadmap = [
  card('king-of-the-hill','live','pvp','King of the Hill at WinterFell',
    'Kirky won our first Guild KOTH on December 12! Regular matches roll 50/50 for Solo or Guild, with no more than two of the same type in a row. You can score even while the hill is contested. Check /koth schedule for the next fight.', 'events'),
  card('christmas-spawn-and-warzone','live','world','Christmas at Spawn',
    'Find all 25 peppermints before January 1. Use /holidays hint if you get stuck and /holidays guild to see who’s been helping your Guild. Open a door each day through December 24 with /advent.'),
  card('winter-market','live','economy','Winter Market',
    'Browse 50 stalls with /finditem. Switch between For Sale and Buy Orders, then pick a listing for directions. You can also search for Silent Snow and Forgotten Melody by name.', 'market'),
  card('guild-prestige-and-seasonal-elo','live','guilds','Guild Prestige and Mastery',
    'At level 100, open Progression to choose a perk to keep and a theme for your Hall. Work through six Prestige tiers and 30 Guild advancements.', 'prestige'),
  card('community-gallery','live','building','Community Gallery',
    'Show us your builds and mapart! Sign in to submit a screenshot. Once staff approve it, it appears in the main Gallery.', 'gallery'),
  card('minecraft-26-2','live','world','Minecraft Java 26.4',
    'The proxy, Hub, SMP and Java resource pack support 26.4. Look for the new biome and structures in fresh Overworld terrain beyond 100,000 blocks on either the X or Z axis.'),
  card('account-linking','live','world','Linked accounts and appeals',
    'Link multiple Minecraft accounts to one Discord account. Sign in with your linked account to submit a punishment appeal on the website.', 'account'),
  card('warzone-combat-updates','live','pvp','Warzone Rotators',
    'Check /warzone before you gear up. Use /warzone kits and /warzone modifiers to see which rules apply on the hill and across the Warzone.'),
  card('advancements-and-rewards','live','pvp','KOTH challenges and cosmetics',
    'Track First Ascent, Contender and Warzone Veteran with /koth challenges. Wins, scoring time, opponents and days played all count. Collect earned rewards with /koth claims.', 'achievements'),
  card('enthusiaexpress-mail','live','economy','EnthusiaExpress',
    'Send letters and packages even when your friends are offline. Catch up on announcements and changelogs with /mail inbox announcements.'),
  card('new-donor-perks','live','economy','Donor perks',
    'Devotees can put mapart on shields and Avid players can sign items. Check the Store for the full list of rank perks.'),
  card('weekend-blitz','next','pvp','Weekend Blitz',
    'Planned for Friday, December 18 at 1 PM EST. Blitz starts Guild-only, with short rounds back to back. Win the most rounds to take the series. Blitz is scheduled to replace regular KOTH Friday through Sunday.', 'events'),
  card('secret-santa','next','world','Secret Santa gift reveal',
    'Already signed up? Send your gift before December 23. Gifts will be revealed on Christmas Day.'),
  card('frontier-compatibility','next','world','Ruined Frontier',
    'Frontier is paused while we work on Java 26.4 compatibility. We haven’t announced a reopening date.'),
  card('mapart-competition','later','building','Mapart Competition',
    'Entry and voting dates are still to come. In the meantime, you can share your mapart in the Gallery.', 'gallery'),
  card('mapart-museum','later','building','Mapart Museum',
    'A permanent home for accepted community mapart. An opening date hasn’t been announced.', 'museum'),
  card('2v2-and-3v3-duels','later','pvp','Team Death Duels',
    'Duels are paused while the arena is out of the Warzone. We’re still planning 2v2 and 3v3 matches.'),
  card('events-and-the-events-hub','later','pvp','Events Hub',
    'A central place to join server events. You can already check the calendar for upcoming matches.', 'events'),
  card('crown-of-sorrow','later','pvp','Crown of Sorrow',
    'This separate quest is reserved for a future event. Regular KOTH wins won’t unlock it.'),
];

const retired = new Set(['halloween-spawn-and-warzone','halloween-build-competition']);
const imported = item => item.revision === 4 && item.updatedAt?.startsWith('2026-10-28');
const additions = new Set(['winter-market','community-gallery','account-linking','weekend-blitz',
  'secret-santa','frontier-compatibility','crown-of-sorrow']);

export function publicRoadmap(items) {
  if (!items.some(imported)) return items;
  const remaining = new Map(items.map(item => [item.slug, item]));
  const cards = [];
  for (const update of chapterTwoRoadmap) {
    const source = remaining.get(update.slug);
    if (source) {
      cards.push(imported(source) ? {...source, ...update} : source);
      remaining.delete(update.slug);
    } else if (additions.has(update.slug)) {
      cards.push(update);
    }
  }
  return cards.concat([...remaining.values()].filter(item => !retired.has(item.slug) || !imported(item)));
}
