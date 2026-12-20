import {api, el} from '../community-dom.js?v=lifetime-sales';
import {saleItemName} from './history-model.js?v=price-history';

function setupHistory(root) {
  const section = root?.getElementById('market-sales-history');
  const toggle = root?.getElementById('market-sales-history-link');
  if (!section || !toggle || root.documentElement.hasAttribute('data-preview-root')) return;
  let initialized = false;
  function expand(open) {
    section.hidden = !open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent = open ? 'Hide lifetime sales' : 'Browse lifetime sales';
    if (open && !initialized) {
      initialized = true;
      initSalesHistory();
    }
  }
  function followHistoryLink() {
    if (location.hash !== '#market-sales-history') return;
    expand(true);
    section.scrollIntoView();
  }
  toggle.addEventListener('click',()=>expand(section.hidden));
  window.addEventListener('hashchange',followHistoryLink);
  followHistoryLink();
}

function initSalesHistory() {
  const byId = key => document.getElementById('market-sales-' + key);
  const source = byId('source'), status = byId('status'), coverage = byId('coverage');
  const results = byId('results'), rows = byId('rows'), pagination = byId('pagination');
  const prev = byId('prev'), next = byId('next'), retry = byId('retry');
  const numbers = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});
  const dates = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeZone: 'UTC'});
  let page = 1, requestId = 0;

  async function load(requestedPage) {
    const id = ++requestId;
    const dataset = source.value;
    page = requestedPage;
    status.textContent = 'Loading sales history…';
    results.hidden = pagination.hidden = retry.hidden = true;
    const recovered = dataset === 'recovered';
    coverage.textContent = recovered
      ? 'Backup records lack verified tracker eligibility and sale-time stall attribution. These totals are shown separately from the website ledger.'
      : 'Coverage is partial. Dates with no records may have missing sales.';
    try {
      const query = new URLSearchParams({view: 'lifetime-sales', source: dataset, page: String(requestedPage)});
      const data = await api('insights?' + query);
      if (id !== requestId) return;
      const date = day => dates.format(Date.parse(day + 'T00:00:00Z'));
      status.textContent = data.transactions
        ? `${numbers.format(data.transactions)} sales recorded from ${date(data.firstDay)} to ${date(data.lastDay)}.`
        : 'No sales are available in these records yet.';
      const totalLabel = recovered ? 'Recorded total' : 'Raw gold';
      byId('total-label').textContent = totalLabel;
      rows.replaceChildren(...data.rows.map(row => el('tr', {role: 'row'}, [
        el('td', {role: 'cell'}, [el('span', {text: saleItemName(row.item)}), el('small', {text: date(row.day)})]),
        ...[['Sales', row.transactions], ['Items', row.quantity], [totalLabel, row.total]].map(([label, value]) =>
          el('td', {role: 'cell'}, [
            el('span', {class: 'mi-sales-metric', 'aria-hidden': 'true', text: label}),
            el('span', {text: numbers.format(value)}),
          ])),
      ])));
      results.hidden = data.rows.length === 0;
      pagination.hidden = page === 1 && !data.hasMore;
      byId('page').textContent = 'Page ' + page;
      prev.disabled = page === 1;
      next.disabled = !data.hasMore;
    } catch {
      if (id !== requestId) return;
      status.textContent = 'Couldn’t load sales history.';
      retry.hidden = false;
    }
  }

  source.addEventListener('change', () => load(1));
  prev.addEventListener('click', () => load(page - 1));
  next.addEventListener('click', () => load(page + 1));
  retry.addEventListener('click', () => load(page));
  load(1);
}

if (typeof document !== 'undefined') setupHistory(document);
