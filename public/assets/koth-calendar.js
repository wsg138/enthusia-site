// Public rotation from SMP EnthusiaKOTH/config.yml at 6b875183, schedule.weekly.
// These are scheduled starts only. Live cancellations and results belong to the server.
const normalFrom = Date.parse('2026-12-13T13:00:00-05:00');
const blitzFrom = Date.parse('2026-12-18T13:00:00-05:00');
const hour = 3600000;
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hourCycle: 'h23'
});
const weekend = new Set(['Fri', 'Sat', 'Sun']);
const slots = new Set(['05', '13', '21']);

export function nextKothSlots(now) {
  // Walk real hours so DST and Sunday evening's UTC date cannot shift the rotation.
  const first = Math.max(normalFrom, (Math.floor(now.getTime() / hour) + 1) * hour);
  const end = now.getTime() + 7 * 24 * hour;
  const next = new Map();
  for (let time = first; time <= end && next.size < 2; time += hour) {
    const date = new Date(time);
    const parts = Object.fromEntries(eastern.formatToParts(date).map(part => [part.type, part.value]));
    if (!slots.has(parts.hour)) continue;
    const blitz = time >= blitzFrom && weekend.has(parts.weekday);
    if (next.has(blitz)) continue;
    next.set(blitz, {
      id: blitz ? 'winterfell-blitz' : 'winterfell-koth',
      period: 'upcoming', label: 'Scheduled', timed: true, date,
      title: blitz ? 'Weekend Blitz · WinterFell' : 'King of the Hill · WinterFell',
      summary: 'Next scheduled start in your local time. Check /koth schedule in-game for changes.'
    });
  }
  return [...next.values()];
}

const labels = {active:'In progress', won:'Win', unranked:'Unranked finish', cancelled:'Cancelled', 'no-winner':'Ended without a winner'};
export function kothEntries(matches, now) {
  const rows = [];
  for (const match of matches) {
    const date = new Date(match.at);
    const live = match.status === 'active';
    if (!Object.hasOwn(labels,match.status) || !Number.isFinite(date.valueOf())) continue;
    // Live edits arrive every minute. Never extend an interrupted feed indefinitely.
    if (live && now-date > 5*60000) continue;
    rows.push({id:'koth-'+match.id, date, timed:true, period:live?'active':'past',
      title:'King of the Hill · WinterFell', label:labels[match.status],
      summary:match.status==='won' && match.winner ? 'Captured by '+match.winner : ''});
  }
  return rows;
}
