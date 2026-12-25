/* Home: the latest fact on each picture tile, and small price lines on the market tiles. Every tile already works without this. */
import { api } from './community-dom.js';
import { day, fullLevel, tier, ROMAN } from './page-kit.js';
import { hallItems, hallTitle, trophyDate } from './halloffame-model.js';
import { applyMarketHistory } from './market/history-model.js';
const say = (key, text) => { const node = document.querySelector('[data-hm="' + key + '"]'); if (node && text) node.textContent = text; };
const quietly = run => run().catch(() => { /* the tile keeps its own line */ });
quietly(async () => { const top = (await api('guilds')).items.filter(guild => Number.isFinite(guild.level)).sort((a, b) => fullLevel(b) - fullLevel(a))[0]; if (top) say('guilds', '#1 ' + top.name + ', level ' + fullLevel(top) + (tier(top) ? ' (Prestige ' + ROMAN[tier(top)] + ')' : '')); });
quietly(async () => {
  const won = hallItems((await api('halloffame')).items, 'Trophy wall').map(item => ({ ...hallTitle(item), date: trophyDate(item) })).filter(one => one.date && one.winner && !/to be decided/i.test(one.winner)).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (won) say('hall', 'Latest: ' + won.winner + ', ' + won.event);
});
quietly(async () => { const last = (await api('timeline')).items.filter(item => item.date && Date.parse(item.date) <= Date.now()).sort((a, b) => b.date.localeCompare(a.date))[0]; if (last) say('timeline', day(last.date, false) + ': ' + last.title); });

/* ---- price lines ---- */
const strip = document.getElementById('mi-strip'), NS = 'http://www.w3.org/2000/svg';
function line(item, colour) {
  const values = item.days.map(entry => entry.avg).filter(Number.isFinite); if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'polyline');
  svg.setAttribute('viewBox', '0 0 112 32'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'hm-line'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Price over the last ' + values.length + ' days');
  for (const [key, value] of Object.entries({ points: values.map((v, i) => (2 + i / (values.length - 1) * 108).toFixed(1) + ',' + (29 - (v - lo) / (hi - lo || 1) * 26).toFixed(1)).join(' '), fill: 'none', stroke: colour, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' })) path.setAttribute(key, value);
  svg.append(path); return svg;
}
async function lines() {
  const model = window.EnthusiaMarketDesignModel;
  for (const tile of strip.querySelectorAll('.mi-strip-tile')) {
    const way = tile.querySelector('.mi-up,.mi-down'), lookup = () => way && model?.items?.find(entry => entry.name === tile.querySelector('.mi-strip-big')?.textContent); const item = lookup(); if (!item || tile.querySelector('.hm-line')) continue;
    tile.href = 'market.html#price=' + encodeURIComponent(item.name);
    if (!item.days?.length && item.key) try { applyMarketHistory(item, (await api('insights?view=history&item=' + encodeURIComponent(item.key))).history); } catch { continue; }
    const sparkline = () => item.days?.length && !tile.querySelector('.hm-line') && line(item, way.classList.contains('mi-up') ? '#2d6b1c' : '#b3201a'); const drawn = sparkline(); if (drawn) tile.append(drawn);
  }
}
if (strip) { new MutationObserver(lines).observe(strip, { childList: true }); lines(); }
