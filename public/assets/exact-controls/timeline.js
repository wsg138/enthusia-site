/* Timeline controls: one chapter at a time, small entries on one line, search across everything. */
function navigationValues(self, st, v) {
  const on = c => c ? "true" : "false", show = c => c ? "" : "hide";
  ['Play', 'World', 'Comm', 'News'].forEach(function (name) {
    v['m' + name + 'Open'] = on(st.menu === name);
    v['m' + name + 'Show'] = show(st.menu === name);
    v['tog' + name] = function () { self.setState({ menu: st.menu === name ? '' : name }); };
  });
  v.mobOpen = on(!!st.mob);
  v.mobCls = st.mob ? 'open' : '';
  v.togMob = function () { self.setState({ mob: !st.mob }); };
}

class Component extends window.DesignController {
renderVals() {
  const self = this, st = Object.assign({ menu: '' }, this.state || {}), v = {}, big = st.big || {};
  navigationValues(self, st, v);
  for (let n = 0; n < 10; n++) {
    v['z' + n] = big[n] ? 'big' : '';
    v['zoom' + n] = function () { self.setState({ big: Object.assign({}, big, { [n]: !big[n] }) }); };
  }
  return v;
}
}

(function () {
  const element = name => document.querySelector('[data-tl-' + name + ']');
  const bar = document.querySelector('.tl-bar');
  if (!bar) { window.EnthusiaDesign.mount(Component, {}); return; }

  const HERE = document.currentScript?.src || new URL('assets/exact-controls/timeline.js', location.href).href;
  const ART = new URL('../market/minecraft/vanilla/textures/', HERE), SHOTS = new URL('../screenshots/', HERE);

  /* An item for each entry: the first match on its title, or else one for its type, so new entries always get one. */
  function entryIcons() { return [
      [/chapter 2 launches/i, "block/jack_o_lantern"], [/full release/i, "block/grass_block_side"], [/end fight test|guilds form/i, "item/end_crystal"], [/end fight|end event/i, "../../../../ui/dragon-egg"],
      [/touch grass/i, "block/grass_block_side"], [/death duels and/i, "item/paper"], [/death duel/i, "item/diamond_sword"], [/gold farm/i, "block/raw_gold_block"], [/raw gold|bank/i, "item/raw_gold"],
      [/asgard raids/i, "block/tnt_side"], [/boopgang raid night/i, "item/netherite_sword"], [/boopgang raid/i, "item/diamond_axe"], [/against everyone/i, "item/mace"], [/vibe raids/i, "item/trident"], [/raid on|last raids/i, "block/tnt_side"],
      [/siege|betrayal/i, "item/crossbow_standby"], [/declaration|chapter 2 announced/i, "item/goat_horn"], [/war begins/i, "item/netherite_sword"], [/truce|allies/i, "item/lead"], [/enemies/i, "item/iron_sword"], [/level 100/i, "item/nether_star"],
      [/rebuilds|builders/i, "item/brick"], [/branch/i, "item/wheat_seeds"], [/guilds for everyone/i, "item/diamond_chestplate"], [/guild stalls/i, "item/name_tag"],
      [/rotator|extended|release date/i, "item/clock_00"], [/moved/i, "item/recovery_compass_16"], [/advertisement event/i, "item/gold_ingot"], [/advertisement|discord created/i, "item/bell"], [/stress test/i, "item/dragon_breath"], [/closed beta/i, "item/redstone"],
      [/one year/i, "item/cake"], [/1,000/i, "item/totem_of_undying"], [/august update/i, "item/experience_bottle"], [/website|resource pack/i, "item/painting"], [/maintenance|beta closes/i, "item/barrier"], [/auction|store/i, "item/emerald"], [/market delayed/i, "block/barrel_side"], [/market/i, "item/chest_minecart"],
      [/media event winner/i, "item/golden_helmet"], [/media/i, "item/spyglass"], [/playtest/i, "item/firework_rocket"], [/autoclicker/i, "item/iron_pickaxe"], [/clients/i, "block/crafting_table_front"], [/tournament/i, "item/diamond_helmet"], [/founder|tester/i, "item/name_tag"],
      [/piecloak/i, "item/pumpkin_pie"], [/wiki/i, "item/writable_book"], [/nether/i, "block/netherrack"], [/eyes of ender/i, "item/ender_eye"], [/host/i, "block/beacon"], [/1\.21/i, "item/diamond_spear"], [/koth/i, "item/golden_helmet"], [/polls/i, "item/paper"], [/plan/i, "item/filled_map"], [/introduced/i, "item/campfire"], [/final open beta/i, "item/snowball"], [/open beta/i, "block/carved_pumpkin"]
    ];
  }
  const ITEMS = entryIcons();
  const BY_KIND = { milestone: "item/nether_star", event: "item/firework_rocket", update: "item/writable_book", guild: "item/iron_sword", community: "item/cake" };
  /* Gallery screenshots whose own caption describes the entry. Entries that already carry a screenshot keep it. */
  const MORE_SHOTS = new Map([['Guilds form for the End fight', ['slide-11', 'ScarEye banner']], ['Raid on ScarEye', ['slide-18', 'ScarEye base']], ['1.21.11 update', ['slide-02', 'First Survival Games']], ['Guild KOTH and combat logging', ['slide-05', 'Open Beta KOTH arena']]]);
  /* Milestones and anything with a picture are always shown in full, and so are these. */
  const BIG = new Set(['The End Fight', 'First PvP Tournament', 'The gold farm raid', 'Last raids of Chapter 1', 'The ScarEye War begins', 'The first truce']);
  const make = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
  const button = (cls, text, act) => { const node = make('button', cls, text); node.type = 'button'; node.addEventListener('click', act); return node; };

  const eras = [...document.querySelectorAll('.tl > .era')];
  const rows = new Map();
  eras.forEach(function (era) {
    const list = era.querySelector('.era-list'), flow = make('div', 'tl-flow');
    list.hidden = true; list.after(flow);
    list.querySelectorAll('li[data-api-record]').forEach(function (node) {
      const title = node.querySelector('h3').textContent, kind = node.querySelector('.tag').textContent, date = node.querySelector('.ev-date'), more = MORE_SHOTS.get(title);
      const row = {
        era: era.dataset.era, title, label: kind, kind: kind.toLowerCase(),
        date: date.querySelector('b').textContent, year: date.querySelector('span').textContent,
        /* The import note about approximate dates is for editors, not readers. */
        body: (node.querySelector('.ev-text > p')?.textContent ?? '').replace(/\s*Approximate period:.*?not a confirmed exact date\./s, ''),
        notes: [...node.querySelectorAll('.timeline-release li')].map(item => item.textContent),
        shots: [...node.querySelectorAll('.ev-card img')].map(image => ({ src: image.src, text: image.alt }))
      };
      if (!row.shots.length && more) row.shots.push({ src: new URL(more[0] + '.webp', SHOTS).href, text: more[1] });
      row.art = (ITEMS.find(entry => entry[0].test(title)) || [0, BY_KIND[row.kind] || BY_KIND.update])[1];
      row.big = row.kind === 'milestone' || row.shots.length > 0 || BIG.has(title);
      row.text = [title, kind, row.body, row.date, row.year].join(' ').toLowerCase();
      rows.set(node, row);
    });
  });
  const all = [...rows.values()];
  window.EnthusiaDesign.mount(Component, {});

  const item = row => { const image = make('img', 'px'); image.src = new URL(row.art + '.png', ART).href; image.alt = ''; image.width = image.height = 16; return image; };
  const slot = row => { const node = make('span', 'slot tl-slot'); node.setAttribute('aria-hidden', 'true'); node.append(item(row)); return node; };
  const when = row => make('p', 'tl-when', row.date + ' \u2022 ' + row.label);
  function words(row) {
    const box = make('div', 'tl-words'); box.append(make('p', '', row.body));
    if (row.notes.length) {
      const more = make('details', 'tl-notes'), list = make('ul');
      row.notes.forEach(note => list.append(make('li', '', note)));
      more.append(make('summary', '', 'Release details'), list); box.append(more);
    }
    return box;
  }
  function bigCard(row) {
    const card = make('article', row.shots.length ? 'panel tl-pic' : 'tip fret-sm tl-red');
    if (row.shots.length) {
      const top = make('div', 'tl-shot'), head = make('div', 'tl-cap'), image = make('img');
      let at = 0;
      const show = () => { image.src = row.shots[at].src; image.alt = row.shots[at].text; };
      show(); head.append(make('span', 'tag tag-gold', row.date + ' ' + row.year), make('h3', '', row.title));
      top.append(image, head);
      if (row.shots.length > 1) {
        const next = button('btn btn-gold tl-flip', '1 / ' + row.shots.length, function () { at = (at + 1) % row.shots.length; show(); next.textContent = at + 1 + ' / ' + row.shots.length; });
        next.setAttribute('aria-label', 'Next picture of ' + row.title); top.append(next);
      }
      card.append(top, words(row));
    } else {
      const head = make('div', 'tl-head'), text = make('div');
      text.append(when(row), make('h3', '', row.title)); head.append(slot(row), text);
      card.append(head, words(row));
    }
    return card;
  }
  function oneCard(row) {
    const card = make('article', 'panel tl-one'), text = make('div');
    text.append(when(row), make('h3', '', row.title), words(row)); card.append(slot(row), text);
    return card;
  }
  /* A run of small entries becomes a row of item slots with one story open under it. */
  function bag(run) {
    const box = make('div', 'panel tl-bag'), grid = make('div', 'tl-slots'), story = make('div', 'tl-story'), foot = make('div', 'tl-foot'), count = make('span');
    grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Smaller moments'); story.setAttribute('aria-live', 'polite');
    let at = 0;
    const slots = run.map((row, i) => { const node = button('slot tl-slot', '', () => pick(i)); node.setAttribute('aria-label', row.title); node.title = row.title; node.append(item(row)); return node; });
    const step = by => pick((at + by + run.length) % run.length);
    const back = button('chip', '\u2039', () => step(-1)), next = button('chip', 'Next \u203a', () => step(1));
    back.setAttribute('aria-label', 'Previous');
    function pick(i) {
      at = i; const row = run[i];
      slots.forEach((node, n) => node.setAttribute('aria-pressed', String(n === i)));
      story.replaceChildren(when(row), make('h3', '', row.title), words(row));
      count.textContent = i + 1 + ' of ' + run.length;
    }
    grid.append(...slots); foot.append(count, back, next); box.append(grid, story, foot); pick(0);
    return box;
  }

  const chips = [...bar.querySelectorAll('[data-chapter]')], search = element('search'), kind = element('kind'), names = new Map(chips.map(chip => [chip.dataset.chapter, chip.textContent]));
  let chapter = 'ch2', before = 'ch2', newest = true, list = false;
  const filtering = () => search.value.trim() !== '' || kind.value !== 'all';

  function turn() {
    const host = element('turn'); host.replaceChildren();
    if (chapter === 'all') return;
    const order = [...document.querySelectorAll('.tl > .era')].map(era => era.dataset.era), at = order.indexOf(chapter);
    [[at - 1, 'btn btn-dark', '\u2039 '], [at + 1, 'btn btn-red', '']].forEach(function (side) {
      const key = order[side[0]]; if (!key) return;
      host.append(button(side[1], side[2] + names.get(key) + (side[2] ? '' : ' \u203a'), function () {
        choose(key);
        const head = document.getElementById(key).querySelector('h2'); head.tabIndex = -1; head.focus({ preventScroll: true });
        document.getElementById(key).scrollIntoView();
      }));
    });
  }
  function draw() {
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const fits = row => (kind.value === 'all' || row.kind === kind.value) && terms.every(term => row.text.includes(term));
    const inside = row => chapter === 'all' || row.era === chapter;
    const pool = all.filter(inside), shown = pool.filter(fits).length, spread = list || (filtering() && shown <= 8);
    eras.forEach(function (era) {
      const mine = [...era.querySelectorAll('li[data-api-record]')].map(node => rows.get(node)).filter(row => inside(row) && fits(row)), parts = [];
      let run = [];
      const flush = () => { if (run.length) parts.push(...(spread || run.length === 1 ? run.map(oneCard) : [bag(run)])); run = []; };
      mine.forEach(row => { if (row.big) { flush(); parts.push(bigCard(row)); } else run.push(row); });
      flush();
      era.hidden = !mine.length;
      era.querySelector('.tl-flow').replaceChildren(...parts);
    });
    chips.forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.chapter === chapter)));
    element('count').textContent = filtering() ? shown + ' of ' + pool.length + ' match' : shown + ' entries';
    element('clear').hidden = !filtering();
    element('empty').hidden = shown !== 0;
    element('open').textContent = list ? 'Item view' : 'List view';
    turn();
  }
  function choose(key) {
    chapter = key; if (!filtering()) before = key;
    history.replaceState(null, '', '#' + key);
    draw();
  }
  /* A search or type looks through every chapter first; picking a chapter then narrows it. */
  let was = false;
  function filter() {
    const now = filtering();
    if (now && !was) chapter = 'all';
    if (!now && was) chapter = before;
    was = now; draw();
  }

  chips.forEach(chip => chip.addEventListener('click', () => choose(chip.dataset.chapter)));
  search.addEventListener('input', filter);
  kind.addEventListener('change', filter);
  element('clear').addEventListener('click', function () { search.value = ''; kind.value = 'all'; filter(); search.focus(); });
  element('open').addEventListener('click', function () { list = !list; draw(); });
  element('order').addEventListener('click', function () { newest = !newest; window.EnthusiaHistoryOrder(newest ? 'newest' : 'oldest'); element('order').textContent = newest ? 'Oldest first' : 'Newest first'; draw(); });
  function follow() { const key = location.hash.slice(1);
    if (key.startsWith('find=')) { kind.value = 'all'; search.value = decodeURIComponent(key.slice(5)); was = false; filter(); bar.scrollIntoView(); return; }
  if (names.has(key)) { search.value = ''; kind.value = 'all'; was = false; choose(key); } }
  window.addEventListener('hashchange', follow);
  draw(); follow();
})();
