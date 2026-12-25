import { marketDayKey, marketDayStart, marketWeekKey } from '../../../public/assets/market/eastern-week.js';
import { hasMarketAwardStorage } from './sales-generation-fence.js';

const launch = '2026-07-09';

function periodBounds(period, date, now) {
  if (period === 'all') {
    if (date) throw new Error('invalid_market_date');
    return [launch, null];
  }
  if (!['day', 'week', 'month'].includes(period)) throw new Error('invalid_market_period');
  const format = period === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (date && !format.test(date)) throw new Error('invalid_market_date');
  const today = marketDayKey(now);
  let day = period === 'month' ? (date ?? today.slice(0, 7)) + '-01' : date ?? today;
  day = period === 'week' ? marketWeekKey(day) : marketDayKey(day);
  const next = new Date(day + 'T00:00:00Z');
  if (period === 'month') next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + (period === 'week' ? 7 : 1));
  return [day, next.toISOString().slice(0, 10)];
}

async function verifiedCoverage(db, start, end, mode) {
  if (!await hasMarketAwardStorage(db)) return false;
  const missing = mode === 'guild' ? "OR (a.category='guild' AND s.guild='')" : '';
  const evidence = await db.prepare(`SELECT 1 AS verified FROM market_award_coverage c
    JOIN market_generation_state g ON g.id=1 AND g.mode='active' AND g.generation=c.generation
    JOIN community_snapshots feed ON feed.kind='sales_coverage'
      AND json_extract(feed.payload,'$.awardReady')=1 AND json_extract(feed.payload,'$.generation')=c.generation
    WHERE c.id=1 AND c.capture_from<=? AND c.captured_through>=? AND NOT EXISTS (
      SELECT 1 FROM market_stall_sales s LEFT JOIN market_stall_owners a ON a.sale_id=s.id
      WHERE s.occurred_at>=? AND s.occurred_at<? AND (a.sale_id IS NULL OR s.stall='' ${missing})
    )`).bind(start,end,start,end).first();
  return evidence?.verified === 1;
}

export async function readMarketLeaderboard(db, params, now = new Date()) {
  const period = params.get('period') ?? 'week';
  const mode = params.get('mode') ?? 'stall';
  if (mode !== 'guild' && mode !== 'stall') throw new Error('invalid_market_mode');
  const [day, next] = periodBounds(period, params.get('date') ?? undefined, now);
  const start = marketDayStart(day < launch ? launch : day).toISOString();
  const calendarEnd = next ? marketDayStart(next).toISOString() : null;
  const through = now.toISOString();
  const end = calendarEnd && calendarEnd < through ? calendarEnd : through;
  const ledger=mode==='stall'?'market_stall_sales':'market_sales';
  const [ranked, total, coverageComplete] = await Promise.all([
    db.prepare(`SELECT ${mode} AS name,SUM(gold) AS gold,COUNT(DISTINCT NULLIF(stall,'')) AS stalls
      FROM ${ledger} WHERE occurred_at>=? AND occurred_at<? AND ${mode}<>''
      GROUP BY ${mode} ORDER BY gold DESC,${mode} ASC LIMIT 50`).bind(start,end).all(),
    db.prepare(`SELECT COUNT(*) AS recordedSales,COUNT(*) FILTER(WHERE ${mode}<>'') AS attributedSales,
      MIN(occurred_at) FILTER(WHERE ${mode}<>'') AS firstAttributedAt
      FROM ${ledger} WHERE occurred_at>=? AND occurred_at<?`).bind(start,end).first(),
    calendarEnd && end === calendarEnd && start < end ? verifiedCoverage(db,start,end,mode) : false,
  ]);
  return {period,mode,day,next,coverageComplete,...total,leaders:ranked.results};
}
