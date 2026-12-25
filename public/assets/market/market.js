(async function () {
  "use strict";

  const C = window.EnthusiaMapCore;
  const layout = window.ENTHUSIA_MARKET_DATA.layout;
  let snapshot = null;
  const iconManifest = window.ENTHUSIA_MINECRAFT_ASSETS;
  const fontManifest = window.ENTHUSIA_MINECRAFT_FONT;
  const adapter = new window.EnthusiaMarketAdapter.StaticMarketAdapter(layout, null);
  const selectOne = selector => document.querySelector(selector);
  const ns = "http://www.w3.org/2000/svg";
  const t = layout.renderTransform;
  const potionSearchTerms = Object.freeze([
    "potion", "strength", "slow falling", "invis", "water breathing", "night vision", "regeneration",
    "poison", "weakness", "turtle master", "wind charged", "weaving", "oozing", "infestation"
  ]);
  const filterDefinitions = Object.freeze([
    { key: "floor", label: "Floor", selector: "#floor-filter" },
    { key: "owner", label: "Owner", selector: "#owner-filter" },
    { key: "shop", label: "Shop", selector: "#shop-filter" },
    { key: "stock", label: "Stock", selector: "#stock-filter" },
    { key: "rent", label: "Rent", selector: "#rent-filter" }
  ]);
  // Assets travel with this script, including when the page lives in a nested preview.
  const assetBase = new URL("./", document.currentScript.src).href;
  const cssAssetBase = assetBase;
  const loadGuildBannerBackup = () => import("../guild-banner-backup.js");
  const el = {
    viewport: selectOne("#market-map"), scene: selectOne("#map-scene"), svg: selectOne("#map-svg"), buildings: selectOne("#building-layer"),
    stalls: selectOne("#stall-layer"), tooltip: selectOne("#map-tooltip"), hud: selectOne("#coordinate-hud"), hudValue: selectOne("#coordinate-value"), clearCoordinate: selectOne("#clear-coordinate"), marker: selectOne("#pinned-coordinate-marker"), results: selectOne("#search-results"), resultsContent: selectOne(".search-results-content"),
    drawer: selectOne("#market-drawer"), backdrop: selectOne("#drawer-backdrop"), content: selectOne("#drawer-content"), title: selectOne("#drawer-title"),
    kicker: selectOne("#drawer-kicker"), summary: selectOne("#drawer-summary"), back: selectOne("#drawer-back"), inspector: selectOne("#item-inspector"),
    inspectorContent: selectOne("#inspector-content"), inspectorTitle: selectOne("#inspector-title"), inspectorKicker: selectOne("#inspector-kicker"),
    itemTooltip: selectOne("#minecraft-hover-tooltip"), connection: selectOne("#market-connection-status"),
    connectionLabel: selectOne("#market-connection-label"), lastUpdated: selectOne("#market-last-updated")
  };

  const filterFields = selectOne("#filter-fields");
  document.documentElement.classList.add("market-viewer-active");
  const overlayPortal = document.createElement("div");
  overlayPortal.className = "market-page-root market-overlay-portal";
  document.body.append(overlayPortal);
  for (const overlay of [el.backdrop, el.drawer, el.inspector, el.itemTooltip]) {
    if (overlay?.parentElement !== overlayPortal) overlayPortal.append(overlay);
  }
  el.scene.style.width = `${t.imageWidth}px`;
  el.scene.style.height = `${t.imageHeight}px`;
  el.svg.setAttribute("viewBox", `0 0 ${t.imageWidth} ${t.imageHeight}`);

  const state = {
    view: { scale: 1, x: 0, y: 0 }, initial: null, pointer: null, cursor: null, hovered: null,
    selectedBuilding: null, selectedStall: null, drawerMode: null, drawerBuilding: null, highlightShop: null,
    inspectorHistory: [], filters: { floor: "ALL", owner: "ALL", shop: "ALL", stock: "ALL", rent: "ALL" },
    matching: new Set(layout.stalls.map(stall => stall.id)), suggestionIndex: -1, mobileStack: [], mobileResultsOpen: false, searchReturn: false, lastSearch: null,
    pinned: null, touchPointers: new Map(), touchTap: null, touchGesture: null, collapsedContext: null,
    sheet: {type: null, state: "hidden", previous: "normal", surface: null, returnFocus: null, gesture: null}
  };
  let connectionStatus = {state: "connecting", source: "unavailable", updatedAt: null};
  const buildingElements = new Map();
  const stallElements = new Map();
  const mapSubscribers = new Set();
  const renderedStallOwners = new WeakMap();
  window.EnthusiaMarketMap = {
    layout, svg: el.svg, buildingElements, stallElements, tooltipLine: null,
    shopBadge: null, getSnapshot: () => snapshot, createItemIcon,
    renderStallOwnerVisual(target, stallId) {
      const owner = adapter.getStall(stallId)?.owner;
      if (!owner) return;
      if (renderedStallOwners.get(target) === owner && target.firstChild) return;
      renderedStallOwners.set(target, owner);
      target.replaceChildren(ownerVisual(owner));
      hydrateOwnerVisuals(target);
    },
    showOwnerStalls(name, matches) {
      closeDrawer();
      el.viewport.scrollIntoView({ behavior: "smooth", block: "center" });
      el.kicker.textContent = "Market stalls";
      el.title.textContent = name;
      el.back.hidden = true;
      el.summary.textContent = matches.length ? matches.length + " owned stalls" : "No stalls currently owned by this player.";
      const list = part("div", "stall-card-list");
      for (const match of matches) {
        const button = stallCard(adapter.getStall(match.id));
        button.onclick = () => window.EnthusiaMarketMap.showStall(match.id);
        list.append(button);
      }
      el.content.replaceChildren(list);
      hydrateOwnerVisuals(el.content);
      showDrawer();
    },
    showStall: stallId => { const stall = adapter.getStall(stallId); if (!stall) return false; el.viewport.scrollIntoView({ behavior: "smooth", block: "center" }); requestAnimationFrame(() => focusBuilding(stall.buildingId)); openStall(stall, null); return true; },
    subscribe: callback => { mapSubscribers.add(callback); return () => mapSubscribers.delete(callback); }
  };
  const px = point => ({ x: (point.x - t.originX) * t.pixelsPerBlock, y: (point.z - t.originZ) * t.pixelsPerBlock });
  // Callers supply literal tags. Text from the API is appended as text, never markup.
  function part(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(child => child != null && child !== false));
    return node;
  }
  function labelled(node, label) {
    node.setAttribute("aria-label", label);
    return node;
  }
  function decorative(node) {
    node.setAttribute("aria-hidden", "true");
    return node;
  }
  function numberedLabel(id, prefix, label) {
    const value = String(id ?? ""), suffix = value.startsWith(prefix) ? value.slice(prefix.length) : "";
    if (!suffix.length) return `Unknown ${label.toLowerCase()}`;
    for (let index = 0; index < suffix.length; index++) {
      const code = suffix.charCodeAt(index);
      if (code < 0x30 || code > 0x39) return `Unknown ${label.toLowerCase()}`;
    }
    return `${label} ${suffix}`;
  }
  const displayStall = id => numberedLabel(id, "stall", "Stall");
  const buildingNumber = id => numberedLabel(id, "building-", "Building");
  const isMobile = () => matchMedia("(max-width: 600px), (max-height: 500px)").matches;
  const makeSvg = (name, attributes = {}) => {
    const node = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  };

  const siteHeader = document.querySelector(".site-header, .site-head"), marketFooter = document.querySelector(".market-footer, .site-foot");
  function updateViewportMetrics() {
    const header = siteHeader, footer = marketFooter;
    const viewport = window.visualViewport;
    const viewportTop = viewport?.offsetTop || 0, viewportHeight = viewport?.height || innerHeight, viewportBottom = viewportTop + viewportHeight;
    const headerBottom = header?.getBoundingClientRect().bottom || 0;
    const visibleHeaderBottom = Math.max(0, Math.min(viewportHeight, headerBottom - viewportTop));
    document.documentElement.style.setProperty("--visible-header-bottom", `${visibleHeaderBottom}px`);
    const footerRect = footer?.getBoundingClientRect();
    const overlap = footerRect ? Math.max(0, viewportBottom - Math.max(viewportTop, footerRect.top)) : 0;
    document.documentElement.style.setProperty("--visible-footer-overlap", `${Math.min(overlap, viewport?.height || innerHeight)}px`);
    const contextHeight = isMobile() && state.collapsedContext ? state.collapsedContext.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty("--collapsed-context-height", `${contextHeight}px`);
  }
  const viewportObserver = new ResizeObserver(() => requestAnimationFrame(updateViewportMetrics));
  if (siteHeader) viewportObserver.observe(siteHeader);
  if (marketFooter) viewportObserver.observe(marketFooter);
  const headerObserver = new MutationObserver(() => requestAnimationFrame(updateViewportMetrics));
  if (siteHeader) headerObserver.observe(siteHeader, {attributes:true, attributeFilter:["class","style"]});
  siteHeader?.addEventListener("transitionrun", () => { const track = () => { updateViewportMetrics(); if (document.getAnimations().some(animation => animation.playState === "running")) requestAnimationFrame(track); }; track(); });
  addEventListener("scroll", updateViewportMetrics, {passive: true});
  addEventListener("resize", updateViewportMetrics, {passive: true});
  visualViewport?.addEventListener("resize", updateViewportMetrics, {passive: true});
  visualViewport?.addEventListener("scroll", updateViewportMetrics, {passive: true});

  function initMap() {
    for (const building of layout.buildings) {
      const polygon = makeSvg("polygon", {
        points: building.footprint.map(px).map(point => `${point.x},${point.y}`).join(" "), class: "building-shape",
        tabindex: "0", focusable: "true", role: "button", "aria-label": building.label
      });
      polygon.onfocus = () => showFocusedTooltip(building);
      polygon.onblur = () => { if (state.hovered !== building.id) hideTooltip(); };
      polygon.onkeydown = event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openBuilding(building); }
      };
      el.buildings.append(polygon);
      buildingElements.set(building.id, polygon);
    }
    for (const stall of layout.stalls) {
      const polygon = makeSvg("polygon", {
        points: stall.polygon.map(px).map(point => `${point.x},${point.y}`).join(" "), class: "stall-shape"
      });
      el.stalls.append(polygon);
      stallElements.set(stall.id, polygon);
    }
  }

  function screenWorld(clientX, clientY) {
    const rect = el.viewport.getBoundingClientRect();
    const sceneX = (clientX - rect.left - state.view.x) / state.view.scale;
    const sceneY = (clientY - rect.top - state.view.y) / state.view.scale;
    return { x: t.originX + sceneX / t.pixelsPerBlock, z: t.originZ + sceneY / t.pixelsPerBlock };
  }
  function hitBuilding(clientX, clientY) { return C.hitTestBuildings(layout.buildings, screenWorld(clientX, clientY)); }
  function showTooltip(building, clientX, clientY) {
    const rect = el.viewport.getBoundingClientRect();
    el.tooltip.hidden = false;
    el.tooltip.textContent = building.label;
    const line = window.EnthusiaMarketMap.tooltipLine?.(building);
    if (line) { const detail = document.createElement("small"); detail.className = "map-tooltip-line"; detail.textContent = line; el.tooltip.append(detail); }
    el.tooltip.style.left = `${clientX - rect.left + 12}px`;
    el.tooltip.style.top = `${clientY - rect.top + 12}px`;
  }
  function showFocusedTooltip(building) {
    const point = px(building.labelPoint || C.interiorLabelPoint(building.footprint));
    const rect = el.viewport.getBoundingClientRect();
    showTooltip(building, rect.left + state.view.x + point.x * state.view.scale, rect.top + state.view.y + point.y * state.view.scale);
  }
  function hideTooltip() { el.tooltip.hidden = true; }
  function updateHud(pointer = state.cursor) {
    const point = pointer ? screenWorld(pointer.clientX, pointer.clientY) : state.pinned;
    if (!point) { el.hudValue.textContent = "X — · Z —"; el.clearCoordinate.hidden = true; return; }
    const pinned = !pointer || isMobile();
    const value = pinned && state.pinned ? state.pinned : point;
    el.hudValue.textContent = pinned ? `X ${Math.round(value.x)} · Z ${Math.round(value.z)}` : `X ${value.x.toFixed(1)} · Z ${value.z.toFixed(1)}`;
    el.clearCoordinate.hidden = !state.pinned;
  }
  function pinCoordinate(clientX, clientY) {
    const world = screenWorld(clientX, clientY);
    state.pinned = {x: Math.round(world.x), z: Math.round(world.z)};
    const point = px(state.pinned); el.marker.hidden = !isMobile(); el.marker.setAttribute("transform", `translate(${point.x} ${point.y})`);
    updateHud(null);
  }
  function clearPinnedCoordinate() { state.pinned = null; el.marker.hidden = true; state.cursor = null; updateHud(null); }
  function setHover(building, event) {
    if (state.hovered !== building?.id) {
      if (state.hovered) buildingElements.get(state.hovered)?.classList.remove("hovered");
      state.hovered = building?.id || null;
      if (building) buildingElements.get(building.id)?.classList.add("hovered");
    }
    if (building && event) showTooltip(building, event.clientX, event.clientY);
    else if (!building) hideTooltip();
  }

  const touchMidpoint = () => { const points = [...state.touchPointers.values()].slice(0, 2); return {x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2, distance: Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)}; };
  function beginTouchGesture() {
    const midpoint = touchMidpoint(), rect = el.viewport.getBoundingClientRect(), localX = midpoint.x - rect.left, localY = midpoint.y - rect.top;
    state.touchGesture = {start: midpoint, view: {...state.view}, sceneX: (localX - state.view.x) / state.view.scale, sceneY: (localY - state.view.y) / state.view.scale};
    state.touchTap = null; hideTooltip(); el.viewport.classList.add("dragging");
    for (const id of state.touchPointers.keys()) try { el.viewport.setPointerCapture(id); } catch { /* Pointer capture is best-effort across browsers. */ }
  }
  function updateTouchGesture(event) {
    if (!state.touchGesture || state.touchPointers.size < 2) return;
    event.preventDefault(); const midpoint = touchMidpoint(), rect = el.viewport.getBoundingClientRect(), gesture = state.touchGesture;
    const scale = Math.max(.35, Math.min(8, gesture.view.scale * midpoint.distance / Math.max(1, gesture.start.distance)));
    const localX = midpoint.x - rect.left, localY = midpoint.y - rect.top;
    state.view = {scale, x: localX - gesture.sceneX * scale, y: localY - gesture.sceneY * scale}; applyView();
  }
  function finishTouch(event, cancelled = false) {
    const point = state.touchPointers.get(event.pointerId); state.touchPointers.delete(event.pointerId);
    if (state.touchGesture) {
      if (state.touchPointers.size < 2) { state.touchGesture = null; el.viewport.classList.remove("dragging"); }
      return;
    }
    if (!cancelled && point && state.touchTap?.id === event.pointerId && Math.hypot(point.x - state.touchTap.startX, point.y - state.touchTap.startY) <= 6) {
      pinCoordinate(event.clientX, event.clientY); const hit = hitBuilding(event.clientX, event.clientY); if (hit) openBuilding(hit);
    }
    state.touchTap = null;
  }
  el.viewport.onpointerdown = event => {
    if (event.pointerType === "touch") {
      if (event.isPrimary && state.touchPointers.size) { state.touchPointers.clear(); state.touchGesture = null; state.touchTap = null; }
      state.touchPointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
      if (state.touchPointers.size === 1) state.touchTap = {id: event.pointerId, startX: event.clientX, startY: event.clientY};
      else if (state.touchPointers.size === 2) { event.preventDefault(); beginTouchGesture(); }
      return;
    }
    state.cursor = {clientX: event.clientX, clientY: event.clientY}; updateHud();
    if (event.button !== 0) return;
    const hit = hitBuilding(event.clientX, event.clientY);
    state.pointer = {id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, drag: false, pressed: hit?.id || null};
    if (hit) buildingElements.get(hit.id)?.classList.add("pressed");
  };
  el.viewport.onpointermove = event => {
    if (event.pointerType === "touch") {
      const point = state.touchPointers.get(event.pointerId); if (!point) return;
      point.x = event.clientX; point.y = event.clientY;
      if (state.touchTap && Math.hypot(point.x - state.touchTap.startX, point.y - state.touchTap.startY) > 6) state.touchTap = null;
      updateTouchGesture(event); return;
    }
    state.cursor = {clientX: event.clientX, clientY: event.clientY}; updateHud();
    if (state.pointer?.id === event.pointerId) {
      const distance = Math.hypot(event.clientX - state.pointer.startX, event.clientY - state.pointer.startY);
      if (!state.pointer.drag && distance > 5) { state.pointer.drag = true; el.viewport.setPointerCapture(event.pointerId); el.viewport.classList.add("dragging"); hideTooltip(); }
      if (state.pointer.drag) { state.view.x += event.clientX - state.pointer.lastX; state.view.y += event.clientY - state.pointer.lastY; applyView(); }
      state.pointer.lastX = event.clientX; state.pointer.lastY = event.clientY; return;
    }
    setHover(hitBuilding(event.clientX, event.clientY), event);
  };
  el.viewport.onpointerup = event => {
    if (event.pointerType === "touch") { finishTouch(event); return; }
    const pointer = state.pointer; if (!pointer || pointer.id !== event.pointerId) return;
    if (pointer.pressed) buildingElements.get(pointer.pressed)?.classList.remove("pressed");
    if (pointer.drag) { try { el.viewport.releasePointerCapture(event.pointerId); } catch { /* Capture may already be released. */ } el.viewport.classList.remove("dragging"); }
    else { pinCoordinate(event.clientX, event.clientY); const hit = hitBuilding(event.clientX, event.clientY); if (hit) openBuilding(hit); }
    state.pointer = null;
  };
  el.viewport.onpointercancel = event => { if (event.pointerType === "touch") finishTouch(event, true); else state.pointer = null; el.viewport.classList.remove("dragging"); };
  el.viewport.onpointerleave = event => { if (event.pointerType !== "touch" && !state.pointer) setHover(null); state.cursor = null; updateHud(null); };
  el.viewport.addEventListener("wheel", event => {
    event.preventDefault();
    state.cursor = { clientX: event.clientX, clientY: event.clientY };
    zoomAt(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX, event.clientY);
  }, { passive: false });
  el.clearCoordinate.onclick = clearPinnedCoordinate;

  function applyView() { el.scene.style.transform = `translate(${state.view.x}px,${state.view.y}px) scale(${state.view.scale})`; updateHud(); }
  function fit() {
    const rect = el.viewport.getBoundingClientRect();
    const scale = Math.min(rect.width / t.imageWidth, rect.height / t.imageHeight) * .94;
    state.view = { scale, x: (rect.width - t.imageWidth * scale) / 2, y: (rect.height - t.imageHeight * scale) / 2 };
    state.initial = { ...state.view };
    applyView();
  }
  function zoomAt(factor, clientX, clientY) {
    const rect = el.viewport.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const next = Math.max(.35, Math.min(8, state.view.scale * factor));
    const worldX = (x - state.view.x) / state.view.scale, worldY = (y - state.view.y) / state.view.scale;
    state.view = { scale: next, x: x - worldX * next, y: y - worldY * next };
    applyView();
  }
  function selectMap(buildingId, stallId = null) {
    if (state.selectedBuilding) buildingElements.get(state.selectedBuilding)?.classList.remove("selected");
    if (state.selectedStall) stallElements.get(state.selectedStall)?.classList.remove("highlighted");
    state.selectedBuilding = buildingId;
    state.selectedStall = stallId;
    if (buildingId) buildingElements.get(buildingId)?.classList.add("selected");
    if (stallId) stallElements.get(stallId)?.classList.add("highlighted");
  }

  const ownerHeadUrl = window.EnthusiaMarketOwnerUrl.ownerHeadUrl;
  const playerSkinUrl = window.EnthusiaMarketOwnerUrl.playerSkinUrl;
  const bannerDesigns = new WeakMap();
  function ownerImage(file, alt, className = "") {
    const image = part("img", className);
    Object.assign(image, {src: assetBase + file, alt, width: 82, height: 82, decoding: "async"});
    return image;
  }
  function genericPlayer(owner, size, headUrl = null) {
    const fallbackUrl = playerSkinUrl(owner);
    const captured = headUrl?.startsWith("https://market-api.enthusia.info/v1/player-heads/");
    const source = captured ? headUrl : fallbackUrl;
    const label = `Generic player icon for ${owner.name}`;
    const head = labelled(part("span", "owner-image player-head fallback" + size,
      ownerImage("player-head-base.svg", label), ownerImage("player-head-overlay.svg", "", "skin-overlay")), label);
    if (source) Object.assign(head.dataset, {
      ownerHeadUrl: source, ownerHeadFallback: captured ? fallbackUrl || "" : "",
      ownerHeadName: owner.name, skinSource: owner.avatar?.source || "JAVA",
      outerLayer: owner.avatar?.includesOuterLayer === true
    });
    return head;
  }
  function ownerVisual(owner, large = false) {
    const size = large ? " large" : "";
    if (owner.type === "GUILD") {
      const banner = owner.avatar?.kind === "GUILD_BANNER" ? owner.avatar.banner : null;
      const label = banner ? `Guild banner for ${owner.name}` : `${owner.name}: banner unavailable`;
      const canvas = labelled(part("canvas"), label);
      canvas.width = 20;
      canvas.height = 40;
      canvas.setAttribute("role", "img");
      canvas.dataset.guildBanner = "";
      bannerDesigns.set(canvas, banner);
      if (!banner && owner.id) Object.assign(canvas.dataset, {guildOwnerId: owner.id, guildOwnerName: owner.name});
      return part("span", "owner-image guild-banner" + size, canvas);
    }
    if (owner.type === "PLAYER") return genericPlayer(owner, size, ownerHeadUrl(owner));
    return part("span", "owner-image" + size, ownerImage("unowned-stall.svg", "Unowned stall"));
  }
  const drawGuildBanner = (canvas, design) => window.EnthusiaGuildBannerRenderer?.draw(canvas, design) || Promise.reject(new Error("banner-renderer-unavailable"));
  let guildDirectoryBanners;
  let backupGuildBanners;
  function getGuildDirectoryBanners() {
    guildDirectoryBanners ??= fetch("/api/community/guilds", {signal: AbortSignal.timeout(3500)})
      .then(response => response.ok ? response.json() : {items: []})
      .then(({items}) => new Map(items.filter(guild => guild.id && guild.banner).map(guild => [guild.id.toLowerCase(), guild.banner])))
      .catch(() => new Map());
    return guildDirectoryBanners;
  }
  function getBackupGuildBanners() {
    backupGuildBanners ??= loadGuildBannerBackup()
      .then(({default: {designs}}) => new Map(Object.entries(designs)))
      .catch(() => new Map());
    return backupGuildBanners;
  }
  async function hydrateGuildBanner(canvas) {
    const embedded = bannerDesigns.get(canvas);
    await drawGuildBanner(canvas, embedded ?? {baseColor: "GRAY", patterns: []});
    canvas.dataset.bannerRendered = "true";
    const ownerId = canvas.dataset.guildOwnerId;
    if (!embedded && ownerId) {
      const id = ownerId.toLowerCase();
      const design = (await getGuildDirectoryBanners()).get(id) ??
        (await getBackupGuildBanners()).get(id.replaceAll("-", ""));
      if (design && canvas.isConnected) {
        await drawGuildBanner(canvas, design);
        canvas.setAttribute("aria-label", `Guild banner for ${canvas.dataset.guildOwnerName}`);
      }
    }
  }
  function hydrateOwnerVisuals(root=document) {
    root.querySelectorAll("[data-owner-head-url]:not([data-head-loading])").forEach(node=>{
      node.dataset.headLoading="true"; const image=new Image(); image.className="resolved-head"; image.alt=`Minecraft head for ${node.dataset.ownerHeadName}`; image.width=82; image.height=82; image.decoding="async"; image.dataset.skinSource=node.dataset.skinSource; image.dataset.outerLayer=node.dataset.outerLayer;
      image.onload=()=>{node.replaceChildren(image);node.classList.remove("fallback");node.classList.add("resolved");node.setAttribute("aria-label",image.alt)};
      image.onerror=()=>{
        const fallback=node.dataset.ownerHeadFallback;
        if(fallback){node.removeAttribute("data-owner-head-fallback");image.src=fallback;return;}
        image.onload=image.onerror=null;node.removeAttribute("data-owner-head-url");node.dataset.headFailed="true";
      };
      image.src=node.dataset.ownerHeadUrl;
    });
    root.querySelectorAll("canvas[data-guild-banner]:not([data-banner-loading])").forEach(canvas => {
      canvas.dataset.bannerLoading = "true";
      hydrateGuildBanner(canvas).catch(() => {
        if (canvas.dataset.bannerRendered !== "true") canvas.closest(".owner-image")?.remove();
      });
    });
  }
  const ownerType = owner => owner.type === "PLAYER" ? "Player" : owner.type === "GUILD" ? "Guild" : "Unowned";
  const coordinateLabel = location => `X ${location.x}, Y ${location.y}, Z ${location.z}`;
  const coordinateValue = location => `${location.x} ${location.y} ${location.z}`;
  function locationMarkup(location, compact = false) {
    if (!location || ![location.x, location.y, location.z].every(Number.isFinite)) {
      return part("span", "coordinates unavailable", "Coordinates unavailable");
    }
    const value = coordinateLabel(location);
    const copy = labelled(part("button", "copy-coordinates", "Copy"), "Copy coordinates " + value);
    copy.dataset.copy = coordinateValue(location);
    return part("span", compact ? "coordinates compact" : "coordinates", part("span", "", value), copy);
  }
  async function copyText(value, button) {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const input = document.createElement("textarea"); input.value = value; input.style.position = "fixed"; input.style.opacity = "0";
      document.body.append(input); input.select(); document.execCommand("copy"); input.remove();
    }
    const previous = button.textContent; button.textContent = "Copied"; setTimeout(() => button.textContent = previous, 1000);
  }
  function bindCopy(root = document) {
    root.querySelectorAll(".copy-coordinates").forEach(button => button.onclick = event => { event.stopPropagation(); copyText(button.dataset.copy, button); });
  }

  function remainingTime(milliseconds) {
    const hours = milliseconds / 3600000, days = Math.floor(hours / 24), remainingHours = Math.floor(hours % 24), minutes = Math.max(0, Math.floor((milliseconds % 3600000) / 60000));
    return days ? `${days}d ${remainingHours}h` : `${Math.floor(hours)}h ${minutes}m`;
  }
  function rentState(stall) {
    const state = stall.stallState || (stall.owner.type === "NONE" ? "UNOWNED" : "OWNED");
    if (state === "UNOWNED") return { className: "available", text: "Available to purchase" };
    if (["AUCTIONING", "RE_AUCTIONING"].includes(state)) return { className: "warning", text: "Auction active" };
    if (state === "EMERGENCY_AUCTIONING") return { className: "expired", text: "Emergency auction" };
    if (state === "GRACE") {
      if (!stall.graceEndsAt) return { className: "unavailable", text: "Overdue · grace deadline unavailable" };
      const milliseconds = new Date(stall.graceEndsAt).getTime() - Date.now();
      if (!Number.isFinite(milliseconds)) return { className: "unavailable", text: "Overdue · grace deadline unavailable" };
      if (milliseconds <= 0) return { className: "expired", text: "Grace period expired · awaiting processing" };
      return { className: "expired", text: `Overdue · grace ends in ${remainingTime(milliseconds)}` };
    }
    if (!stall.nextRentAt) return { className: "unavailable", text: "Rent time unavailable" };
    const milliseconds = new Date(stall.nextRentAt).getTime() - Date.now();
    if (!Number.isFinite(milliseconds)) return { className: "unavailable", text: "Rent time unavailable" };
    if (milliseconds <= 0) return { className: "expired", text: "Rent overdue · awaiting collection" };
    const hours = milliseconds / 3600000;
    return { className: hours < 24 ? "urgent" : hours < 72 ? "warning" : "healthy", text: `Rent due in ${remainingTime(milliseconds)}` };
  }
  function rentMarkup(stall) {
    const rent = rentState(stall);
    const node = part("strong", "rent-countdown " + rent.className, rent.text);
    Object.assign(node.dataset, {stallState: stall.stallState || "", ownerType: stall.owner.type,
      nextRent: stall.nextRentAt || "", graceEnds: stall.graceEndsAt || ""});
    return node;
  }
  function refreshRentCountdowns() {
    document.querySelectorAll("[data-stall-state]").forEach(node => {
      const rent = rentState({stallState: node.dataset.stallState, nextRentAt: node.dataset.nextRent || null, graceEndsAt: node.dataset.graceEnds || null, owner: {type: node.dataset.ownerType}});
      node.className = `rent-countdown ${rent.className}`; node.textContent = rent.text;
    });
  }
  setInterval(refreshRentCountdowns, 60000);

  function itemMetadata(item) {
    const metadata = item.metadata || {}, details = [];
    const levelName = level => ({ 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X" })[level] || level;
    const displayName = window.EnthusiaMarketAdapter.stripMinecraftFormatting(item.displayName);
    const customName = window.EnthusiaMarketAdapter.stripMinecraftFormatting(metadata.customName);
    if (customName && customName.localeCompare(displayName, undefined, {sensitivity: "base"}) !== 0) details.push(`Named “${customName}”`);
    if (metadata.enchantments?.length) details.push(...metadata.enchantments.map(window.EnthusiaMarketAdapter.enchantmentDisplay));
    if (metadata.storedEnchantments?.length) details.push(...metadata.storedEnchantments.map(window.EnthusiaMarketAdapter.enchantmentDisplay));
    if (metadata.armorTrim) details.push(`${metadata.armorTrim.material} ${metadata.armorTrim.pattern} Armor Trim`);
    if (metadata.potion) details.push(...(metadata.potion.effects || []).map(effect => `${effect.name}${effect.amplifier > 0 ? ` ${levelName(effect.amplifier + 1)}` : ""}${effect.durationSeconds > 0 ? ` · ${effect.durationSeconds}s` : ""}`));
    if (metadata.smithingTemplate) details.push(`${metadata.smithingTemplate.type} Smithing Template`);
    if (metadata.shulkerColor) details.push(`${metadata.shulkerColor} Shulker Box`);
    if (metadata.writtenBook) details.push(`“${metadata.writtenBook.title}” by ${metadata.writtenBook.author}`, `${metadata.writtenBook.generation} · ${metadata.writtenBook.pageCount} pages`);
    if (metadata.goatHornInstrument) details.push(metadata.goatHornInstrument);
    if (metadata.dyedColor) details.push(`Dyed ${metadata.dyedColor}`);
    if (metadata.fireworkEffects?.length) details.push(...metadata.fireworkEffects.map(effect => effect.description || effect.type));
    if (metadata.bannerPatterns?.length) details.push(...metadata.bannerPatterns.map(pattern => `${pattern.color} ${pattern.pattern}`));
    if (metadata.publicVariantId) details.push(metadata.publicVariantId);
    const normalizedName = value => String(value).toLowerCase().replace(/^named\s+[“"]|[”"]$/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    const baseNames = new Set([displayName, customName].filter(Boolean).map(normalizedName));
    const seen = new Set();
    return details.filter(Boolean).filter(detail => {
      const normalized = normalizedName(detail);
      if (!normalized || baseNames.has(normalized) || seen.has(normalized)) return false;
      seen.add(normalized); return true;
    });
  }
  const itemPresentation = item => window.EnthusiaMarketAdapter.itemPresentation(item);
  const publicItemName = value => window.EnthusiaMarketAdapter.stripMinecraftFormatting(value);
  function transactionQuantity(amount, itemName, direction, side) {
    const grouped = window.EnthusiaMarketAdapter.formatTransactionQuantity(amount, direction, side);
    const label = `${amount} ${itemName} — ${grouped}`;
    const quantity = labelled(part("span", "transaction-quantity", decorative(part("span", "", grouped + " " + itemName))), label);
    quantity.title = label;
    return quantity;
  }
  function transactionLabels(direction) { return direction === "BUY" ? ["YOU PROVIDE", "YOU RECEIVE"] : direction === "TRADE" ? ["YOU RECEIVE", "YOU GIVE"] : ["YOU RECEIVE", "YOU PAY"]; }
  function iconDefinition(item) {
    const potionKey = item.metadata?.potion?.id ? `${item.material}:${item.metadata.potion.id}` : null;
    if (potionKey && iconManifest.potionVariants?.[potionKey]) return [{src: iconManifest.potionVariants[potionKey], preRendered: true}];
    const definition = iconManifest.materials[item.material] || iconManifest.fallback;
    const layers = [...definition.layers];
    const trim = item.metadata?.armorTrim?.material?.toUpperCase().replaceAll(" ", "_");
    if (trim && definition.variants?.armorTrim?.[trim]) layers.push(...definition.variants.armorTrim[trim]);
    return layers;
  }
  const iconItemRegistry = new Map();
  const iconKeys = new Map();
  const glintMaterials = new Set(["ENCHANTED_GOLDEN_APPLE", "ENCHANTED_BOOK", "NETHER_STAR", "END_CRYSTAL", "EXPERIENCE_BOTTLE"]);
  const hasGlint = item => item.metadata?.glintOverride !== false && (item.metadata?.glintOverride === true || glintMaterials.has(item.material) || item.metadata?.enchantments?.length || item.metadata?.storedEnchantments?.length);
  function registerIcon(item) {
    const signature = canonicalRasterKey(item);
    let key = iconKeys.get(signature);
    if (!key) {
      key = `icon-${iconKeys.size + 1}`;
      iconKeys.set(signature, key);
      iconItemRegistry.set(key, item);
    }
    return key;
  }
  function createItemIcon(item, extraClass = "") {
    const definitions = iconDefinition(item);
    const enchanted = hasGlint(item), key = registerIcon(item);
    const icon = document.createElement("span");
    icon.className = `minecraft-item-icon${enchanted ? " enchanted" : ""}${extraClass ? ` ${extraClass}` : ""}`;
    icon.dataset.iconKey = key;
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", publicItemName(item.displayName));
    const canvas = document.createElement("canvas");
    canvas.className = "item-raster";
    canvas.width = 16;
    canvas.height = 16;
    canvas.setAttribute("aria-hidden", "true");
    icon.append(canvas);
    const silhouette = definitions.find(layer => !layer.tintSource)?.src || definitions[0]?.src;
    const glintTexture = iconManifest.glint?.item || "minecraft/vanilla/textures/misc/enchanted_glint_item.png";
    if (enchanted && silhouette) {
      const glint = document.createElement("span");
      glint.className = "item-glint";
      glint.style.setProperty("--item-silhouette", `url('${cssAssetBase}${silhouette}')`);
      glint.style.setProperty("--glint-texture", `url('${cssAssetBase}${glintTexture}')`);
      glint.setAttribute("aria-hidden", "true");
      icon.append(glint);
    }
    return icon;
  }

  function minecraftText(value, className = "") {
    const text = String(value ?? "");
    const glyph = character => {
      const code = character.codePointAt(0), width = fontManifest?.widths?.[code] || 6;
      if (!fontManifest || code < 32 || code > 126) return part("span", "mc-fallback", character);
      const node = decorative(part("span", character === " " ? "mc-glyph space" : "mc-glyph"));
      node.style.setProperty("--mc-col", code % 16);
      node.style.setProperty("--mc-row", Math.floor(code / 16));
      node.style.setProperty("--mc-width", width);
      return node;
    };
    const words = className.split(/\s+/).includes("identifier") ? text.split(/([_:])/).filter(Boolean) : text.match(/\s+|\S+/g) || [];
    const line = labelled(part("span", "minecraft-bitmap-text " + className, decorative(part("span", "mc-text-value", text))), text);
    const texture = fontManifest?.texture || "minecraft/vanilla/textures/font/ascii.png";
    line.style.setProperty("--mc-font", `url('${cssAssetBase}${texture}')`);
    for (const word of words) {
      const letters = [...word].map(glyph);
      if (/^\s+$/.test(word)) line.append(...letters);
      else line.append(part("span", "mc-word", ...letters));
    }
    return line;
  }
  function floatingTooltipMarkup(item) {
    const details = itemMetadata(item), presentation = itemPresentation(item);
    const label = part("strong", "", minecraftText(presentation.customDisplayName || presentation.baseDisplayName));
    if (presentation.customDisplayName) details.unshift(presentation.baseDisplayName);
    return [label, ...details.map(detail => minecraftText(detail, "muted"))];
  }
  function showItemTooltip(anchor, item) {
    el.itemTooltip.replaceChildren(...floatingTooltipMarkup(item));
    el.itemTooltip.hidden = false;
    el.itemTooltip.style.visibility = "hidden";
    requestAnimationFrame(() => {
      if (el.itemTooltip.hidden) return;
      const margin = 10, anchorRect = anchor.getBoundingClientRect(), tooltipRect = el.itemTooltip.getBoundingClientRect(), viewport = visualViewport;
      const viewportLeft = viewport?.offsetLeft || 0, viewportTop = viewport?.offsetTop || 0, viewportRight = viewportLeft + (viewport?.width || innerWidth), viewportBottom = viewportTop + (viewport?.height || innerHeight);
      if (isMobile()) {
        el.itemTooltip.classList.add("mobile"); el.itemTooltip.style.left = `${viewportLeft + margin}px`; el.itemTooltip.style.right = `${Math.max(margin, innerWidth - viewportRight + margin)}px`; el.itemTooltip.style.bottom = "auto";
        el.itemTooltip.style.top = `${Math.max(viewportTop + margin, viewportBottom - tooltipRect.height - 76)}px`;
      } else {
        el.itemTooltip.classList.remove("mobile"); el.itemTooltip.style.right = "auto"; el.itemTooltip.style.bottom = "auto";
        let left = anchorRect.right + margin;
        if (left + tooltipRect.width > viewportRight - margin) left = anchorRect.left - tooltipRect.width - margin;
        let top = anchorRect.top;
        if (top + tooltipRect.height > viewportBottom - margin) top = viewportBottom - tooltipRect.height - margin;
        el.itemTooltip.style.left = `${Math.max(viewportLeft + margin, Math.min(left, viewportRight - tooltipRect.width - margin))}px`;
        el.itemTooltip.style.top = `${Math.max(viewportTop + margin, top)}px`;
      }
      el.itemTooltip.style.visibility = "visible";
    });
  }
  function hideItemTooltip() { el.itemTooltip.hidden = true; el.itemTooltip.style.visibility = "hidden"; }
  function bindItemTooltip(node, item) {
    node.addEventListener("pointerenter", () => showItemTooltip(node, item)); node.addEventListener("pointerleave", hideItemTooltip);
    node.addEventListener("focus", () => showItemTooltip(node, item)); node.addEventListener("blur", hideItemTooltip);
  }
  function itemPanel(item, amount, label, shopId, direction, side) {
    const presentation = itemPresentation(item);
    const quantity = transactionQuantity(amount, presentation.baseDisplayName, direction, side);
    const copy = part("span", "item-copy", part("strong", "fit-item-name", quantity));
    const button = part("button", "transaction-side", part("span", "transaction-label", label),
      part("span", "transaction-item", createItemIcon(item), copy));
    Object.assign(button.dataset, {inspectShop: shopId, inspectSide: side});
    return labelled(button, `Inspect ${label.toLowerCase()}: ${presentation.baseDisplayName}`);
  }
  const textFitObserver = new ResizeObserver(entries => entries.forEach(({target}) => fitItemText(target)));
  const identifierFitObserver = new ResizeObserver(entries => entries.forEach(({target}) => fitIdentifierText(target)));
  function fitItemText(node) {
    const bitmap = node.querySelector(".minecraft-bitmap-text");
    if (bitmap) {
      bitmap.style.setProperty("--heading-scale", String(Math.max(.78, Math.min(1.15, node.clientWidth / Math.max(1, bitmap.scrollWidth)))));
      return;
    }
    node.style.removeProperty("font-size");
    const normal = Number.parseFloat(getComputedStyle(node).fontSize) || 13;
    for (let size = normal; size >= 10; size -= .5) {
      node.style.fontSize = `${size}px`;
      if (node.scrollHeight <= Math.ceil(Number.parseFloat(getComputedStyle(node).lineHeight) * 2 + 1) && node.scrollWidth <= node.clientWidth + 1) break;
    }
  }
  function observeItemText(root) {
    root.querySelectorAll(".fit-item-name,.fit-inspector-heading").forEach(node => { textFitObserver.observe(node); fitItemText(node); });
    root.querySelectorAll(".minecraft-bitmap-text.identifier").forEach(node => { identifierFitObserver.observe(node); fitIdentifierText(node); });
  }
  function fitIdentifierText(node) {
    const text = node.getAttribute("aria-label") || "", available = node.parentElement?.clientWidth || node.clientWidth;
    const advance = [...text].reduce((sum, character) => sum + (fontManifest?.widths?.[character.codePointAt(0)] || 6), 0);
    const pixelSize = Math.max(1.2, Math.min(2, available / Math.max(1, advance)));
    node.style.setProperty("--identifier-pixel", `${pixelSize}px`);
    node.classList.toggle("identifier-wrap", advance * pixelSize > available + 1);
  }

  const mobileSurfaces = [el.drawer, el.inspector, el.results, filterFields];
  function sheetLabel(surface) { return surface.querySelector(".sheet-compact-label"); }
  function updateSheetHandle(surface, stateName) {
    const handle = surface.querySelector(".mobile-sheet-handle"); if (!handle) return;
    const expanded = stateName !== "collapsed" && stateName !== "hidden";
    handle.setAttribute("aria-expanded", String(expanded));
    handle.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${surface === filterFields ? "filters" : surface === el.results ? "search results" : "market details"}`);
  }
  function activateSheet(type, surface, label, nextState = "normal", returnFocus = null) {
    if (!isMobile()) return;
    hideSuggestions();
    for (const candidate of mobileSurfaces) candidate.classList.toggle("sheet-suppressed", candidate !== surface && candidate !== state.collapsedContext);
    surface.classList.add("mobile-sheet-active"); surface.dataset.sheetState = nextState;
    if (surface === el.results) surface.classList.add("mobile-sheet");
    if (surface === filterFields) surface.classList.add("open");
    if (label) sheetLabel(surface).textContent = label;
    state.sheet = {type, state: nextState, previous: nextState === "collapsed" ? state.sheet.previous || "normal" : nextState, surface, returnFocus: returnFocus || state.sheet.returnFocus, gesture: null};
    updateSheetHandle(surface, nextState);
    updateViewportMetrics();
  }
  function setSheetState(nextState) {
    const sheet = state.sheet, surface = sheet.surface; if (!isMobile() || !surface) return;
    if (nextState === "hidden") {
      surface.classList.remove("mobile-sheet-active", "mobile-sheet"); surface.classList.add("sheet-suppressed"); surface.dataset.sheetState = "hidden";
      if (surface === filterFields) surface.classList.remove("open");
      state.sheet = {type: null, state: "hidden", previous: sheet.previous || "normal", surface: null, returnFocus: null, gesture: null};
      sheet.returnFocus?.focus?.({preventScroll: true}); return;
    }
    const previous = nextState === "collapsed" ? (sheet.state === "expanded" ? "expanded" : "normal") : nextState;
    surface.dataset.sheetState = nextState; state.sheet.state = nextState; state.sheet.previous = previous;
    updateSheetHandle(surface, nextState);
    if (nextState === "collapsed") surface.querySelector(".mobile-sheet-handle")?.focus({preventScroll: true});
  }
  function toggleSheet() { setSheetState(state.sheet.state === "collapsed" ? state.sheet.previous || "normal" : "collapsed"); }
  function bindSheetSurface(surface) {
    const handle = surface.querySelector(".mobile-sheet-handle"); if (!handle) return;
    let handleGesture = null;
    handle.addEventListener("pointerdown", event => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const started = state.collapsedContext === surface ? "collapsed" : state.sheet.state;
      handleGesture = {id: event.pointerId, startY: event.clientY, moved: false, started, time: performance.now()};
      try { handle.setPointerCapture(event.pointerId); } catch { /* Pointer capture is best-effort across browsers. */ }
    });
    handle.addEventListener("pointermove", event => { if (handleGesture?.id === event.pointerId && Math.abs(event.clientY - handleGesture.startY) > 6) handleGesture.moved = true; });
    handle.addEventListener("pointerup", event => {
      const gesture = handleGesture; handleGesture = null; if (!gesture || gesture.id !== event.pointerId) return;
      const delta = event.clientY - gesture.startY, velocity = delta / Math.max(1, performance.now() - gesture.time);
      if (state.collapsedContext === surface) { if (!gesture.moved || delta < -35) restoreCollapsedContext(); return; }
      if (!gesture.moved) toggleSheet();
      else if (delta < -45 && gesture.started === "collapsed") setSheetState(state.sheet.previous || "normal");
      else if (delta > 45 && gesture.started !== "collapsed") setSheetState("collapsed");
      else if (delta > 80 && gesture.started === "collapsed" && velocity > .35) setSheetState("hidden");
    });
    handle.addEventListener("click", event => { if (event.detail === 0) state.collapsedContext === surface ? restoreCollapsedContext() : toggleSheet(); });
    surface.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch" || event.target.closest(".mobile-sheet-handle") || surface.scrollTop > 0) return;
      state.sheet.contentGesture = {id: event.pointerId, startY: event.clientY, startX: event.clientX};
    });
    surface.addEventListener("pointerup", event => {
      const gesture = state.sheet.contentGesture; state.sheet.contentGesture = null;
      if (!gesture || gesture.id !== event.pointerId || surface.scrollTop > 0) return;
      const dy = event.clientY - gesture.startY, dx = Math.abs(event.clientX - gesture.startX);
      if (dy > 70 && dy > dx * 1.5) setSheetState("collapsed");
    });
    surface.addEventListener("pointercancel", () => { state.sheet.contentGesture = null; });
  }
  mobileSurfaces.forEach(bindSheetSurface);

  function preserveDetailContext() {
    if (!isMobile()) return;
    const surface = !el.inspector.hidden ? el.inspector : !el.drawer.hidden ? el.drawer : null;
    if (!surface) return;
    state.collapsedContext = surface;
    surface.hidden = false;
    surface.classList.add("mobile-sheet-active", "mobile-context-tab");
    surface.classList.remove("sheet-suppressed");
    surface.dataset.sheetState = "collapsed";
    updateSheetHandle(surface, "collapsed");
    document.body.classList.toggle("inspector-open", surface === el.inspector);
    updateViewportMetrics();
  }
  function clearCollapsedContext(hide = true) {
    const surface = state.collapsedContext;
    if (!surface) return;
    surface.classList.remove("mobile-context-tab", "mobile-sheet-active");
    surface.dataset.sheetState = "hidden";
    if (hide) surface.hidden = true;
    state.collapsedContext = null;
    updateViewportMetrics();
  }
  function restoreCollapsedContext() {
    const surface = state.collapsedContext;
    if (!surface) return;
    hideMobileResults();
    state.collapsedContext = null;
    surface.classList.remove("mobile-context-tab", "sheet-suppressed");
    activateSheet("details", surface, sheetLabel(surface)?.textContent || "Market details", "normal", el.viewport);
  }

  function openBuilding(building) {
    closeInspector(); hideMobileResults(); filterFields.classList.remove("open"); state.mobileStack = [{type: "building", id: building.id}]; selectMap(building.id);
    if (snapshot && building.stallIds.length === 1) return openStall(adapter.getStall(building.stallIds[0]), null);
    state.drawerBuilding = building; state.drawerMode = "building"; renderBuildingDrawer(); showDrawer();
  }
  function showDrawer() { el.drawer.hidden = false; el.backdrop.hidden = false; if (isMobile()) activateSheet("details", el.drawer, state.drawerBuilding?.label || el.title.textContent, "normal", el.viewport); else requestAnimationFrame(() => selectOne("#drawer-close").focus()); }
  function closeDrawer() { closeInspector(); hideMobileResults(); el.drawer.hidden = true; el.drawer.classList.remove("mobile-sheet-active"); el.backdrop.hidden = true; state.drawerMode = null; state.drawerBuilding = null; state.highlightShop = null; state.mobileStack = []; state.searchReturn = false; selectMap(null); }
  function renderBuildingDrawer() {
    const building = state.drawerBuilding;
    if (!snapshot) {
      el.kicker.textContent = "Market building";
      el.title.textContent = building.label;
      el.summary.textContent = "Purchase sign locations";
      el.back.hidden = true;
      const notice = document.createElement("p");
      notice.textContent = "Live shop and rent data is temporarily unavailable.";
      const groups = document.createElement("div");
      groups.className = "building-stall-groups";
      for (const floor of building.floors) {
        const section = document.createElement("section");
        section.className = "stall-group";
        const title = document.createElement("h3");
        title.textContent = floor.name;
        section.append(title);
        for (const id of floor.stallIds) {
          const stall = layout.stalls.find(entry => entry.id === id);
          const row = document.createElement("div");
          const name = document.createElement("strong");
          name.textContent = displayStall(id);
          row.append(name);
          for (const sign of stall.purchaseSigns) {
            const coordinates = document.createElement("span");
            coordinates.className = "coordinates";
            const label = document.createElement("span");
            label.textContent = coordinateLabel(sign);
            const copy = document.createElement("button");
            copy.type = "button";
            copy.className = "copy-coordinates";
            copy.textContent = "Copy";
            copy.dataset.copy = coordinateValue(sign);
            copy.setAttribute("aria-label", "Copy coordinates " + label.textContent);
            coordinates.append(label, copy);
            row.append(coordinates);
          }
          section.append(row);
        }
        groups.append(section);
      }
      el.content.replaceChildren(notice, groups);
      bindCopy(el.content);
      return;
    }
    const totalShops = building.stallIds.reduce((sum, id) => sum + (adapter.getStall(id)?.shops.length || 0), 0);
    const multipleFloors = building.floors.length > 1;
    el.kicker.textContent = "Market building"; el.title.textContent = building.label; el.summary.textContent = `${building.stallIds.length} stalls · ${totalShops} shops`; el.back.hidden = true;
    const anyMatch = building.stallIds.some(id => state.matching.has(id));
    const groups = part("div", "building-stall-groups");
    for (const floor of [...building.floors].sort((a, b) => a.index - b.index)) {
      const ids = [...floor.stallIds].sort((left, right) =>
        Number(state.matching.has(right)) - Number(state.matching.has(left)) || C.naturalCompare(left, right));
      const cards = ids.map(id => stallCard(adapter.getStall(id), state.matching.has(id)));
      groups.append(part("section", "stall-group", multipleFloors && part("h3", "", floor.name),
        part("div", "stall-card-list", ...cards)));
    }
    el.content.replaceChildren(groups);
    if (!anyMatch) groups.before(part("p", "filter-empty-notice", "No shops in this building match the current filters."));
    hydrateOwnerVisuals(el.content);
    el.content.querySelectorAll("[data-stall]").forEach(node => node.onclick = () => openStall(adapter.getStall(node.dataset.stall), building));
  }
  function stallCard(stall, matches = true) {
    const stock = stall.shops.reduce((sum, shop) => sum + shop.stockCount, 0);
    const categories = [...new Set(stall.shops.map(shop => ({ SELL: "Selling", BUY: "Buying", TRADE: "Trading" })[shop.direction]))].join(" · ") || "No shops listed";
    const count = stall.shops.length;
    const copy = part("span", "stall-card-copy", part("span", "stall-number", displayStall(stall.id)),
      part("strong", "", stall.owner.name), part("small", "", `${ownerType(stall.owner)} · ${count} shop${count === 1 ? "" : "s"}`),
      part("small", "", categories), !matches && part("small", "filter-no-match", "No shops in this stall match the current filters."));
    const button = part("button", matches ? "stall-card" : "stall-card filter-unmatched", ownerVisual(stall.owner), copy,
      part("span", "stock-line", stock > 0 ? "In stock" : "No stock"));
    button.dataset.stall = stall.id;
    return button;
  }
  function ownershipDuration(date) {
    if (!date) return "Not currently owned";
    const days = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86400000));
    if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
    const months = Math.floor(days / 30); return `${months} month${months === 1 ? "" : "s"}`;
  }
  function openStall(stall, fromBuilding = state.drawerBuilding, shopId = null) {
    if (!stall) return;
    closeInspector(); hideMobileResults(); state.drawerMode = "stall";
    state.drawerBuilding = fromBuilding || layout.buildings.find(building => building.id === stall.buildingId);
    state.highlightShop = shopId; selectMap(stall.buildingId, stall.id);
    const building = layout.buildings.find(item => item.id === stall.buildingId), floor = building.floors.find(item => item.index === stall.floor);
    el.kicker.textContent = `${building.label} · ${floor?.name || C.floorName(stall.floor)}`; el.title.textContent = displayStall(stall.id);
    el.summary.textContent = stall.owner.type === "NONE" ? "Available market stall" : `${ownerType(stall.owner)} owned · ${stall.shops.length} shops`;
    el.back.hidden = !fromBuilding || building.stallIds.length === 1;
    renderStallContents(stall, shopId);
    hydrateOwnerVisuals(el.content);
    state.mobileStack = [...state.mobileStack.filter(entry => entry.type !== "stall"), {type: "stall", id: stall.id}]; showDrawer(); bindDrawerActions();
    if (shopId) requestAnimationFrame(() => el.content.querySelector(".shop-card.highlight")?.scrollIntoView({ block: "center" }));
  }

  function renderStallContents(stall, shopId) {
    const since = stall.ownerSince
      ? `Owned for ${ownershipDuration(stall.ownerSince)} · since ${new Date(stall.ownerSince).toLocaleDateString()}`
      : "Ready to rent";
    const hero = part("div", "stall-hero", ownerVisual(stall.owner, true), part("div", "",
      part("p", "eyebrow", stall.owner.type === "NONE" ? "Available" : "Current owner"),
      part("h3", "", stall.owner.name), part("p", "", since)));
    const detail = (label, value) => part("div", "", part("small", "", label), value);
    const grid = part("div", "detail-grid", detail("Rent remaining", rentMarkup(stall)),
      detail("Members", part("strong", "", stall.members.length)), detail("Shops", part("strong", "", stall.shops.length)));
    const list = part("div", "shop-list");
    const ordered = [...stall.shops].sort((a, b) => Number(b.stockCount > 0) - Number(a.stockCount > 0));
    for (const shop of ordered) list.append(shopCard(shop, shop.id === shopId));
    if (!ordered.length) list.append(part("div", "shop-card empty",
      part("strong", "", "This stall is ready for its next shop."), part("small", "", "Ownership and live shop data will appear here.")));
    el.content.replaceChildren(hero, locationMarkup(stall.location), grid);
    if (stall.members.length) el.content.append(part("section", "member-list",
      part("h3", "", "Members"), part("p", "", stall.members.join(" · "))));
    el.content.append(part("h3", "", "Shops"), list);
  }
  const PRICE_BADGE_KINDS = new Set(["cheap", "fair", "pricey"]);
  function hydratePriceBadges(container) {
    container.querySelectorAll('.shop-card[data-shop]').forEach(card => {
      const shop = adapter.getShops().find(candidate => String(candidate.id) === card.dataset.shop);
      if (!shop) return;
      const badge = window.EnthusiaMarketMap.shopBadge?.(shop);
      if (!badge || typeof badge !== 'object' || !PRICE_BADGE_KINDS.has(badge.kind)) return;
      const node = document.createElement('span');
      node.className = 'price-badge ' + badge.kind;
      node.textContent = String(badge.text || '');
      card.querySelector('header').after(node);
    });
  }
  function shopCard(shop, highlight) {
    const labels = transactionLabels(shop.direction), action = { SELL: "Selling", BUY: "Buying", TRADE: "Trading" }[shop.direction];
    const out = shop.stockCount <= 0;
    const owner = part("strong", "", shop.owner.name);
    owner.title = shop.owner.name;
    const card = part("article", "shop-card", part("header", "", part("span", "direction", action),
      part("small", "", "Shop by ", owner)), out && part("strong", "stock-badge", "Out of stock"),
      part("div", "transaction-grid",
        itemPanel(shop.sellItem, shop.sellAmount, labels[0], shop.id, shop.direction, "sellItem"),
        decorative(part("span", "transaction-arrow", "⇄")),
        itemPanel(shop.costItem, shop.costAmount, labels[1], shop.id, shop.direction, "costItem")),
      part("footer", "", part("span", "", `${shop.stockCount} in stock · ${shop.availableTrades} trades available`),
        locationMarkup(shop.interaction, true)));
    card.classList.toggle("highlight", highlight);
    card.classList.toggle("out-of-stock", out);
    card.dataset.shop = shop.id;
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    return labelled(card, `Inspect ${action.toLowerCase()} shop by ${shop.owner.name}`);
  }
  function bindDrawerActions() {
    hydratePriceBadges(el.content);
    bindCopy(el.content);
    observeItemText(el.content);
    el.content.querySelectorAll(".shop-card[data-shop]").forEach(card => {
      const openDefault = () => openInspector(Number(card.dataset.shop));
      card.onclick = event => { if (!event.target.closest("button")) openDefault(); };
      card.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDefault(); } };
    });
    el.content.querySelectorAll("[data-inspect-shop]").forEach(button => button.onclick = event => {
      event.stopPropagation(); openInspector(Number(button.dataset.inspectShop), button.dataset.inspectSide);
    });
    refreshRentCountdowns();
  }

  function inspectorEntry(shop, side, item, role, depth = 0, context = null) { return { shop, side, item, role, depth, context }; }
  function openInspector(shopId, side = null, match = null) {
    const shop = adapter.getShops().find(candidate => candidate.id === shopId);
    if (!shop) return;
    hideMobileResults(); state.mobileStack.push({type: "shop", id: shop.id});
    const selectedSide = side || (shop.direction === "BUY" ? "sellItem" : "sellItem");
    const labels = transactionLabels(shop.direction);
    state.inspectorHistory = [inspectorEntry(shop, selectedSide, shop[selectedSide], selectedSide === "sellItem" ? labels[0] : labels[1])];
    if (match?.contained && match.container) {
      const containerSide = match.side;
      const role = containerSide === "sellItem" ? labels[0] : labels[1];
      let containerItem = shop[containerSide]; state.inspectorHistory = [inspectorEntry(shop, containerSide, containerItem, role, 0)];
      for (let index = 0; index < Math.max(0, match.path.length - 1); index += 1) {
        const step = match.path[index], child = containerItem.metadata?.container?.contents?.find((value, childIndex) => step.slot == null ? childIndex === step.index : value.slot === step.slot)?.item;
        if (!child) break; containerItem = child; state.inspectorHistory.push(inspectorEntry(shop, containerSide, containerItem, role, index + 1));
      }
      state.inspectorHistory.at(-1).context = { focusMaterial: match.item.material };
    }
    renderInspector();
  }
  function closeInspector() { el.inspector.hidden = true; el.inspector.classList.remove("mobile-sheet-active"); state.inspectorHistory = []; hideItemTooltip(); document.body.classList.remove("inspector-open"); state.mobileStack = state.mobileStack.filter(entry => !["shop", "container"].includes(entry.type)); }
  function selectInspectorSide(shop, side) {
    const labels = transactionLabels(shop.direction);
    state.inspectorHistory = [inspectorEntry(shop, side, shop[side], side === "sellItem" ? labels[0] : labels[1])];
    renderInspector();
  }
  function inspectContained(item, context, depth) {
    if (depth > 4) return;
    const current = state.inspectorHistory.at(-1);
    state.inspectorHistory.push(inspectorEntry(current.shop, current.side, item, current.role, depth, context));
    state.mobileStack.push({type: "container", material: item.material});
    renderInspector();
  }
  function inspectorItemDetails(item) {
    const metadata = itemMetadata(item), presentation = itemPresentation(item);
    const heading = presentation.customDisplayName || presentation.baseDisplayName;
    const title = part("div", "", part("h3", "fit-inspector-heading", minecraftText(heading)));
    if (presentation.customDisplayName) title.append(part("p", "", minecraftText(presentation.baseDisplayName, "muted")));
    const tooltip = part("section", "minecraft-tooltip", part("div", "inspected-item", createItemIcon(item, "large"), title));
    if (metadata.length) tooltip.append(part("ul", "", ...metadata.map(detail => part("li", "", minecraftText(detail, "muted")))));
    tooltip.append(part("code", "", minecraftText("minecraft:" + item.material.toLowerCase(), "identifier")));
    return tooltip;
  }
  const canvasImageCache = new Map();
  const canonicalRasterCache = new Map();
  function loadCanvasImage(relative) {
    const source = `${assetBase}${relative}`;
    if (!canvasImageCache.has(source)) canvasImageCache.set(source, new Promise((resolve, reject) => {
      const image = new Image(); image.decoding = "async"; image.onload = () => resolve(image); image.onerror = reject; image.src = source;
    }).catch(error => { canvasImageCache.delete(source); throw error; }));
    return canvasImageCache.get(source);
  }
  function tintCanvas(canvas, tint) {
    const context = canvas.getContext("2d"), color = String(tint || "#FFFFFF").match(/[0-9a-f]{2}/gi)?.map(value => Number.parseInt(value, 16)) || [255,255,255];
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      pixels.data[index] = Math.round(pixels.data[index] * color[0] / 255);
      pixels.data[index + 1] = Math.round(pixels.data[index + 1] * color[1] / 255);
      pixels.data[index + 2] = Math.round(pixels.data[index + 2] * color[2] / 255);
    }
    context.putImageData(pixels, 0, 0); return canvas;
  }
  function canonicalRasterKey(item, includeGlint) {
    const {potion, armorTrim} = item.metadata || {};
    // Only scalar inputs used when painting the canvas belong in its key.
    return JSON.stringify([item.material, potion?.id, potion?.color, armorTrim?.material, Boolean(includeGlint && hasGlint(item))]);
  }
  async function canonicalItemRaster(item, includeGlint = false) {
    const key = canonicalRasterKey(item, includeGlint);
    if (canonicalRasterCache.has(key)) return canonicalRasterCache.get(key);
    const promise = (async () => {
      const layers = iconDefinition(item), size = layers[0]?.rasterSize ?? 16;
      const icon = document.createElement("canvas"); icon.width = size; icon.height = size;
      const iconContext = icon.getContext("2d"); iconContext.imageSmoothingEnabled = false;
      for (const layer of layers) {
        const image = await loadCanvasImage(layer.src), layerCanvas = document.createElement("canvas"); layerCanvas.width = size; layerCanvas.height = size;
        const layerContext = layerCanvas.getContext("2d"); layerContext.imageSmoothingEnabled = false; layerContext.drawImage(image, 0, 0, size, size);
        if (layer.tint || layer.tintSource) tintCanvas(layerCanvas, layer.tint || item.metadata?.potion?.color || layer.defaultTint);
        iconContext.drawImage(layerCanvas, 0, 0);
      }
      if (includeGlint && hasGlint(item) && iconManifest.glint?.item) {
        const glintImage = await loadCanvasImage(iconManifest.glint.item), glint = document.createElement("canvas"); glint.width = size; glint.height = size;
        const glintContext = glint.getContext("2d"); glintContext.imageSmoothingEnabled = false; glintContext.globalAlpha = .58; glintContext.drawImage(glintImage, 0, 0, size, size);
        glintContext.globalCompositeOperation = "destination-in"; glintContext.drawImage(icon, 0, 0);
        iconContext.globalCompositeOperation = "lighter"; iconContext.drawImage(glint, 0, 0); iconContext.globalCompositeOperation = "source-over";
      }
      return icon;
    })();
    promise.catch(() => canonicalRasterCache.delete(key));
    canonicalRasterCache.set(key, promise);
    return promise;
  }
  async function renderItemIconNode(node) {
    if (node.dataset.rasterRendered === "true") return;
    const item = iconItemRegistry.get(node.dataset.iconKey), canvas = node.querySelector(".item-raster");
    if (!item || !canvas) return;
    let raster;
    try {
      raster = await canonicalItemRaster(item, false);
    } catch {
      // A failed network request should not leave an empty slot.
      if (!node.isConnected) return;
      raster = await canonicalItemRaster(item, false);
    }
    canvas.width = raster.width;
    canvas.height = raster.height;
    const context = canvas.getContext("2d");
    context.drawImage(raster, 0, 0); node.dataset.rasterRendered = "true";
  }
  function hydrateItemRasters(root = document) {
    root.querySelectorAll?.(".minecraft-item-icon[data-icon-key]").forEach(node => renderItemIconNode(node).catch(error => { node.dataset.rasterError = error.message; }));
  }
  const itemRasterObserver = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (!(node instanceof Element)) return;
    if (node.matches?.(".minecraft-item-icon[data-icon-key]")) renderItemIconNode(node).catch(error => { node.dataset.rasterError = error.message; });
    hydrateItemRasters(node);
  })));
  itemRasterObserver.observe(document.body, {childList: true, subtree: true});
  async function drawMinecraftText(context, text, x, y, color, rightAligned = false) {
    const font = await loadCanvasImage(fontManifest.texture), widths = [...String(text)].map(character => fontManifest.widths?.[character.codePointAt(0)] || 6);
    const total = widths.reduce((sum, width) => sum + width, 0), layer = document.createElement("canvas"); layer.width = 176; layer.height = 76;
    const layerContext = layer.getContext("2d"); layerContext.imageSmoothingEnabled = false; let cursor = rightAligned ? x - total : x;
    for (const [index, character] of [...String(text)].entries()) {
      const code = character.codePointAt(0), width = widths[index];
      const visibleWidth = Math.max(1, width - 1);
      if (code >= 32 && code <= 126 && character !== " ") layerContext.drawImage(font, (code % 16) * 8, Math.floor(code / 16) * 8, visibleWidth, 8, cursor, y, visibleWidth, 8);
      cursor += width;
    }
    layerContext.globalCompositeOperation = "source-in"; layerContext.fillStyle = color; layerContext.fillRect(0, 0, 176, 76); context.drawImage(layer, 0, 0);
  }
  const shulkerRenderState = new WeakMap(), shulkerRenderTokens = new WeakMap(), activeShulkerCanvases = new Set();
  async function renderShulkerCanvas(canvas, item) {
    const renderToken = (shulkerRenderTokens.get(canvas) || 0) + 1; shulkerRenderTokens.set(canvas, renderToken);
    shulkerRenderState.set(canvas, item); activeShulkerCanvases.add(canvas); canvas.dataset.rendered = "false";
    const frame = canvas.closest(".shulker-frame"), wrapper = canvas.parentElement;
    const styles = getComputedStyle(frame), desiredCssWidth = Math.min(352, Math.max(1, frame.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight)));
    const dpr = devicePixelRatio || 1, backingScale = 1;
    canvas.width = 176; canvas.height = 76;
    wrapper.style.width = `${desiredCssWidth}px`; wrapper.style.height = `${desiredCssWidth * 76 / 176}px`;
    const context = canvas.getContext("2d"); context.imageSmoothingEnabled = false; context.setTransform(backingScale, 0, 0, backingScale, 0, 0); context.clearRect(0, 0, 176, 76);
    const gui = await loadCanvasImage(iconManifest.gui.shulker); if (shulkerRenderTokens.get(canvas) !== renderToken) return; context.drawImage(gui, 0, 0, 176, 76, 0, 0, 176, 76);
    await drawMinecraftText(context, publicItemName(item.metadata?.customName || item.displayName), 8, 6, "#404040");
    canvas.dataset.rendered = "true"; canvas.dataset.backingScale = String(backingScale); canvas.dataset.cssWidth = String(desiredCssWidth); canvas.dataset.dpr = String(dpr);
  }
  const shulkerResizeObserver = new ResizeObserver(entries => entries.forEach(({target}) => {
    const canvas = target.querySelector(".shulker-visual"), item = canvas && shulkerRenderState.get(canvas);
    if (item) requestAnimationFrame(() => renderShulkerCanvas(canvas, item));
  }));
  addEventListener("resize", () => activeShulkerCanvases.forEach(canvas => { const item = shulkerRenderState.get(canvas); if (item && canvas.isConnected) renderShulkerCanvas(canvas, item); else activeShulkerCanvases.delete(canvas); }), {passive:true});
  function stackContents(child, countClass) {
    const nodes = [createItemIcon(child)];
    if (child.amount > 1) nodes.push(part("span", countClass, minecraftText(child.amount)));
    return nodes;
  }
  function slotLabel(child) {
    return child ? `${child.amount} ${publicItemName(child.displayName)}` : "Empty slot";
  }
  function shulkerFrame(item, context) {
    const slots = new Map(item.metadata.container.contents.map(value => [value.slot, value.item]));
    const canvas = decorative(part("canvas", "shulker-visual"));
    canvas.width = 176;
    canvas.height = 76;
    const items = decorative(part("div", "shulker-item-grid"));
    const buttons = part("div", "shulker-slot-grid");
    for (let slot = 0; slot < 27; slot++) {
      const child = slots.get(slot);
      const cell = part("span", "shulker-item-cell");
      const button = labelled(part("button", "minecraft-slot"), slotLabel(child));
      button.dataset.containerSlot = slot;
      button.disabled = !child;
      if (child) {
        cell.append(...stackContents(child, "shulker-stack-count"));
        button.classList.toggle("focused-match", context?.focusMaterial === child.material);
      }
      items.append(cell);
      buttons.append(button);
    }
    const frame = part("div", "shulker-frame", part("div", "minecraft-shulker-window", canvas, items, buttons));
    frame.dataset.shulkerColor = item.metadata.shulkerColor || "Natural";
    return frame;
  }
  function bundleTooltip(item, context) {
    const {container, customName} = item.metadata;
    const maximum = Math.max(1, container.capacityMax || 64), used = Math.max(0, container.capacityUsed || 0);
    const full = used >= maximum;
    const texture = file => `url('${cssAssetBase}${file}')`;
    const grid = part("div", "bundle-item-grid");
    container.contents.forEach(({item: child}, index) => {
      const button = labelled(part("button", "bundle-slot", ...stackContents(child, "stack-count")), slotLabel(child));
      button.classList.toggle("focused-match", context?.focusMaterial === child.material);
      button.style.setProperty("--bundle-slot", texture(iconManifest.gui.bundleSlot));
      button.dataset.containerIndex = index;
      grid.append(button);
    });
    const fill = part("span");
    fill.style.width = Math.min(100, used / maximum * 100) + "%";
    const bar = labelled(part("div", full ? "bundle-capacity full" : "bundle-capacity", fill),
      `${used} of ${maximum} bundle capacity used`);
    bar.style.setProperty("--bundle-border", texture(iconManifest.gui.bundleBorder));
    bar.style.setProperty("--bundle-fill", texture(full ? iconManifest.gui.bundleFull : iconManifest.gui.bundleFill));
    return part("div", "minecraft-bundle-tooltip",
      part("div", "bundle-title", minecraftText(publicItemName(customName || "Bundle"))), grid,
      part("div", "bundle-capacity-label", minecraftText(full ? "Full!" : `${used}/${maximum}`)), bar);
  }
  function containerMarkup({item, context}) {
    const container = item.metadata?.container;
    if (!container) return document.createDocumentFragment();
    const shulker = container.type === "SHULKER";
    return part("section", shulker ? "container-inspection" : "container-inspection bundle-inspection",
      part("h3", "", itemPresentation(item).baseDisplayName + " contents"),
      shulker ? shulkerFrame(item, context) : bundleTooltip(item, context));
  }
  function inspectorTab(entry, side, label, amount) {
    const item = entry.shop[side];
    const quantity = transactionQuantity(amount, itemPresentation(item).baseDisplayName, entry.shop.direction, side);
    const button = part("button", "", part("span", "transaction-tab-label", label),
      createItemIcon(item), part("strong", "", quantity));
    button.classList.toggle("active", entry.side === side && state.inspectorHistory.length === 1);
    button.dataset.inspectorSide = side;
    return button;
  }
  function renderInspector() {
    const entry = state.inspectorHistory.at(-1), { shop, item } = entry;
    const labels = transactionLabels(shop.direction), action = { SELL: "Selling", BUY: "Buying", TRADE: "Trading" }[shop.direction];
    el.inspector.hidden = false; document.body.classList.add("inspector-open");
    const presentation = itemPresentation(item);
    el.inspectorKicker.textContent = `${action} · ${entry.role}`; el.inspectorTitle.textContent = "Item details";
    const backLabel = state.inspectorHistory.length > 1 ? `Back to ${publicItemName(state.inspectorHistory.at(-2).item.displayName)}` : state.searchReturn ? "Back to search results" : "Back to stall";
    const back = part("button", "inspector-back mobile-navigation-back", "← " + backLabel);
    back.type = "button";
    el.inspectorContent.replaceChildren(back,
      part("section", "inspector-shop-context", part("span", "", "Shop by ", part("strong", "", shop.owner.name)),
        locationMarkup(shop.interaction, true)),
      part("div", "inspector-transaction-tabs", inspectorTab(entry, "sellItem", labels[0], shop.sellAmount),
        inspectorTab(entry, "costItem", labels[1], shop.costAmount)),
      inspectorItemDetails(item), containerMarkup(entry));
    bindCopy(el.inspectorContent);
    observeItemText(el.inspectorContent);
    const shulkerCanvas = el.inspectorContent.querySelector(".shulker-visual");
    if (shulkerCanvas) { shulkerResizeObserver.observe(shulkerCanvas.closest(".shulker-frame")); renderShulkerCanvas(shulkerCanvas, item).catch(error => { shulkerCanvas.dataset.renderError = error.message; }); }
    el.inspectorContent.querySelectorAll("[data-inspector-side]").forEach(button => button.onclick = () => selectInspectorSide(shop, button.dataset.inspectorSide));
    el.inspectorContent.querySelector(".inspector-back")?.addEventListener("click", () => {
      if (state.inspectorHistory.length > 1) { state.inspectorHistory.pop(); state.mobileStack.pop(); renderInspector(); }
      else if (state.searchReturn) { closeInspector(); el.drawer.hidden = true; el.backdrop.hidden = true; showMobileResults(); }
      else { closeInspector(); if (!el.drawer.hidden) showDrawer(); }
    });
    const container = item.metadata?.container;
    el.inspectorContent.querySelectorAll("[data-container-slot]").forEach(button => button.onclick = () => {
      const child = container.contents.find(value => value.slot === Number(button.dataset.containerSlot))?.item;
      if (child) inspectContained(child, null, entry.depth + 1);
    });
    el.inspectorContent.querySelectorAll("[data-container-index]").forEach(button => {
      button.onclick = () => inspectContained(container.contents[Number(button.dataset.containerIndex)].item, null, entry.depth + 1);
    });
    el.inspectorContent.querySelectorAll("[data-container-slot]").forEach(button => {
      const child = container.contents.find(value => value.slot === Number(button.dataset.containerSlot))?.item;
      if (child) bindItemTooltip(button, child);
    });
    el.inspectorContent.querySelectorAll("[data-container-index]").forEach(button => bindItemTooltip(button, container.contents[Number(button.dataset.containerIndex)].item));
    requestAnimationFrame(() => el.inspectorContent.querySelector(".focused-match")?.scrollIntoView({ block: "center" }));
    if (isMobile()) activateSheet("details", el.inspector, presentation.customDisplayName || presentation.baseDisplayName, "expanded", el.viewport);
  }

  function matchingShops(stall) {
    const filter = state.filters;
    if ((filter.floor !== "ALL" && stall.floor !== Number(filter.floor)) || (filter.owner !== "ALL" && stall.owner.type !== filter.owner) || !matchesRentFilter(stall, filter.rent)) return [];
    return stall.shops.filter(shop => (filter.shop === "ALL" || shop.direction === filter.shop) && (filter.stock === "ALL" || (filter.stock === "IN" ? shop.stockCount > 0 : shop.stockCount <= 0)));
  }
  function matchesFilters(stall) {
    const baseMatches = (state.filters.floor === "ALL" || stall.floor === Number(state.filters.floor)) && (state.filters.owner === "ALL" || stall.owner.type === state.filters.owner) && matchesRentFilter(stall, state.filters.rent);
    if (!baseMatches) return false;
    if (!stall.shops.length) return state.filters.shop === "ALL" && state.filters.stock === "ALL";
    return matchingShops(stall).length > 0;
  }
  function applyFilters() {
    state.matching = snapshot ? new Set(snapshot.stalls.filter(matchesFilters).map(stall => stall.id)) : new Set(layout.stalls.map(stall => stall.id));
    for (const stall of layout.stalls) stallElements.get(stall.id).classList.toggle("filtered", !state.matching.has(stall.id));
    for (const building of layout.buildings) buildingElements.get(building.id).classList.toggle("filtered", !building.stallIds.some(id => state.matching.has(id)));
    selectOne("#result-count").textContent = snapshot ? `${state.matching.size} of ${layout.stalls.length} stalls` : `${layout.stalls.length} stalls on the map`;
    const active = filterDefinitions.filter(({ key }) => state.filters[key] !== "ALL");
    const chips = active.map(({ key, label, selector }) => {
      const select = selectOne(selector);
      const display = select.options[select.selectedIndex]?.text || state.filters[key];
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.append(document.createTextNode(`${label}: ${display} `));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.removeFilter = key;
      remove.setAttribute("aria-label", `Remove ${label} filter`);
      remove.textContent = "×";
      remove.onclick = () => { state.filters[key] = "ALL"; select.value = "ALL"; applyFilters(); };
      chip.append(remove);
      return chip;
    });
    if (active.length) {
      const clear = document.createElement("button");
      clear.id = "clear-active-filters";
      clear.className = "clear-active-filters";
      clear.type = "button";
      clear.textContent = "Clear all filters";
      clear.onclick = clearFilters;
      chips.push(clear);
    }
    selectOne("#filter-chips").replaceChildren(...chips);
    if (state.drawerMode === "building" && state.drawerBuilding) renderBuildingDrawer();
    mapSubscribers.forEach(callback => callback());
  }
  function clearFilters() {
    state.filters = { floor: "ALL", owner: "ALL", shop: "ALL", stock: "ALL", rent: "ALL" };
    selectOne("#floor-filter").value = selectOne("#owner-filter").value = selectOne("#shop-filter").value = selectOne("#stock-filter").value = selectOne("#rent-filter").value = "ALL"; applyFilters();
  }
  function matchesRentFilter(stall, filter) {
    if (!filter || filter === "ALL") return true;
    if (filter === "AVAILABLE") return stall.owner.type === "NONE" && stall.available !== false;
    if ((stall.stallState || "OWNED") !== "OWNED" || stall.owner.type === "NONE" || !stall.nextRentAt) return false;
    const remaining = new Date(stall.nextRentAt).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return false;
    return filter === "UNDER_1_DAY" ? remaining <= 24 * 3600000 : filter === "UNDER_3_DAYS" ? remaining <= 72 * 3600000 : false;
  }
  for (const floor of [...new Set(layout.stalls.map(stall => stall.floor))].sort((a, b) => a - b)) {
    const option = document.createElement("option"); option.value = floor; option.textContent = C.floorName(floor); selectOne("#floor-filter").append(option);
  }
  for (const [selector, key] of [["#floor-filter", "floor"], ["#owner-filter", "owner"], ["#shop-filter", "shop"], ["#stock-filter", "stock"], ["#rent-filter", "rent"]]) {
    selectOne(selector).addEventListener("change", event => { state.filters[key] = event.target.value; applyFilters(); });
  }
  selectOne("#clear-filters").onclick = clearFilters;
  selectOne("#apply-filters").onclick = () => { applyFilters(); if (isMobile()) setSheetState("collapsed"); };
  selectOne("#collapse-filters").onclick = () => setSheetState("collapsed");
  selectOne("#mobile-filters").onclick = () => {
    closeInspector(); hideMobileResults(); el.drawer.hidden = true; el.backdrop.hidden = true;
    activateSheet("filters", filterFields, "Filters", "normal", selectOne("#mobile-filters"));
    selectOne("#mobile-filters").setAttribute("aria-expanded", "true");
  };

  function hideMobileResults() {
    el.results.classList.remove("mobile-sheet", "mobile-sheet-active");
    if (state.sheet.surface === el.results) state.sheet = {type: null, state: "hidden", previous: "normal", surface: null, returnFocus: null, gesture: null};
    state.mobileResultsOpen = false;
  }
  function showMobileResults() {
    if (!isMobile() || !state.lastSearch) return;
    state.mobileResultsOpen = true;
    activateSheet("results", el.results, state.lastSearch.query ? `Results for “${state.lastSearch.query}”` : "Search results", "normal", selectOne("#item-search"));
    el.resultsContent.scrollTop = 0;
  }

  function executeSearch(query = selectOne("#item-search").value) {
    const value = query.trim(), shops = value ? adapter.searchItems(value).map((shop, index) => ({shop, index})).sort((left, right) => Number(right.shop.stockCount > 0) - Number(left.shop.stockCount > 0) || left.index - right.index).map(entry => entry.shop) : [];
    selectOne("#item-search").value = value;
    state.lastSearch = {query: value, shops}; state.searchReturn = false;
    if (isMobile()) { preserveDetailContext(); el.backdrop.hidden = true; filterFields.classList.remove("open"); }
    else { closeInspector(); el.drawer.hidden = true; el.backdrop.hidden = true; state.drawerMode = null; state.drawerBuilding = null; }
    renderResults(value, shops); hideSuggestions(); selectOne("#item-search").blur();
    if (isMobile()) showMobileResults();
    return shops;
  }
  function resultSummary(shop) {
    const {item, contained, side, containerPath = []} = shop.match;
    const {baseDisplayName, variantSummary} = itemPresentation(item);
    const amount = side === "costItem" ? shop.costAmount : shop.sellAmount;
    const primary = contained ? `${item.amount}× ${baseDisplayName}` : transactionQuantity(amount, baseDisplayName, shop.direction, side);
    const summary = part("span", "", part("strong", "", primary));
    if (variantSummary) {
      const variant = part("small", "variant-summary", variantSummary);
      variant.title = variantSummary;
      summary.append(variant);
    }
    if (contained) {
      const path = containerPath.map(container => publicItemName(container.displayName)).join(" › ");
      summary.append(part("small", "contained-match", "Inside " + (path || publicItemName(shop.match.container.displayName))));
    }
    if (shop.stockCount <= 0) summary.append(part("strong", "stock-badge", "Out of stock"));
    const action = {SELL: "Selling", BUY: "Buying", TRADE: "Trading"}[shop.direction];
    summary.append(part("small", "", [action, displayStall(shop.stall.id), buildingNumber(shop.stall.buildingId),
      C.floorName(shop.stall.floor)].join(" · ")));
    return summary;
  }
  function resultCard(shop, index) {
    const match = shop.match;
    const leadingItem = match.contained ? match.containerPath?.[0] || match.container : match.item;
    const button = part("button", "result-main", createItemIcon(leadingItem), resultSummary(shop));
    button.dataset.resultIndex = index;
    const owner = part("div", "result-owner", ownerVisual(shop.stall.owner),
      part("span", "", part("small", "", "Stall owner"), part("strong", "", shop.stall.owner.name)));
    const card = part("article", "result-card", button, owner, locationMarkup(shop.interaction, true));
    card.classList.toggle("out-of-stock", shop.stockCount <= 0);
    return card;
  }
  function renderResults(query, shops) {
    if (!query) {
      el.resultsContent.replaceChildren(part("div", "empty-results validation-message",
        part("h2", "", "Enter an item to search"), part("p", "", "Type at least one character, then press Search.")));
      return;
    }
    const resolvedQuery = window.EnthusiaMarketAdapter.normalizeQuery(query);
    const displayQuery = resolvedQuery.replace(/\b\w/g, value => value.toUpperCase());
    const heading = shops.length ? `${shops.length} result${shops.length === 1 ? "" : "s"} for “${displayQuery}”` : `No current listings for ${displayQuery}`;
    const results = shops.length ? part("div", "result-list", ...shops.map(resultCard))
      : part("p", "no-results-copy", "Try another item, variant, or material name.");
    el.resultsContent.replaceChildren(part("p", "eyebrow", "Item results"), part("h2", "", heading), results);
    el.resultsContent.querySelectorAll("[data-result-index]").forEach(button => button.onclick = () => {
      const shop = shops[Number(button.dataset.resultIndex)], stall = shop.stall;
      state.searchReturn = isMobile(); clearCollapsedContext(); hideMobileResults(); clearFilters(); focusBuilding(stall.buildingId); openStall(stall, null, shop.id); openInspector(shop.id, shop.match.side, shop.match);
    });
    bindCopy(el.resultsContent);
    hydrateOwnerVisuals(el.resultsContent);
  }
  function focusBuilding(id) {
    const building = layout.buildings.find(item => item.id === id), point = px(building.labelPoint), rect = el.viewport.getBoundingClientRect(), scale = Math.max(state.view.scale, 2);
    state.view = { scale, x: rect.width / 2 - point.x * scale, y: rect.height / 2 - point.y * scale }; applyView(); selectMap(id);
  }
  function relativeUpdate(value) {
    if (!value) return "";
    const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return "Last updated just now";
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `Last updated ${minutes}m ago` : `Last updated ${Math.floor(minutes / 60)}h ago`;
  }
  function renderConnectionStatus(status = connectionStatus) {
    connectionStatus = status;
    const labels = {live: "Live", connecting: "Connecting", reconnecting: "Reconnecting — showing saved market data", offline: "Offline — showing saved market data", unavailable: "Live shop data is temporarily unavailable.", fixture: "Local fixture"};
    el.connection.className = `market-connection-status ${status.state}`;
    el.connection.dataset.source = status.source;
    el.connectionLabel.textContent = labels[status.state] || "Connecting";
    el.lastUpdated.textContent = status.source === "api" && status.updatedAt ? ` · ${relativeUpdate(status.updatedAt)}` : "";
    el.connection.title = status.source === "api" ? "Authoritative Market API data" : status.source === "fixture" ? "Local file fixture" : "Authoritative Market API data is unavailable";
  }
  setInterval(() => renderConnectionStatus(), 60000);
  function refreshSearchInPlace() {
    const query = state.lastSearch?.query;
    if (!query) return;
    const shops = adapter.searchItems(query).map((shop, index) => ({shop, index})).sort((left, right) => Number(right.shop.stockCount > 0) - Number(left.shop.stockCount > 0) || left.index - right.index).map(entry => entry.shop);
    state.lastSearch = {query, shops}; renderResults(query, shops);
  }
  function refreshMarketUi(stallId = null) {
    const selectedStall = state.selectedStall, building = state.drawerBuilding, highlightedShop = state.highlightShop;
    const openedFromBuilding = !el.back.hidden;
    const inspector = !el.inspector.hidden && state.inspectorHistory.length ? {shopId: state.inspectorHistory[0].shop.id, stallId: state.inspectorHistory[0].shop.stall.id, side: state.inspectorHistory[0].side} : null;
    const drawerScroll = el.content.scrollTop, inspectorScroll = el.inspectorContent.scrollTop, resultsScroll = el.resultsContent.scrollTop;
    applyFilters(); refreshSearchInPlace();
    if (state.drawerMode === "stall" && selectedStall) {
      const stall = adapter.getStall(selectedStall);
      if (stall) openStall(stall, openedFromBuilding ? building : null, highlightedShop); else closeDrawer();
    } else if (state.drawerMode === "building" && state.drawerBuilding) renderBuildingDrawer();
    if (inspector && (!stallId || inspector.stallId === stallId)) {
      const shop = adapter.getShops().find(candidate => candidate.id === inspector.shopId && candidate.stall.id === inspector.stallId);
      if (shop) openInspector(shop.id, inspector.side); else closeInspector();
    }
    requestAnimationFrame(() => { el.content.scrollTop = drawerScroll; el.inspectorContent.scrollTop = inspectorScroll; el.resultsContent.scrollTop = resultsScroll; });
  }
  let suggestionRevision = 0;
  function showSuggestions(event) {
    const input = selectOne("#item-search");
    if (event?.isComposing) return;
    const revision = ++suggestionRevision, query = input.value;
    queueMicrotask(() => renderSuggestions(query, revision));
  }
  function renderSuggestions(query, revision) {
    const input = selectOne("#item-search");
    if (revision !== suggestionRevision || input.value !== query) return;
    const normalized = query.trim().toLowerCase();
    const potionQuery = potionSearchTerms.some(term => normalized.includes(term));
    const items = normalized ? adapter.suggest(query, potionQuery ? 220 : 15) : [];
    state.suggestionIndex = -1; const box = selectOne("#search-suggestions");
    if (!items.length) { box.replaceChildren(); box.hidden = true; return; }
    const buttons = items.map((entry, index) => {
      const label = publicItemName(entry.displayName || entry.searchQuery), query = publicItemName(entry.searchQuery || label), subtitle = publicItemName(entry.subtitle);
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "option");
      button.dataset.suggestion = query;
      button.dataset.index = String(index);
      button.append(createItemIcon(entry.item || {material: entry.material, displayName: label, amount: 1}));
      const copy = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = label;
      copy.append(name);
      if (subtitle) {
        const detail = document.createElement("small");
        detail.textContent = subtitle;
        copy.append(detail);
      }
      button.append(copy);
      button.onclick = () => { selectOne("#item-search").value = query; executeSearch(); };
      return button;
    });
    box.replaceChildren(...buttons);
    box.hidden = false;
  }
  function hideSuggestions() { selectOne("#search-suggestions").hidden = true; state.suggestionIndex = -1; }
  selectOne("#item-search").addEventListener("input", showSuggestions);
  selectOne("#item-search").addEventListener("compositionend", showSuggestions);
  selectOne("#item-search").addEventListener("search", showSuggestions);
  selectOne("#item-search").addEventListener("focus", showSuggestions);
  selectOne("#item-search").onkeydown = event => {
    const buttons = [...selectOne("#search-suggestions").querySelectorAll("button")];
    if (event.key === "ArrowDown" && buttons.length) { event.preventDefault(); state.suggestionIndex = Math.min(buttons.length - 1, state.suggestionIndex + 1); }
    else if (event.key === "ArrowUp" && buttons.length) { event.preventDefault(); state.suggestionIndex = Math.max(0, state.suggestionIndex - 1); }
    else if (event.key === "Enter") { event.preventDefault(); if (state.suggestionIndex >= 0) selectOne("#item-search").value = buttons[state.suggestionIndex].dataset.suggestion; executeSearch(); }
    else if (event.key === "Escape") hideSuggestions();
    buttons.forEach((button, index) => button.classList.toggle("active", index === state.suggestionIndex));
  };
  document.addEventListener("pointerdown", event => {
    if (selectOne("#search-suggestions").hidden) return;
    const path = event.composedPath?.() || [];
    if (!path.includes(selectOne("#item-search")) && !path.includes(selectOne("#search-button")) && !path.includes(selectOne("#search-suggestions"))) hideSuggestions();
  });
  selectOne("#search-button").onclick = () => executeSearch(); selectOne("#drawer-close").onclick = closeDrawer; el.backdrop.onclick = closeDrawer;
  el.back.onclick = () => { closeInspector(); if (state.drawerBuilding) { state.drawerMode = "building"; renderBuildingDrawer(); showDrawer(); } };
  selectOne("#inspector-close").onclick = () => isMobile() ? closeDrawer() : closeInspector();
  selectOne("#zoom-in").onclick = () => zoomAt(1.2, el.viewport.getBoundingClientRect().left + el.viewport.clientWidth / 2, el.viewport.getBoundingClientRect().top + el.viewport.clientHeight / 2);
  selectOne("#zoom-out").onclick = () => zoomAt(.83, el.viewport.getBoundingClientRect().left + el.viewport.clientWidth / 2, el.viewport.getBoundingClientRect().top + el.viewport.clientHeight / 2);
  selectOne("#fit-map").onclick = fit;
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (isMobile() && state.sheet.surface && state.sheet.state !== "collapsed") setSheetState("collapsed");
    else if (isMobile() && state.sheet.state === "collapsed") setSheetState("hidden");
    else if (!el.inspector.hidden) {
      if (state.inspectorHistory.length > 1) { state.inspectorHistory.pop(); renderInspector(); } else closeInspector();
    } else if (!el.drawer.hidden) closeDrawer(); else hideSuggestions();
  });
  window.addEventListener("resize", () => requestAnimationFrame(fit));

  function prefetchSnapshotAssets() {
    if (!snapshot) return;
    const urls = new Set();
    const visit = item => {
      for (const layer of iconDefinition(item)) urls.add(`${assetBase}${layer.src}`);
      for (const entry of item.metadata?.container?.contents || []) visit(entry.item);
    };
    for (const stall of snapshot.stalls) {
      for (const shop of stall.shops) { visit(shop.sellItem); visit(shop.costItem); }
    }
    for (const source of urls) { const image = new Image(); image.decoding = "async"; image.src = source; }
  }
  async function localFixtureSnapshot() {
    if (window.location.protocol !== "file:") return null;
    const response = await fetch(`${assetBase}sample-market-snapshot.json`);
    if (!response.ok) throw new Error("Local Market fixture is unavailable");
    return response.json();
  }
  const marketClient = new window.EnthusiaMarketApi.MarketApiClient({
    expectedStallIds: layout.stalls.map(stall => stall.id),
    fixtureSnapshot: await localFixtureSnapshot(),
    onStatus: renderConnectionStatus,
    onSnapshot(nextSnapshot) { snapshot = nextSnapshot; adapter.replaceSnapshot(nextSnapshot); refreshMarketUi(); prefetchSnapshotAssets(); },
    onStallUpdate(stallId, stall) { adapter.replaceStall(stall); snapshot = adapter.snapshot; refreshMarketUi(stallId); }
  });
  snapshot = await marketClient.loadInitialSnapshot();
  if (snapshot) adapter.replaceSnapshot(snapshot);
  window.__MARKET_TEST__ = {
    layout, adapter, marketClient, hitBuilding, screenWorld, openBuilding, openStall, openInspector, closeInspector, closeDrawer,
    executeSearch, applyFilters, clearFilters, focusBuilding, rentState, transactionLabels, itemMetadata, itemIcon: createItemIcon,
    minecraftText, drawMinecraftText, canonicalItemRaster, renderShulkerCanvas, matchesRentFilter, showItemTooltip, hideItemTooltip, showMobileResults, hideMobileResults, buildingNumber, refreshMarketUi,
    ownerVisual, ownerHeadUrl, hydrateOwnerVisuals, drawGuildBanner,
    get snapshot() { return snapshot; }, get state() { return state; }, counts: { buildings: layout.buildings.length, stalls: layout.stalls.length }, drawerMode: () => state.drawerMode
  };
  initMap(); updateViewportMetrics(); requestAnimationFrame(fit); applyFilters();
  marketClient.startLive();
  (window.requestIdleCallback || (callback => setTimeout(callback, 800)))(prefetchSnapshotAssets, {timeout: 4000});
})();
