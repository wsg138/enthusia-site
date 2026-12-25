/* Market insights (Stall of the Week + Price Tracker). Stand-in data; the real page loads the same shapes from the market API.
   Builds everything with createElement/textContent, so it needs no inline script or innerHTML. */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var itemAssetBase = new URL("./", document.currentScript.src);
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "class") el.className = attrs[k];
      else el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }
  function s(tag, attrs) {
    var el = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function $(id) { return document.getElementById(id); }

  function gold(n) {
    if (n >= 100) return n.toLocaleString("en-US",{maximumFractionDigits:2});
    if (n >= 10) return n.toFixed(1);
    return n.toFixed(2);
  }
  function pct(p) {
    if(p===null||p===undefined)return "Unavailable";
    var v = Math.round(p * 10) / 10;
    return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  }
  function dir(p) { return p > 0.05 ? "up" : p < -0.05 ? "down" : "flat"; }
  function day(d) { return MONTHS[d.getUTCMonth()] + " " + d.getUTCDate(); }
  function head(name, size, cls) {
    if (!model.preview && window.EnthusiaMarketHistory.marketStallLabel(name)!==name) {
      return h("img", { class: "px " + (cls || ""), width: size, height: size, alt: "", src: new URL("unowned-stall.svg", itemAssetBase).href });
    }
    var img = h("img", { class: "px " + (cls || ""), width: size, height: size, alt: "" });
    img.src = "/api/player-skin?" + new URLSearchParams({player:name,size});
    return img;
  }

  function stallVisual(stallId) {
    var fallback = head(stallId, 40, "sm");
    if (model.preview) return fallback;
    var host = h("span", {class: "mi-stall-avatar", "data-leader-stall": stallId, title: "Current stall owner"}, [fallback]);
    window.EnthusiaMarketMap?.renderStallOwnerVisual?.(host, stallId);
    return host;
  }

  /* ---------- stand-in data ---------- */

  var model=window.EnthusiaMarketDesignModel;
  var winners=model.winners, live=model.live, items=model.items;
  /* ---------- week helpers ---------- */

  function weekStart(offsetWeeks) {
    return window.EnthusiaMarketHistory.marketWeekStart(window.EnthusiaMarketHistory.marketWeekKey(model.preview?new Date():model.currentWeek,offsetWeeks));
  }
  function range(offsetWeeks) {
    var a = weekStart(offsetWeeks), b = new Date(a); b.setUTCDate(b.getUTCDate() + 6);
    return day(a) + " - " + day(b);
  }
  function daysLeft() {
    var n = new Date(), end = weekStart(1);
    return Math.max(0, Math.ceil((end - n) / 86400000));
  }

  /* ---------- map link ---------- */

  // Names -> the real stall ids, filled in once the market snapshot has loaded.
  var ownerStall = {}, guildStall = {}, knownStalls = new Set();
  function sid(name) { return model.preview ? ownerStall[name] || guildStall[name] || "" : window.EnthusiaMarketHistory.marketStallId(name,knownStalls); }
  function displayName(name) { return model.preview ? name : window.EnthusiaMarketHistory.marketStallLabel(name); }
  function sl(name) { var m = sid(name).match(/\d+/); return m ? "Stall " + m[0] : "Stall"; }
  function showOnMap(id) { if (id && window.EnthusiaMarketMap) window.EnthusiaMarketMap.showStall(id); }
  function mapButton(name, cls) {
    var b = h("button", { class: "btn " + (cls || "btn-gold"), type: "button", text: "Show on the map" });
    b.disabled = !sid(name);
    b.addEventListener("click", function () { showOnMap(sid(name)); });
    return b;
  }

  /* ---------- Stall of the Week ---------- */

  function cardData(row) {
    var stall = window.EnthusiaMarketMap?.getSnapshot()?.stalls.find(st=>st.id===row.name);
    var record = row.category === "guild" ? null : winners.find(w=>w.name===row.name && w.week===row.week);
    return window.EnthusiaMarketWeeklyCard({...record,...row},stall);
  }

  function appendStats(el,row) {
    if (Number.isFinite(row.buyers)) {
      el.appendChild(h("p",{text:row.buyers.toLocaleString("en-US") + (row.buyers===1 ? " unique buyer" : " unique buyers")}));
    }
    if (row.best?.length) el.appendChild(h("p",{text:"Best sellers: " + row.best.map(item=>item[0]).join(", ")}));
  }

  function renderWeeklyFeature(el) {
    var feature = window.EnthusiaMarketHistory.marketWeeklyFeature(model, model.weeklyAward);
    var stall = feature.stall;
    if (!stall) {
      el.replaceChildren(h("p", {text:"There’s no weekly stall leader to display yet."}));
      return;
    }
    var labels = {winner:"CONFIRMED WINNER", leading:"LEADING THIS WEEK", recorded:"RECORDED LEADER LAST WEEK"};
    if (feature.kind !== "leading") {
      stall = cardData({...stall,week:stall.week || model.weeklyAward.week,confirmed:feature.kind==="winner"});
    }
    var visual = feature.kind === "leading"
      ? stallVisual(stall.name)
      : head(stall.player || stall.name, 64);
    var summary = feature.kind === "winner"
      ? stall.ownerName || displayName(stall.name)
      : gold(stall.gold) + " raw gold in recorded sales";
    el.replaceChildren(
      h("div", {class:"mi-wk"}, [
        h("p", {class:"tag tag-gold", text:labels[feature.kind]}),
        h("p", {class:"mi-sub", text:range(feature.kind === "leading" ? 0 : -1)})
      ]),
      h("div", {class:"mi-who"}, [
        visual,
        h("div", {}, [
          h("h3", {class:"mi-name", text:displayName(stall.name)}),
          h("p", {class:"mi-sub", text:summary})
        ])
      ])
    );
    if (feature.kind === "leading") el.appendChild(h("div", {class:"mi-wk"}, [mapButton(stall.name)]));
    else { appendStats(el,stall); appendActions(el,stall); }
  }

  function renderWinner() {
    if (!model.preview) {
      renderWeeklyFeature($("mi-winner"));
      return;
    }
    var w = window.EnthusiaMarketHistory.previousMarketWinner(model), el = $("mi-winner");
    if(!w){el.replaceChildren(h("p",{text:"No completed sales week has been exported."}));return;}
    clear(el);
    el.appendChild(h("div", { class: "mi-wk" }, [
      h("p", { class: "tag tag-gold", text: "LAST WEEK" }),
      h("p", { class: "mi-sub", text: range(-1) })
    ]));
    el.appendChild(h("div", { class: "mi-who" }, [
      head(w.name, 64),
      h("div", {}, [
        h("h3", { class: "mi-name", text: displayName(w.name) }),
        model.preview ? h("p", { class: "mi-sub", text: sl(w.name) }) : null
      ])
    ]));
    var dl = h("dl", { class: "meta" });
    [["Gold earned", gold(w.gold)], ["Items sold", String(w.sales??"Unavailable")], ["Different buyers", String(w.buyers??"Unavailable")]].forEach(function (r) {
      dl.appendChild(h("div", {}, [h("dt", { text: r[0] }), h("dd", { text: r[1] })]));
    });
    el.appendChild(dl);
    el.appendChild(h("p", { class: "mi-kick", text: "BEST SELLERS" }));
    var list = h("div", { class: "mi-top" });
    if (!w.best?.length) list.appendChild(h("p", {class:"mi-sub",text:"Item breakdown is not available."}));
    (w.best??[]).forEach(function (b) {
      list.appendChild(h("div", { class: "shop" }, [
        h("span", { text: b[0] + " x" + b[1] }),
        h("span", { style: "color:var(--muted)", text: gold(b[2]) + " raw gold" })
      ]));
    });
    el.appendChild(list);
    var honours = h("div", { class: "mi-wk" }, [
      h("span", { class: "tag tag-gold", text: "Top five " + streak(w.name, -1) + " weeks running" }),
      wins(w.name) > 1 ? h("span", { class: "tag tag-dark", text: "Stall of the Week " + wins(w.name) + " times" }) : null
    ]);
    el.insertBefore(honours, el.querySelector(".meta"));
    appendActions(el,{...w,player:w.name,ownerName:w.name,period:range(-1)});
  }

  function appendActions(el,w) {
    var share = h("button", { class: "btn btn-dark", type: "button", "aria-expanded": "false", text: "Share card" });
    var panel = h("div", { class: "mi-share", hidden: "" });
    share.addEventListener("click", function () {
      var open = panel.hidden;
      panel.hidden = !open;
      share.setAttribute("aria-expanded", open ? "true" : "false");
      if (open && !panel.firstChild) buildShare(w, panel);
    });
    el.appendChild(h("div", { class:"mi-card-actions" }, [mapButton(w.name), share]));
    el.appendChild(panel);
  }

  /* ---------- share card: a picture players can post on Discord ---------- */

  function drawCard(w) {return window.EnthusiaMarketDrawShareCard(w,{gold,sl:model.preview?sl:displayName,displayName});}
  function buildShare(w, panel) {
    panel.appendChild(h("p", { class: "mi-sub", text: "Making the picture..." }));
    drawCard(w).then(function (canvas) {
      clear(panel);
      var url;
      try { url = canvas.toDataURL("image/png"); } catch { url = ""; }
      if (!url) { panel.appendChild(h("p", { class: "mi-sub", text: "The picture could not be made in this browser." })); return; }
      var img = h("img", { class: "mi-share-img", alt: "Stall of the Week card for " + (w.ownerName || displayName(w.name)) + ", " + w.period, width: "1200", height: "630" });
      img.src = url;
      var save = h("a", { class: "btn btn-gold", href: url, download: "enthusia-" + w.name + "-" + (w.week || "weekly") + ".png", text: "Save picture" });
      var copy = h("button", { class: "btn btn-dark", type: "button", text: "Copy link" });
      copy.addEventListener("click", function () {
        var link = location.origin + location.pathname + "#stall=" + encodeURIComponent(sid(w.name) || w.name);
        var done = function () { copy.textContent = "Link copied"; };
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { copy.textContent = link; }); else copy.textContent = link;
      });
      panel.appendChild(img);
      panel.appendChild(h("div", { class:"mi-card-actions" }, [save, copy]));
      panel.appendChild(h("p", { class: "mi-sub", text: "Post it in Discord or anywhere else. The link opens this stall on the map." }));
    }).catch(function () { panel.textContent = "Couldn’t create the picture. Reload the page to try again."; });
  }

  var wk = { off: 0, mode: "stalls", period: "week", date: "" };
  function weekBoard(off) { return off===0?live:(model.boards?.[String(off)]??(winners[-off-1]?[winners[-off-1]]:[])); }
  function guildBoard(off) { return model.guildBoards?.[String(off)]??[]; }
  function streak(name,off) { return (weekBoard(off).find(row=>row.name===name)?.streak)??0; }
  function wins(name) { return winners.filter(w=>w.name===name).length; }
  function streakTag(name, off) {
    if(!model.preview&&!model.coverageComplete)return null;
    var n = streak(name, off);
    return n >= 2 ? h("span", { class: "tag tag-gold mi-streak", title: "In the top five " + n + " weeks in a row", text: n + " week streak" }) : null;
  }

  function pagedRows(box, rows, size, label, drawRow, index = 0) {
    const previous = h("button",{class:"btn btn-dark",type:"button",text:"Previous"});
    const next = h("button",{class:"btn btn-dark",type:"button",text:"Next"});
    const count = h("span",{role:"status"});
    const nav = h("nav",{class:"mi-pages","aria-label":label},[previous,count,next]);
    function show(offset) {
      const {start,end} = window.EnthusiaMarketHistory.marketPage(rows.length,size,offset);
      box.dataset.offset=String(start);
      clear(box);
      for (let i=start;i<end;i++) drawRow(rows[i],i);
      if (rows.length<=size) return;
      count.textContent = (start+1)+"–"+end+" of "+rows.length;
      previous.disabled = start===0;
      next.disabled = end===rows.length;
      previous.onclick = ()=>move(start-size,previous);
      next.onclick = ()=>move(end,next);
      box.appendChild(nav);
    }
    function move(offset,button) {
      show(offset);
      const target = button.disabled ? nav.querySelector("button:enabled") : button;
      target.focus({preventScroll:true});
      if (box.getBoundingClientRect().top<0) box.scrollIntoView({block:"start"});
    }
    show(index);
  }

  function rankingLabel(r,guild) {
    if (guild) return " · " + (r.stalls ?? "?") + (r.stalls === 1 ? " stall" : " stalls");
    return model.preview ? " · " + sl(r.name) : "";
  }

  function drawWeekRows(list,rows,guild,off,top,showStreak=true,index=0) {
      pagedRows(list,rows,5,"Sales rankings",function (r, i) {
        var who = guild ? guildSlot(r) : stallVisual(r.name);
        var row = h("div", { class: "mi-rank" + (i === 0 ? " first" : "") }, [
          h("span", { class: "bar", style: "width:0" }),
          h("span", { class: "n", text: "#" + (i + 1) }), who,
          h("span", { style: "min-width:0;overflow-wrap:anywhere" }, [h("b", { style: "font-weight:400", text: guild ? r.name : displayName(r.name) }), h("span", { class: "mi-sub", text: rankingLabel(r,guild) }), guild||!showStreak ? null : streakTag(r.name, off)]),
          h("span", { class: "g", text: gold(r.gold) + " raw gold" })
        ]);
        list.appendChild(row);
        var bar = row.firstChild;
        requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.width = Math.round(r.gold / top * 100) + "%"; }); });
      },index);
  }

  function weeklyCaption(off,guild,winner,left) {
    if(off!==0)return guild?winner.name+" won this week.":displayName(winner.name)+" won this week.";
    if(left<=1)return "Ends Sunday at 11:59 PM Eastern Time.";
    return left+" days left. Ends Sunday at 11:59 PM Eastern Time.";
  }
  function drawWeeklyContent(list,title,sub,btn,off,guild,rows) {
    title.textContent=guild?"Guild of the week":off===0?"This week so far":"Top stalls";
    if(!model.preview&&!model.coverageComplete)title.textContent=guild?"Recorded guild sales (partial)":"Recorded stall sales (partial)";
    clear(list);
    if(!rows.length){sub.textContent=range(off);list.appendChild(h("p",{class:"mi-empty",text:model.preview?"No recorded sales for this view.":"No attributed sales are available for this view."}));btn.hidden=true;return;}
    sub.textContent=!model.preview&&!model.coverageComplete?"Incomplete coverage; rankings are not final.":weeklyCaption(off,guild,rows[0],daysLeft());
    drawWeekRows(list,rows,guild,off,rows[0].gold);
    btn.hidden=!sid(rows[0].name);
    btn.onclick=function(){showOnMap(sid(rows[0].name));};
  }

  function showLeaderboardCoverage(note,data) {
    if(data.coverageComplete){
      note.textContent="Verified sales coverage for this period.";
      return;
    }
    if(!data.recordedSales){
      note.textContent="No sales ledger entries are available for this period.";
      return;
    }
    const count=data.attributedSales.toLocaleString("en-US");
    const summary=data.mode==="guild"
      ?count+(data.attributedSales===1?" sale has":" sales have")+" a recorded guild. Personal sales and sales without guild attribution are excluded."
      :count+" of "+data.recordedSales.toLocaleString("en-US")+" recorded sales have a stall.";
    if(data.period==="all"&&data.firstAttributedAt){
      const first=new Date(data.firstAttributedAt).toLocaleDateString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric"});
      note.textContent=summary+" Ranked sale records start "+first+".";
    }else note.textContent=summary+" Only recorded sales count. Totals may be incomplete.";
  }

  let stopRankingUpdates;
  function watchRankings(refresh) {
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
    };
  }

  function renderRecordedLeaderboard(el) {
    stopRankingUpdates?.();
    const {marketDayKey,marketWeekKey}=window.EnthusiaMarketHistory;
    let now=marketDayKey(),currentWeek=marketWeekKey(now),currentMonth=now.slice(0,7);
    const period=h("select",{class:"field",id:"mi-period"},[
      ["day","Daily"],["week","Weekly"],["month","Monthly"],["all","All time"]
    ].map(([value,text])=>h("option",{value,text})));
    period.value=wk.period;
    const dateLink=h("label",{class:"f"}),title=h("h3"),note=h("p",{class:"mi-sub"}),
      list=h("div",{class:"mi-top","aria-live":"polite"}),
      btn=h("button",{class:"btn btn-dark",type:"button",text:"Show leader on the map"});
    const choices=["stalls","guilds"].map(value=>h("button",{class:"chip",type:"button",
      "aria-pressed":String(value===wk.mode),text:value==="stalls"?"Stalls":"Guilds"}));
    el.append(h("p",{class:"mi-kick",text:"LEADERBOARD"}),title,
      h("div",{class:"mi-wsel"},[h("label",{class:"f"},[h("span",{text:"Period"}),period]),dateLink,
        h("div",{class:"mi-chips",role:"group","aria-label":"Rank by"},choices)]),note,list,btn);
    const refresh=h("button",{class:"btn btn-dark",type:"button",text:"Refresh rankings"});
    const checked=h("span",{class:"mi-sub",role:"status"});
    note.after(h("div",{class:"mi-wk"},[refresh,checked]));
    let generation=0,lastCheck=0;
    function dateControl() {
      clear(dateLink);
      dateLink.hidden=wk.period==="all";
      if(dateLink.hidden){dateLink.remove();return;}
      period.parentElement.after(dateLink);
      const weekly=wk.period==="week",monthly=wk.period==="month";
      let control;
      if(weekly){
        const previous=marketWeekKey(now,-1);
        const available=[...new Set([currentWeek,previous,...model.weeks])].sort().reverse();
        control=h("select",{class:"field",id:"mi-wsel"},available.map(value=>h("option",{value,
          text:value===currentWeek?"This week":value===previous?"Last week":range(Math.round((Date.parse(value)-Date.parse(currentWeek))/604800000))})));
      }else control=h("input",{class:"field",type:monthly?"month":"date",min:monthly?"2026-07":"2026-07-09",max:monthly?currentMonth:now});
      const latest=weekly?currentWeek:monthly?currentMonth:now;
      control.value=wk.date||latest;
      wk.date=control.value||latest;
      control.addEventListener("change",()=>{
        if(!control.value||!control.checkValidity())return;
        wk.date=control.value;draw();
      });
      dateLink.append(h("span",{text:weekly?"Week":monthly?"Month":"Day"}),control);
    }
    function activeDate(){
      return {week:currentWeek,day:now,month:currentMonth,all:""}[wk.period];
    }
    function updateDate(){
      const today=marketDayKey();
      if(today===now)return;
      if(wk.date===activeDate())wk.date="";
      now=today;
      currentWeek=marketWeekKey(now);
      currentMonth=now.slice(0,7);
      dateControl();
    }
    function showRanking(data,guild,offset){
      showLeaderboardCoverage(note,data);
      clear(list);
      btn.hidden=true;
      const first=data.leaders[0];
      if(!first){list.appendChild(h("p",{class:"mi-empty",text:"No ranked "+(guild?"guilds":"stalls")+" for this period."}));return;}
      drawWeekRows(list,data.leaders,guild,0,first.gold,false,offset);
      const stall=guild?"":sid(first.name);
      btn.hidden=!stall;
      btn.onclick=()=>showOnMap(stall);
    }
    function updateLeader(data){
      if(!data.week || data.week.slice(0,10)!==currentWeek)return;
      live.splice(0,live.length,...data.leaders);
      model.currentWeek=data.week;
      model.stallTotals=Object.fromEntries(data.stallTotals.map(row=>[row.stall,row.gold]));
      renderWinner();
    }
    function rankingStatus(data){
      if(data.stale)return "Saved sales from "+new Date(data.asOf).toLocaleString();
      if(data.updatedAt)return "Latest recorded sale "+new Date(data.updatedAt).toLocaleString();
      return "Checked "+new Date().toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
    }
    function prepareRanking(keep,guild){
      title.textContent=guild?"Guild sales":"Stall sales";
      refresh.disabled=true;
      checked.textContent="Checking sales…";
      if(!keep){
        btn.hidden=true;
        note.textContent="";
        clear(list);
      }
    }
    function beginRanking(keep){
      const previousDate=wk.date;
      updateDate();
      const retain=keep && previousDate===wk.date;
      const id=++generation,mode=wk.mode==="guilds"?"guild":"stall";
      prepareRanking(retain,mode==="guild");
      return {retain,id,mode};
    }
    function applyRanking(data,mode,retain){
      showRanking(data,mode==="guild",retain?Number(list.dataset.offset ?? 0):0);
      updateLeader(data);
      checked.textContent=rankingStatus(data);
    }
    async function draw(keep=false){
      const {retain,id,mode}=beginRanking(keep);
      try{
        const data=await window.EnthusiaMarketDesignLoadLeaderboard(wk.period,wk.date,mode);
        if(id!==generation || !refresh.isConnected)return;
        applyRanking(data,mode,retain);
      }catch(error){
        if(id===generation)checked.textContent="Refresh failed. "+error.message;
      }finally{
        if(id===generation){refresh.disabled=false;lastCheck=Date.now();}
      }
    }
    period.addEventListener("change",()=>{wk.period=period.value;wk.date="";dateControl();draw();});
    choices.forEach((button,index)=>button.addEventListener("click",()=>{
      wk.mode=index===0?"stalls":"guilds";
      choices.forEach(peer=>peer.setAttribute("aria-pressed",String(peer===button)));
      draw();
    }));
    refresh.addEventListener("click",()=>draw(true));
    stopRankingUpdates=watchRankings(()=>{
      if(document.hidden || refresh.disabled || Date.now()-lastCheck<300000)return;
      if(wk.date===activeDate() || now!==marketDayKey())draw(true);
    });
    dateControl();draw();
  }

  function renderWeek() {
    var el = $("mi-week");
    clear(el);
    if(window.EnthusiaMarketDesignLoadLeaderboard){renderRecordedLeaderboard(el);return;}
    el.appendChild(h("p", { class: "mi-kick", text: "LEADERBOARD" }));
    var title = h("h3", { text: "" }), sub = h("p", { class: "mi-sub", text: "" }), list = h("div", { class: "mi-top", "aria-live": "polite" }), btn = h("button", { class: "btn btn-dark", type: "button", text: "Show leader on the map" });
    var sel = h("select", { class: "field", id: "mi-wsel" });
    const offsets=model.preview?[0,-1,-2,-3,-4,-5,-6]:[...new Set([0,-1,...(model.weeks??[]).map(value=>Math.round((Date.parse(value)-Date.parse(model.currentWeek))/604800000))])];
    for(const o of offsets)sel.appendChild(h("option", { value: String(o), text: o === 0 ? "This week" : o === -1 ? "Last week" : range(o) }));
    var chips = h("div", { class: "mi-chips", role: "group", "aria-label": "Rank by" });
    var cs = h("button", { class: "chip", type: "button", "aria-pressed": "true", text: "Stalls" }), cg = h("button", { class: "chip", type: "button", "aria-pressed": "false", text: "Guilds" });
    chips.appendChild(cs); chips.appendChild(cg);
    el.appendChild(title);
    el.appendChild(h("div", { class: "mi-wsel" }, [h("label", { class: "f" }, [h("span", { text: "Week" }), sel]), chips]));
    el.appendChild(sub); el.appendChild(list); el.appendChild(btn);

    function drawWeek() {
      const requested=wk.off,guild=wk.mode==='guilds';
      btn.hidden=true;
      const rows=guild?guildBoard(requested):weekBoard(requested);
      drawWeeklyContent(list,title,sub,btn,requested,guild,rows);
    }
    sel.addEventListener("change", function () { wk.off = parseInt(sel.value, 10); drawWeek(); });
    cs.addEventListener("click", function () { wk.mode = "stalls"; cs.setAttribute("aria-pressed", "true"); cg.setAttribute("aria-pressed", "false"); drawWeek(); });
    cg.addEventListener("click", function () { wk.mode = "guilds"; cg.setAttribute("aria-pressed", "true"); cs.setAttribute("aria-pressed", "false"); drawWeek(); });
    drawWeek();
  }

  function hallCard(result) {
    var row = cardData(result);
    var date = new Date(row.week + "T00:00:00Z");
    var week = date.toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
    var label = "Recorded stall leader";
    if (row.confirmed) label = row.category === "guild" ? "Confirmed guild stall winner" : "Confirmed stall winner";
    var card = h("div", {class:"panel mi-card"}, [
      h("p", {class:"tag tag-plain", text:"Week of " + week}),
      h("p", {class:"mi-sub", text:label}),
      h("div", {class:"mi-who"}, [
        head(row.player || row.name, 64),
        h("div", {}, [
          h("b", {text:displayName(row.name)}),
          row.ownerName ? h("span", {class:"mi-sub", text:row.ownerName}) : null
        ])
      ]),
      Number.isFinite(row.gold) ? h("p", {text:gold(row.gold) + " raw gold in recorded sales"}) : null
    ]);
    appendStats(card,row);
    appendActions(card,row);
    return card;
  }

  function renderLiveHall(el) {
    var rows = window.EnthusiaMarketHistory.marketHall(model, model.weeklyHall?.awards ?? []);
    el.append(...rows.map(hallCard));
    if (!model.weeklyHall) {
      el.appendChild(h("p", {class:"mi-empty", text:"Confirmed award history couldn’t be loaded."}));
    } else if (!rows.length) {
      el.appendChild(h("p", {class:"mi-empty", text:"No completed weeks have stall results yet. See the current standings above."}));
    }
  }

  function renderHall() {
    var el = $("mi-hall");
    clear(el);
    if (!model.preview) return renderLiveHall(el);
    winners.filter(w=>w!==window.EnthusiaMarketHistory.previousMarketWinner(model)).forEach(function (w, i) {
      var card = h("div", { class: "panel mi-card" }, [
        h("p", { class: "tag tag-plain", style: "align-self:flex-start", text: model.preview?range(-(i + 2)):w.week }),
        h("div", { class: "mi-who" }, [
          head(w.name, 40, "sm"),
          h("div", {}, [h("b", { text: displayName(w.name) }), model.preview ? h("span", { class: "mi-sub", text: sl(w.name) }) : null])
        ]),
        h("p", { text: gold(w.gold) + " raw gold" }),
        streak(w.name, -(i + 2)) >= 2 ? h("span", { class: "tag tag-gold mi-streak", style: "align-self:flex-start", text: streak(w.name, -(i + 2)) + " week streak" }) : null
      ]);
      appendActions(card,{...w,player:w.name,ownerName:w.name,period:range(-(i+2))});
      el.appendChild(card);
    });
  }

  /* ---------- Price Tracker ---------- */

  var state = { q: "", sort: "all", sel: items[0]?.name, idx: 29 };
  var moverField = model.preview ? "d7" : window.EnthusiaMarketHistory.marketMoverField(items);

  function spark(item) {
    if(!item.days.length)return h("span",{class:"mi-sub",text:"No history"});
    var pts = item.days.slice(-14).map(function (p) { return p.avg; });
    var mn = Math.min.apply(null, pts), mx = Math.max.apply(null, pts), W = 112, H = 28;
    var span = mx - mn || 1;
    var d = pts.map(function (v, i) {
      return Math.round(i / Math.max(1,pts.length - 1) * (W - 4) + 2) + "," + Math.round(H - 4 - (v - mn) / span * (H - 8));
    }).join(" ");
    var svg = s("svg", { class: "mi-spark", viewBox: "0 0 " + W + " " + H, "aria-hidden": "true", focusable: "false" });
    svg.appendChild(s("polyline", { points: d, class: dir(item.d7)[0] }));
    if(pts.length===1)svg.appendChild(s("circle",{cx:2,cy:H-4,r:2,fill:"currentColor"}));
    return svg;
  }

  function recordedDays(item) {
    var count = item.recordedDays ?? (item.loaded ? item.days.length : undefined);
    var label = count === 0 ? "No history" : count === 1 ? "1 day" : count > 1 ? count + " days" : "—";
    return h("span", { class: "mi-recorded-days", text: label });
  }

  function change(p, cls) {
    if (!Number.isFinite(p)) return h("span", {class: "mi-flat " + (cls || ""), text: "—", "aria-label": "Insufficient sales history"});
    return h("span", { class: "mi-" + dir(p) + " " + (cls || ""), text: pct(p) });
  }

  function visible() {
    var q = state.q.trim().toLowerCase();
    var list = items.filter(function (it) { return it.name.toLowerCase().includes(q); });
    if (state.sort !== "all") return window.EnthusiaMarketHistory.marketMovers(list, state.sort, moverField);
    return list.sort(function (a, b) { return b.sales - a.sales; });
  }

  function itemSlot(item) {
    var material = (item.key || item.name).replace(/^minecraft:/, "").replace(/ /g, "_").toUpperCase();
    if (window.EnthusiaMarketMap?.createItemIcon) {
      var icon = window.EnthusiaMarketMap.createItemIcon({material: material, displayName: item.name});
      return h("span", { class: "slot mi-item-slot", "aria-hidden": "true" }, [icon]);
    }
    var assets = window.ENTHUSIA_MINECRAFT_ASSETS;
    var definition = assets.materials[material] || assets.fallback;
    return h("span", { class: "slot mi-item-slot", "aria-hidden": "true" }, definition.layers.map(function (layer) {
      return h("img", { src: new URL(layer.src, itemAssetBase).href, alt: "", width: 32, height: 32 });
    }));
  }
  function guildSlot(guild) {
    const renderer = window.EnthusiaGuildBannerRenderer;
    const create = design => renderer.create(design, guild.name + " banner", "mi-guild-banner");
    const slot = h("span", { class: "slot mi-guild-slot" }, [
      guild.banner ? create(guild.banner) : renderer.createPlaceholder(guild.name, "mi-guild-banner")
    ]);
    if (!guild.banner && model.guildBanner) {
      model.guildBanner(guild.name).then(design => {
        if (design && slot.isConnected) slot.replaceChildren(create(design));
      });
    }
    return slot;
  }

  function renderRows(index = 0) {
    var box = $("mi-rows"), list = visible();
    clear(box);
    if (!list.length) {
      box.appendChild(h("p", { class: "mi-empty", text: "No items match. Try another search." }));
      return;
    }
    pagedRows(box,list,8,"Item prices",function (it) {
      var days = model.preview ? spark(it) : recordedDays(it);
      if (model.preview) days.setAttribute("class", "mi-spark hs");
      var row = h("button", { class: "mi-row mi-grid", type: "button", "aria-pressed": it.name === state.sel ? "true" : "false" }, [
        h("span", { class: "mi-item" }, [itemSlot(it), h("span", { class: "t", text: it.name })]),
        h("span", { text: gold(it.price) }),
        change(it.d1, "h24"),
        change(it.d7, "h7"),
        days
      ]);
      row.addEventListener("click", function () { state.sel = it.name; state.idx = it.days.length-1; box.querySelectorAll(".mi-row").forEach(peer=>peer.setAttribute("aria-pressed",String(peer===row))); renderDetail(); });
      box.appendChild(row);
    },index);
  }

  function current() {
    for (var i = 0; i < items.length; i++) if (items[i].name === state.sel) return items[i];
    return items[0];
  }

  function chart(it) {return window.EnthusiaMarketDrawHistoryChart(it,{state,model,s,gold,pct});}

  function dayLabel(i) {
    var d = new Date(); d.setDate(d.getDate() - (29 - i));
    return i === 29 ? "Today" : day(d);
  }
  function readout(it, i) {
    var p = it.days[i];
    if (!model.preview) return p.day + " · average " + gold(p.avg) + " raw gold";
    return (it.days[i].day ?? dayLabel(i)) + " · average " + gold(p.avg) + " · low " + gold(p.lo) + " · high " + gold(p.hi) + " raw gold";
  }

  function priceTag(label,value) {
    const style = {up:"tag-good",down:"tag-red",flat:"tag-plain"};
    return h("span",{class:"tag "+style[dir(value)],text:label+(Number.isFinite(value)?pct(value):"—")});
  }
  function renderDetail(refreshed) {
    var it = current(), el = $("mi-detail");
    const alerts = refreshed && el.querySelector(".mi-alert");
    clear(el);
    if(!it){el.appendChild(h("p",{class:"mi-note",text:"No completed item sales have been exported for the last 30 days."}));return;}
    priceSummary(el,it);
    if (it.days.length) renderHistory(el,it);
    else requestHistory(el,it);
    el.appendChild(alerts || alertBox(it));
  }

  function priceSummary(el,it) {
    el.appendChild(h("p", { class: "mi-kick", text: "30 DAY CHART" }));
    el.appendChild(h("h3", { text: it.name }));
    el.appendChild(h("p", { class: "mi-price", text: gold(it.price) + " raw gold each" }));
    el.appendChild(h("div", { class: "mi-wk" }, [
      priceTag("24h ",it.d1),priceTag(model.preview?"7d ":"30d ",it.d7)
    ]));
    if (!model.preview && (!Number.isFinite(it.d1) || !Number.isFinite(it.d7))) {
      el.appendChild(h("p", {class: "mi-note", text: "Price changes need recorded sales in both comparison periods."}));
    }
  }

  function requestHistory(el,it) {
    el.appendChild(h("p",{class:"mi-note",text:it.loaded?"No completed sales recorded for this item in the last 30 days.":"Loading recorded daily history…"}));
    if (!it.loaded) window.EnthusiaMarketDesignLoadHistory?.(it);
  }

  function renderHistory(el,it) {
    state.idx=Math.max(0,Math.min(state.idx<0?it.days.length-1:state.idx,it.days.length-1));
    var c = chart(it), read = h("p", { class: "mi-read", text: readout(it, state.idx) });
    function setIdx(i) { state.idx = Math.max(0, Math.min(it.days.length-1, i)); c.move(state.idx); read.textContent = readout(it, state.idx); }
    function fromEvent(e) {
      var r = c.svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 420;
      const position=(px-56)/(404-56);
      setIdx(model.preview?Math.round(position*(it.days.length-1)):window.EnthusiaMarketHistory.nearestHistoryIndex(it.days,position,c.end));
    }
    c.svg.addEventListener("pointermove", fromEvent);
    c.svg.addEventListener("pointerdown", fromEvent);
    c.svg.addEventListener("pointerleave", function () { setIdx(it.days.length-1); });
    c.svg.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") { setIdx(state.idx - 1); e.preventDefault(); }
      else if (e.key === "ArrowRight") { setIdx(state.idx + 1); e.preventDefault(); }
      else if (e.key === "Home") { setIdx(0); e.preventDefault(); }
      else if (e.key === "End") { setIdx(it.days.length-1); e.preventDefault(); }
    });
    el.appendChild(c.svg);
    el.appendChild(read);
    historyTotals(el,it);
  }

  function historyTotals(el,it) {
    var dl = h("dl", { class: "meta" });
    [["Average", gold(it.mean)], [model.preview?"Lowest":"Lowest daily average", gold(it.lo)], [model.preview?"Highest":"Highest daily average", gold(it.hi)], ["Sales", it.sales.toLocaleString("en-US")]].forEach(function (r) {
      dl.appendChild(h("div", {}, [h("dt", { text: r[0] }), h("dd", { text: r[1] })]));
    });
    el.appendChild(dl);
    el.appendChild(h("p", { class: "mi-note", text: model.preview?"The red line is the daily average. The shaded band runs from the day's lowest to highest sale.":"The red line shows recorded daily averages. No individual sale low/high range has been exported." }));
  }

  /* ---------- price alerts (sent as a Discord message by the Enthusia bot) ---------- */

  function itemByName(name){return window.EnthusiaMarketFindItem(items,name);}
  function alertBox(it) {
    const box = h("details",{class:"mi-alert"},[h("summary",{text:"Price alerts"})]);
    var when=h('select',{class:'field','aria-label':'Alert when the price'},[h('option',{value:'below',text:'drops to or below'})]);
    var price=h('input',{class:'field',type:'number',min:'0',max:'1000000000000',required:'',step:'any',inputmode:'decimal','aria-label':'Price in raw gold',value:String(Number((it.price*.9).toPrecision(4)))});
    var add=h('button',{class:'btn btn-gold',type:'button',text:'Alert me on Discord'}),status=h('p',{class:'mi-sub',role:'status'}),list=h('div',{class:'mi-top'});
    box.appendChild(h('div',{class:'mi-alert-row'},[h('span',{text:it.name}),when,price,h('span',{text:'raw gold'}),add]));box.appendChild(status);box.appendChild(list);
    async function draw(){try{var data=await window.EnthusiaMarketDesignApi('alerts');clear(list);for(const alert of data.items){var remove=h('button',{class:'linkbtn',type:'button',text:'Remove'});remove.addEventListener('click',async()=>{try{await window.EnthusiaMarketDesignApi('alerts',{method:'POST',body:JSON.stringify({item:alert.item,remove:true})});await draw();}catch(error){status.textContent=error.message;}});list.appendChild(h('div',{class:'shop'},[h('span',{text:alert.item+' at or below '+gold(alert.threshold)}),remove]));}}catch(error){if(!document.documentElement.hasAttribute('data-preview-root'))status.textContent=error.message;}}
    add.addEventListener('click',async()=>{price.setCustomValidity('');if(!(Number(price.value)>0))price.setCustomValidity('Enter a price greater than zero.');if(!price.reportValidity())return;add.disabled=true;try{await window.EnthusiaMarketDesignApi('alerts',{method:'POST',body:JSON.stringify({item:it.key??it.name,threshold:Number(price.value)})});status.textContent='Saved. Discord delivery requires the alert worker to be enabled.';await draw();}catch(error){status.textContent=error.message;}finally{add.disabled=false;}});
    box.addEventListener("toggle",()=>{ if(box.open) draw(); });
    box.appendChild(h('p',{class:'mi-note',text:'Requires your linked Discord account. Delivery is enabled by the server operator.'}));return box;
  }
  /* ---------- movers + most traded ---------- */

  function selectItem(name) {
    var item = itemByName(name); if (!item) return;
    state.sel = item.name; state.idx = item.days.length-1; state.q = ""; state.sort = "all";
    var q = $("mi-q"); if (q) q.value = "";
    Array.prototype.forEach.call(document.querySelectorAll("[data-mi-sort]"), function (o) { o.setAttribute("aria-pressed", o.getAttribute("data-mi-sort") === "all" ? "true" : "false"); });
    renderRows(visible().indexOf(item)); renderDetail();
  }
  function moverList(title, kick, list) {
    var card = h("div", { class: "panel mi-card" }, [h("p", { class: "mi-kick", text: kick }), h("h3", { text: title })]);
    list.forEach(function (it) {
      var row = h("button", { class: "mi-row mi-grid mi-mv", type: "button" }, [
        h("span", { class: "mi-item" }, [itemSlot(it), h("span", { class: "t", text: it.name })]),
        h("span", { text: gold(moverField === "d1" ? it.price24h ?? it.price : it.price) }),
        change(it[moverField])
      ]);
      row.addEventListener("click", function () { selectItem(it.name); var d = $("mi-detail"); if (d && d.getBoundingClientRect().top > innerHeight) d.scrollIntoView({ behavior: "smooth", block: "center" }); });
      card.appendChild(row);
    });
    if (!list.length) {
      var comparable = items.some(function (it) { return Number.isFinite(it[moverField]); });
      card.appendChild(h("p", {class:"mi-note", text:comparable
        ? "No recorded price changes in this direction."
        : "This comparison needs sales for the same item in both periods."}));
    }
    return card;
  }
  function renderMovers() {
    var el = $("mi-movers"); clear(el);
    var period = {label:"30 DAY CHANGE", interval:"over 30 days"};
    if (model.preview) period = {label:"7 DAY CHANGE", interval:"this week"};
    if (moverField === "d1") period = {label:"24 HOUR CHANGE", interval:"in the last 24 hours"};
    var directions = [["up","Biggest risers"],["down","Biggest fallers"]];
    directions.forEach(function (entry) {
      var rows = window.EnthusiaMarketHistory.marketMovers(items, entry[0], moverField).slice(0, 3);
      el.appendChild(moverList(entry[1] + " " + period.interval, period.label, rows));
    });
    var note = $("mi-mover-period");
    if (note) note.hidden = moverField !== "d1";
  }
  function renderTraded() {
    var el = $("mi-traded"); clear(el);
    el.appendChild(h("p", { class: "mi-kick", text: "30 DAYS" }));
    el.appendChild(h("h3", { text: "Most traded items" }));
    if(!items.length){el.appendChild(h("p",{text:"No completed item sales yet."}));return;}
    var top = items.slice().sort(function (a, b) { return b.sales - a.sales; }).slice(0, 5), max = top[0].sales, list = h("div", { class: "mi-top" });
    top.forEach(function (it, i) {
      var row = h("div", { class: "mi-rank" + (i === 0 ? " first" : "") }, [
        h("span", { class: "bar", style: "width:0" }), h("span", { class: "n", text: "#" + (i + 1) }),
        itemSlot(it),
        h("span", { text: it.name }), h("span", { class: "g", text: it.sales.toLocaleString("en-US") + " sold" })
      ]);
      list.appendChild(row);
      var bar = row.firstChild; requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.width = Math.round(it.sales / max * 100) + "%"; }); });
    });
    el.appendChild(list);
  }

  /* ---------- real map: price badges + extra layers ---------- */

  var MATERIAL = {};
  items.forEach(function (it) { MATERIAL[it.name.toUpperCase().replace(/ /g, "_")] = it; });
  function shopVerdict(shop) {
    const item=MATERIAL[shop.sellItem?.material];
    return item?window.EnthusiaMarketPriceVerdict(shop,item.price):null;
  }
  function goldOf(stall) {
    if (!stall || stall.owner.type === "NONE") return 0;
    var live = null;
    for (var i = 0; i < 5; i++) if (sid(live5[i].name) === stall.id) live = live5[i];
    if (live) return live.gold;

    return model.stallTotals?.[stall.id]??0;
  }
  var live5 = live;

  var provider = {
    layers: [
      { id: "prices", label: "Prices", legend: [["cheap", "Cheap: 5% or more under average"], ["fair", "Fair"], ["pricey", "Pricey: 5% or more over"], ["listed", "Listed prices without a sales average"]] },
      ...(model.preview || (model.coverageComplete && Object.keys(model.stallTotals || {}).length) ? [{ id: "gold", label: "Weekly gold", legend: [["hot", "Top 3 buildings"], ["warm", "Next 4"], ["cool", "Quieter"]] }] : [])
    ],
    describe: function (layerId, building, byId) {
      var stalls = building.stallIds.map(function (id) { return byId.get(id); }).filter(Boolean);
      if (layerId === "prices") {
        return window.EnthusiaMarketDescribePrices(stalls.flatMap(stall=>stall.shops),shopVerdict);
      }
      var total = stalls.reduce(function (sum, st) { return sum + goldOf(st); }, 0);
      var totals = window.EnthusiaMarketMap.layout.buildings.map(function (bd) { return bd.stallIds.reduce(function (sum, id) { return sum + goldOf(byId.get(id)); }, 0); }).sort(function (x, y) { return y - x; });
      var bucket = !total ? "none" : total >= totals[2] ? "hot" : total >= totals[6] ? "warm" : "cool";
      return { bucket: bucket, label: total ? compact(total) : "", line: total ? gold(total) + " raw gold attributed this week" : "No attributed sales available this week" };
    }
  };
  function compact(n) { return n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n); }

  function badgeFor(shop) {
    var v=shopVerdict(shop);return v?{kind:v.kind,text:v.label+' '+pct(v.p)+' vs 30 day average'}:null;
  }
  var ready = false;
  function onSnapshot() {
    var snap = window.EnthusiaMarketMap.getSnapshot();
    if (!snap) return;
    if (ready) {
      document.querySelectorAll("#mi-week [data-leader-stall], #mi-winner [data-leader-stall]").forEach(function (host) {
        window.EnthusiaMarketMap.renderStallOwnerVisual?.(host, host.dataset.leaderStall);
      });
      return;
    }
    ready = true;
    snap.stalls.forEach(function (st) {
      knownStalls.add(st.id);
      if (st.owner.type === "PLAYER" && !ownerStall[st.owner.name]) ownerStall[st.owner.name] = st.id;
      if (st.owner.type === "GUILD" && !guildStall[st.owner.name]) guildStall[st.owner.name] = st.id;
    });
    var count = {};
    snap.stalls.forEach(function (st) { if (st.owner.type === "GUILD") count[st.owner.name] = (count[st.owner.name] || 0) + 1; });
    var names = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; });
    if (names.length >= 3) model.guildNames = names.map(function (n) { return [n, count[n]]; });
    renderWinner(); renderWeek(); renderHall();
    followHash();
  }

  // market.html#stall=Name opens that player's stall; #item=Name opens the price chart.
  function followHash() {
    var m = location.hash.match(/^#(stall|item)=(.+)$/);
    if (!m) return;
    var name; try { name = decodeURIComponent(m[2]); } catch { return; }
    if (m[1] === "stall" && sid(name)) showOnMap(sid(name));
    if (m[1] === "item" && itemByName(name)) {
      selectItem(name);
      var t = $("price-tracker"); if (t) t.scrollIntoView({ block: "start" });
    }
  }

  /* ---------- home page strip ---------- */

  function renderStrip() {
    var el = $("mi-strip"), w = winners[0], lead = live[0];
    if(!model.preview&&!model.coverageComplete){el.replaceChildren(h("a",{class:"btn btn-dark mi-strip-tile",href:"market.html",text:"Explore player shops. Sales insights have incomplete coverage."}));return;}
    if(!w||!lead||!items.length){el.replaceChildren(h("a",{class:"btn btn-dark mi-strip-tile",href:"market.html",text:"Explore player shops. Sales insights await a server export."}));return;}
    var up = window.EnthusiaMarketHistory.marketMovers(items,"up")[0];
    var down = window.EnthusiaMarketHistory.marketMovers(items,"down")[0];
    clear(el);
    function tile(href, kick, kids) {
      return h("a", { class: "btn btn-dark mi-strip-tile", href: href }, [h("span", { class: "mi-kick", text: kick })].concat(kids));
    }
    el.appendChild(tile("market.html#stall-week", "STALL OF THE WEEK", [
      h("span", { class: "mi-who" }, [head(w.name, 40, "sm"), h("span", { class: "mi-strip-big", text: displayName(w.name) })]),
      h("span", { class: "mi-sub", text: gold(w.gold) + " raw gold last week" })
    ]));
    el.appendChild(tile("market.html#stall-week", "LEADING THIS WEEK", [
      h("span", { class: "mi-who" }, [head(lead.name, 40, "sm"), h("span", { class: "mi-strip-big", text: displayName(lead.name) })]),
      h("span", { class: "mi-sub", text: gold(lead.gold) + " raw gold so far" })
    ]));
    if(up)el.appendChild(tile("market.html#item=" + encodeURIComponent(up.name), "BIGGEST RISER", [
      h("span", { class: "mi-strip-big", text: up.name }),
      h("span", {}, [change(up.d7), h("span", { class: "mi-sub", text: (model.preview?" this week · ":" over 30 days · ") + gold(up.price) + " raw gold" })])
    ]));
    if(down)el.appendChild(tile("market.html#item=" + encodeURIComponent(down.name), "BIGGEST FALLER", [
      h("span", { class: "mi-strip-big", text: down.name }),
      h("span", {}, [change(down.d7), h("span", { class: "mi-sub", text: (model.preview?" this week · ":" over 30 days · ") + gold(down.price) + " raw gold" })])
    ]));
  }

  function initMap() {
    var map = window.EnthusiaMarketMap;
    if (!map) return;
    window.EnthusiaMarketLayerProvider = provider;
    map.shopBadge = badgeFor;
    map.subscribe(onSnapshot);
    if (window.EnthusiaMarketLayers && window.EnthusiaMarketLayers.refresh) window.EnthusiaMarketLayers.refresh();
    onSnapshot();
  }

  function init() {
    if ($("mi-strip")) renderStrip();
    if (!$("mi-winner")) return;
    renderWinner(); renderWeek(); renderHall();
    renderRows();renderDetail();renderMovers();renderTraded();if(items.length)followHash();initMap();
    $("mi-q").addEventListener("input", function (e) { state.q = e.target.value; renderRows(); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-mi-sort]"), function (b) {
      b.addEventListener("click", function () {
        state.sort = b.getAttribute("data-mi-sort");
        Array.prototype.forEach.call(document.querySelectorAll("[data-mi-sort]"), function (o) {
          o.setAttribute("aria-pressed", o === b ? "true" : "false");
        });
        renderRows();
      });
    });
  }
  window.EnthusiaMarketDesignHistoryError=(item,message)=>{if(current()===item)$("mi-detail").appendChild(h("p",{class:"mi-note",role:"status",text:message}));};
  window.EnthusiaMarketDesignRefresh=item=>{if(current()===item)renderDetail(true);};
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
