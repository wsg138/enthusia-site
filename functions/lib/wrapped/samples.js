// Made-up players for testing the page. Served only where WRAPPED_SAMPLES is "true".
const everyDoor = Array.from({length: 25}, (_, i) => i + 1);
export const SAMPLES = Object.freeze({
  'sample-veteran': {v: 1, demo: true, name: 'SampleVeteran', skin: '/assets/wrapped/skins/zuri.png', hours: 1874.4, activeHours: 1102, activeRank: 7,
    flown: 4215, sprinted: 1630, walked: 412, swum: 38, minedTotal: 486230, placed: 98100, kills: 213, deaths: 164, deathsByPlayers: 71, hoursAlive: 41,
    beds: 96, jumps: 702418, letters: 31, reputation: 12, sold: 88, sightings: 5, hills: 3, pumpkins: 31, peppermints: 25,
    doors: everyDoor.filter(door => ![4, 17].includes(door)), santa: true, egg: true, firstDay: true, firstLight: true,
    mined: [['stone', 171400], ['deepslate', 140220], ['netherrack', 61030], ['diamond_ore', 1204]],
    pickedUp: [['cobblestone', 160220], ['cobbled_deepslate', 133870], ['raw_gold', 22410], ['ender_pearl', 3120], ['golden_carrot', 2904]],
    duels: {fought: 42, won: 27, lost: 13, drew: 2}, guild: {name: 'Sample Guild', level: 112}},
  'sample-new': {v: 1, demo: true, name: 'SampleNewbie', slim: true, skin: '/assets/wrapped/skins/alex.png', hours: 2.6, activeHours: 2.1,
    flown: 0, sprinted: 4.2, walked: 2.8, swum: .3, minedTotal: 214, placed: 61, kills: 0, deaths: 4, deathsByPlayers: 1, beds: 0, jumps: 640,
    mined: [['oak_log', 88], ['dirt', 74], ['stone', 52]], pickedUp: [['oak_log', 90], ['rotten_flesh', 12], ['bread', 9]]},
  'sample-bedrock': {v: 1, demo: true, name: '.SampleBedrock19', skin: '/assets/wrapped/skins/steve.png', hours: 143, activeHours: 97,
    flown: 212, sprinted: 188, walked: 96, swum: 11, minedTotal: 20411, placed: 41870, kills: 1, deaths: 58, deathsByPlayers: 22, hoursAlive: 9,
    beds: 4, jumps: 61230, letters: 1, sightings: 1, pumpkins: 1, peppermints: 9, doors: [5, 6, 9, 12],
    mined: [['deepslate', 9100], ['oak_leaves', 5202], ['sand', 3300], ['white_wool', 88]],
    pickedUp: [['cobbled_deepslate', 9004], ['sand', 3411], ['iron_ingot', 870], ['white_wool', 402], ['bamboo', 77]],
    guild: {name: 'Sample <b>& Co', level: 14}}
});
