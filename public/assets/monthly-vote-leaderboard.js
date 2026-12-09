import { api,el } from './community-dom.js?v=monthly-votes';
import { playerSkinUrl } from './player-skin-url.js';

const status = document.querySelector('[data-monthly-vote-status]');
const board = document.querySelector('[data-monthly-vote-rows]');
const picker = document.querySelector('[data-monthly-vote-picker]');
const select = document.querySelector('[data-monthly-vote-select]');
const monthFormat = new Intl.DateTimeFormat('en-US', {month:'long',year:'numeric',timeZone:'UTC'});

function voterRow(entry, index) {
  const rank = el('span', {class:'tag tag-gold','aria-hidden':'true',text:'#'+(index+1)});
  const avatar = el('img', {class:'px lb-head',src:playerSkinUrl(entry.name,40),
    width:40,height:40,alt:'',loading:'lazy',decoding:'async'});
  const name = el('a', {class:'identity-link',href:'/players#'+encodeURIComponent(entry.name),text:entry.name});
  const total = el('span', {text:entry.votes.toLocaleString('en-US')+(entry.votes===1?' vote':' votes')});
  return el('li', {class:'panel monthly-vote-row'},[rank,avatar,name,total]);
}

function formatMonth(month) {
  return monthFormat.format(new Date(month+'-01T00:00:00Z'));
}

function drawMonth(items, stale) {
  board.replaceChildren(...items.map(voterRow));
  board.hidden=!items.length;
  if (items.length) board.style.display='grid';
  else board.style.removeProperty('display');

  status.hidden=items.length>0 && !stale;
  if (stale) status.textContent='Vote standings are awaiting a fresh sync.';
  else if (!items.length) status.textContent='No votes recorded for '+formatMonth(select.value)+' yet.';
}

async function renderStandings() {
  try {
    const data = await api('monthly-votes',{signal:AbortSignal.timeout(7000)});
    const months = new Map([[data.month,data.items],...(data.history??[]).map(entry=>[entry.month,entry.items])]);
    select.replaceChildren(...Array.from(months.keys(),month=>el('option',{value:month,text:formatMonth(month)})));
    picker.hidden=false;
    const draw=()=>drawMonth(months.get(select.value),data.stale);
    select.addEventListener('change',draw);
    draw();
  } catch {
    status.textContent='Monthly standings are temporarily unavailable. Use /votetop month in-game.';
  }
}
if (status && board && picker && select) renderStandings();
