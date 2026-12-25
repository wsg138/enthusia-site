// One match a day at 3 PM Eastern: King of the Hill on weekdays, Weekend Blitz from Friday to Sunday.
// These are scheduled starts only. Live cancellations and results belong to the server.
const START = '15', WEEKEND = new Set(['Fri', 'Sat', 'Sun']), hour = 3600000;
const eastern = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });

/* The next start of each kind. */
export function nextKothSlots(now) {
  // Walk real hours so daylight saving cannot shift the start.
  const next = new Map(), first = (Math.floor(now.getTime() / hour) + 1) * hour;
  for (let time = first; time <= first + 8 * 24 * hour && next.size < 2; time += hour) {
    const date = new Date(time), parts = Object.fromEntries(eastern.formatToParts(date).map(part => [part.type, part.value]));
    if (parts.hour !== START) continue;
    const blitz = WEEKEND.has(parts.weekday);
    if (!next.has(blitz)) next.set(blitz, { id: blitz ? 'winterfell-blitz' : 'winterfell-koth', period: 'upcoming', label: 'Scheduled', timed: true, date,
      title: blitz ? 'Weekend Blitz · WinterFell' : 'King of the Hill · WinterFell',
      summary: (blitz ? 'Friday to Sunday' : 'Monday to Thursday') + ' at 3 PM Eastern, shown in your local time. Check /koth schedule in-game for changes.' });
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
