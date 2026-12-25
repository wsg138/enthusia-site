/* Hall of Prestige statues: each guild's own choice of armour, skin, plinth and title, exactly as its NPC wears them in-game.
guild.statue = { skin, title, color, plinth, armor: { head, chest, legs, feet } }, each piece { m, t, c, dye, asset }.
A piece a guild has not picked falls back to its prestige tier's armour, the rule LumaGuilds uses (HallArmorMaterial.forTier). */
import { api, el } from '../community-dom.js';
import { act, body, ROMAN } from '../page-kit.js';
const TIER = tier => tier >= 6 ? 'netherite' : tier === 5 ? 'golden' : tier >= 3 ? 'diamond' : 'iron';
/* How each Hall theme writes a guild's name, its colour, and the block under the statue. */
const THEMES = { gilded: ['\u2726 Name \u2726', '#e8b528'], ember: ['\u00bb Name \u00ab', '#ff6a2a'], winged: ['\u2766 Name \u2766', '#f4f4f4'], tidal: ['\u2248 Name \u2248', '#3d7bff'], radiant: ['\u2600 Name \u2600', '#ffe27a'], crowned: ['\u265b Name \u265b', '#a96bff'] };
export function statue(guild, cls = 'hall-statue', plinth = true) {
  const look = guild.statue ?? {};
  const equipment = () => {
    const armor = look.armor ?? {}, gear = { hand: 'item/netherite_sword' };
    for (const part of ['head', 'chest', 'legs', 'feet']) gear[part] = armor[part] ?? { m: TIER(guild.tier) };
    return gear;
  };
  const gear = equipment();
  const img = body(look.skinId || look.skin || 'Steve', cls); img.alt = guild.name + ' statue' + (look.skin ? ', ' + look.skin : ''); img.dataset.gear = JSON.stringify(gear);
  function paintStatue() {
    if (plinth) img.dataset.plinth = THEMES[look.plinth] ? look.plinth : 'plain'; if (THEMES[look.color]) img.dataset.glow = THEMES[look.color][1]; return img;
  }
  return paintStatue();
}
let feed; export const prestige = () => feed ??= api('prestige').then(data => data.guilds ?? []).catch(() => []);

const NAMES = { golden: 'Gold' }, say = text => text.split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ').replace(' Of ', ' of ');
const PART = [['head', 'Helmet'], ['chest', 'Chestplate'], ['legs', 'Leggings'], ['feet', 'Boots']];
export function outfit(guild) {
  return el('dl', { class: 'ps-worn' }, PART.map(([part, name]) => { const piece = guild.statue?.armor?.[part] ?? { m: TIER(guild.tier) }; return el('div', {}, [el('dt', { text: name }), el('dd', { text: piece.asset ? say(piece.asset) : (NAMES[piece.m] ?? say(piece.m)) + (piece.t ? ', ' + say(piece.t).toLowerCase() + ' trim in ' + say(piece.c).toLowerCase() : '') })]); }));
}
const host = document.querySelector('[data-statues]');
if (host) prestige().then(all => {
  const guilds = all.filter(guild => guild.statue);              // nothing to show until the server sends outfits
  if (!guilds.length) return;
  host.hidden = false; const list = [...guilds].sort((a, b) => a.hallRank - b.hallRank), stage = host.querySelector('.ps-stage'), more = act('btn btn-dark', 'Show all statues', () => { more.remove(); put(list.slice(3)); });
  const put = some => stage.append(...some.map(guild => {
    const theme = THEMES[guild.statue?.color], name = (THEMES[guild.statue?.title]?.[0] ?? 'Name').replace('Name', guild.name), title = el('a', { class: 'ps-name', href: '#g-' + guild.id, text: name }); if (theme) title.style.color = theme[1];
    return el('figure', { class: 'ps-one' }, [el('img', { class: 'px ps-badge', src: new URL('badge-' + guild.tier + '.png', import.meta.url).href, alt: '', width: 48, height: 48 }), el('figcaption', {}, [title, el('span', { text: 'Prestige ' + ROMAN[guild.tier] })]), statue(guild), el('details', { class: 'ps-more' }, [el('summary', { text: 'What it wears' }), outfit(guild)])]);
  }));
  put(list.slice(0, 3)); if (list.length > 3) host.append(more);
});
