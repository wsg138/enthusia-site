export function selectedMarketStall(stalls,params) {
  let selection=null;
  if(params.has('stall')) {
    const requested=params.get('stall').toLowerCase().replace(/\s/g,'');
    selection=stalls.find(row=>row.id.toLowerCase()===requested||('stall'+row.id.replace(/\D/g,''))===requested)??null;
  }
  if(params.has('owner')) {
    const requested=params.get('owner').toLowerCase();
    selection=playerStalls(stalls, requested)[0] ?? selection;
  }
  return selection;
}

function playerStalls(stalls, name) {
  const requested = name.toLowerCase();
  return stalls.filter(row => row.owner?.type === 'PLAYER' && row.owner.name?.toLowerCase() === requested);
}

export function connectOwnerLinks(map, page) {
  let appliedHash;
  function follow() {
    const hash = page.location.hash;
    const snapshot = map.getSnapshot();
    if (!snapshot || hash === appliedHash) return;
    appliedHash = hash;
    const params = new URLSearchParams(hash.slice(1));
    const name = params.get('owner')?.trim();
    if (!name) return;
    const matches = playerStalls(snapshot.stalls, name);
    const single = matches.length < 2 && selectedMarketStall(snapshot.stalls, params);
    if (single) map.showStall(single.id);
    else map.showOwnerStalls(name, matches);
  }
  map.subscribe(follow);
  page.addEventListener('hashchange', follow);
  follow();
}
