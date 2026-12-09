import { api,el } from './community-dom.js?v=monthly-votes';
import { playerSkinUrl } from './player-skin-url.js';

const status = document.querySelector('[data-monthly-vote-status]');
const board = document.querySelector('[data-monthly-vote-rows]');
const monthFormat = new Intl.DateTimeFormat('en-US', {month:'long',year:'numeric',timeZone:'UTC'});

function voterRow(entry, index) {
  const rank = el('span', {class:'tag tag-gold','aria-hidden':'true',
    style:'min-width:48px;text-align:center',text:'#'+(index+1)});
  const avatar = el('img', {class:'px lb-head',src:playerSkinUrl(entry.name,40),
    width:40,height:40,alt:'',loading:'lazy',decoding:'async'});
  const name = el('a', {class:'identity-link',href:'/players#'+encodeURIComponent(entry.name),
    style:'min-width:0;overflow-wrap:anywhere;font-weight:700',text:entry.name});
  const total = el('span', {text:entry.votes.toLocaleString('en-US')+(entry.votes===1?' vote':' votes')});
  return el('li', {class:'panel',style:'display:grid;grid-template-columns:auto 40px minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px 12px'},
    [rank,avatar,name,total]);
}

async function renderStandings() {
  try {
    const data = await api('monthly-votes',{signal:AbortSignal.timeout(7000)});
    const month = monthFormat.format(new Date(data.month+'-01T00:00:00Z'));
    if (!data.items.length) {
      status.textContent = data.stale ? month+' standings are awaiting a fresh sync.' : 'No votes recorded for '+month+' yet.';
      return;
    }
    status.textContent = data.stale ? month+' · Last sync is delayed' : month;
    board.replaceChildren(...data.items.map(voterRow));
    board.hidden=false;
    board.style.display='grid';
  } catch {
    status.textContent='Monthly standings are temporarily unavailable. Use /votetop month in-game.';
  }
}
if (status && board) renderStandings();
