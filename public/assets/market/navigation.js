const tabs = new Map([
  ['item', 0], ['map', 1], ['stall', 1], ['owner', 1],
  ['price-tracker', 2], ['price', 2], ['market-sales-history', 2], ['stall-week', 3]
]);

export function marketRoute(hash) {
  const raw = hash.slice(1), cut = raw.indexOf('=');
  const key = cut < 0 ? raw : raw.slice(0, cut);
  if (!tabs.has(key)) return { key: 'shops', value: '', tab: 0 };
  let value = cut < 0 ? '' : raw.slice(cut + 1).split('&')[0];
  try { value = decodeURIComponent(value.replace(/\+/g, ' ')); } catch { /* preserve typed value */ }
  return { key, value, tab: tabs.get(key) };
}

export function rankingRefreshDue({ hidden, busy, elapsed }) {
  return !hidden && !busy && elapsed >= 300000;
}

export function watchRankings(button, refresh) {
  let checked = Date.now();
  const tick = () => {
    if (rankingRefreshDue({ hidden: document.hidden, busy: button.disabled, elapsed: Date.now() - checked })) refresh();
  };
  const timer = setInterval(tick, 60000);
  document.addEventListener('visibilitychange', tick);
  return {
    checked() { checked = Date.now(); },
    stop() {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    }
  };
}
