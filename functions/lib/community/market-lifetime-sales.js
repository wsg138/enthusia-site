import { easternSaleDaySql } from './market-history.js';
import { recoveredSales } from './market-recovered-sales.js';

const launchDay = '2026-07-09';
const launchMidnight = launchDay + 'T04:00:00.000Z';
const pageSize = 25;
const recoverySummary = {
  firstDay: recoveredSales.at(-1).day,
  lastDay: recoveredSales[0].day,
  transactions: recoveredSales.reduce((count, row) => count + row.transactions, 0),
};

export async function readLifetimeSales(db, params) {
  const source = params.get('source') ?? 'recorded';
  const requestedPage = params.get('page') ?? '1';
  if (!['recorded', 'recovered'].includes(source)) throw new Error('invalid_sales_source');
  if (!/^[1-9]\d{0,3}$/.test(requestedPage)) throw new Error('invalid_sales_page');
  const page = Number(requestedPage);
  const offset = (page - 1) * pageSize;
  let rows, summary;

  if (source === 'recovered') {
    rows = recoveredSales.slice(offset, offset + pageSize + 1);
    summary = recoverySummary;
  } else {
    const through = new Date().toISOString();
    const [summaryResult, data] = await Promise.all([
      db.prepare(`SELECT MIN(${easternSaleDaySql}) AS firstDay, MAX(${easternSaleDaySql}) AS lastDay, COUNT(*) AS transactions
        FROM market_sales WHERE occurred_at >= ? AND occurred_at <= ?`).bind(launchMidnight, through).first(),
      db.prepare(`SELECT ${easternSaleDaySql} AS day, item, COUNT(*) AS transactions, SUM(quantity) AS quantity, SUM(gold) AS total
        FROM market_sales WHERE occurred_at >= ? AND occurred_at <= ?
        GROUP BY day, item ORDER BY day DESC, item ASC LIMIT ? OFFSET ?`).bind(launchMidnight, through, pageSize + 1, offset).all(),
    ]);
    rows = data.results;
    summary = summaryResult;
  }

  return {source, page, launchDay, ...summary, coverageComplete: false,
    rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize};
}
