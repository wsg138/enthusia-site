/*
* Enthusia SMP - the animated player model from Enthusia Wrapped, for the rest of the site.
*
* Wherever a page shows a full player picture (leaderboard top three, player profiles, staff cards), the picture
* is replaced by the same player in 3D, moving with Wrapped's own skeleton, springs and poses.
* The flat picture stays underneath as the fallback: no 3D support, no skin or no script means no change.
* Needs skinview3d.js and a full skin texture from /api/player-skin?player=...&view=skin
*
* An image may carry data-gear, what the player wears and holds:
*   { head, chest, legs, feet: { m: "netherite", t: "silence", c: "gold", dye: 0x3d7bff, asset: "crown_of_sorrow" },
*     hand: "item/netherite_sword", off: "item/totem_of_undying" }   (t = trim pattern, c = trim material)
* data-pose picks the pose they settle in, data-plinth the block they stand on.
*/
/* global skinview3d */
(function () {
  "use strict";
  // Batch random samples so a frame never needs a separate call per particle.
  const samples = new Uint32Array(256);
  let remaining = 0;
  function motionSample() {
    if (!remaining) {
      crypto.getRandomValues(samples);
      remaining = samples.length;
    }
    return samples[--remaining] / (2 ** 32);
  }
  var LIB = new URL("./skinview3d.js", document.currentScript.src).href;
  if (document.documentElement.getAttribute("data-motion") === "off") return;
  var PLAIN = new URL("./default-skin.png", document.currentScript.src).href;
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;   // one still pose, no movement
  var SWORDS = {
    netherite: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABJElEQVR42mNkIAN4aTr8h7GZyNFsE+TGYBPkxnDz+SXSDIBpfvXmFQPJLoBpPn3yBIOYiBjD3Kk9DHc/vGNkJFazmp0Bw8O79xjklZUYNq9cxHD3wztGBgYGBkZiNAvryjJ8efeRgUeIn+HYrq1wzSgGwEJ22/UDKGLs0nwMDx/fZJAVFWe4cuUKimaMMBDWlYUbRIxmDC/A/Hrr0AUGVuF/DI9fv8SrGWcsqNkZEKUZayAiB9qlM0fwasZwgb6i0n8x7k8Mx3ZtZfj34wMDv7gog7KA0H98BrAga3ZRUWTYcPo8xNYrV/4zMDBADGFg+I/LJYywUP8o8JvhxfXrGE6GuQCXASwMDAwML/49Z/h4/TVWRYTCgFGMQ+Q/L8c/ohRjAwBCwJlO4S4mOwAAAABJRU5ErkJggg=="
  };
  var ITEMS = new URL("./market/minecraft/vanilla/textures/", document.currentScript.src).href, KIT = new URL("./armor-kit.json", document.currentScript.src).href;
  function itemArt(name) { if (SWORDS[name]) return swordArt(name); var art = new Image(); art.src = ITEMS + name + ".png"; return art; }
  function swordArt(name) { var art = new Image(); art.src = SWORDS[name]; return art; }

  var library = null;
  function loadLibrary() {
    return library = library || new Promise(function (resolve, reject) {
      var tag = document.createElement("script");
      tag.src = LIB; tag.onload = resolve; tag.onerror = reject;
      document.head.append(tag);
    });
  }

  /* ---- Wrapped's rig: a hip-anchored torso carries head and arms.
  A pose is followed exactly. When it changes, each joint starts from where it is and how fast it is moving and eases over
  along a minimum-jerk curve (inertialization), so a move can be cut into at any point without a snap or a wobble. ---- */
  function glide(s,to,moved,T,dt,snap){ // s remembers the spot; returns where it is now
    if(!s.p||snap){s.p=to.slice();s.v=to.map(()=>0);s.o=null;return s.p}
    if(moved){s.o=to.map((b,i)=>({x:s.p[i]-b,v:s.v[i],T,wait:0}));s.at=0}
  const now=to.map((b,i)=>b+(s.o?ease5(s.o[i],s.at+dt):0));s.at+=dt;if(dt>0)s.v=now.map((n,i)=>(n-s.p[i])/dt);s.p=now;return now}
  const KIND=n=>/^h[xyz]$/.test(n)?'h':/^t/.test(n)?'t':/^[rl]a/.test(n)||n==='ay'?'a':/^[rl]l/.test(n)?'l':n;
  // seconds a change takes: the head leads, the hips and torso carry it, the arms arrive last
  const TIME={h:0.5,t:0.62,px:0.66,py:0.42,pz:0.6,a:0.72,l:0.62,ry:0.8,x:0.62,y:0.6,hp:0.72,cr:0.5,cs:0.7,cw:0.5,cy:0.3,gr:0.6,gl:0.55,st:0.45},SPAN=n=>/^(p[xyz]|x|y|hp|cy|[rl]l[yf])$/.test(n)?5:1;
  function ease5(o,t){ // offset left after t seconds
    if((t-=o.wait)<=0)return o.x;if(t>=o.T)return 0;const T=o.T,x=Math.abs(o.x)<0.00001?0.00001:o.x,k=x<0?-1:1,X=x*k,V=o.v*k,a=Math.max(0,(-8*V*T-20*X)/(T*T)),T2=T*T,T3=T2*T;
  return k*(-(a*T2+6*V*T+12*X)/(2*T3*T2)*t**5+(3*a*T2+16*V*T+30*X)/(2*T2*T2)*t**4-(3*a*T2+12*V*T+20*X)/(2*T3)*t**3+a/2*t*t+V*t+X)}

  /* One 3D renderer draws every player on the page in turn, because browsers allow only a few (a staff page
  has over twenty players). Each player keeps its own skeleton and its own ordinary canvas. */
  var FRAME = 2.4;                                   // the drawing is larger than the picture, to leave room for a jump
  var studio = null, active = new Set(), lastTime = 0, turn = 0, looping = false;
  function openStudio() {
    if (studio) return studio;
    var V = new skinview3d.SkinViewer({ width: 200, height: 200, zoom: 0.42, fov: 35 });
    V.controls.enabled = false; V.renderPaused = true; V.playerObject.visible = false;
    V.pixelRatio = Math.min(2, devicePixelRatio || 1);
    studio = { viewer: V, queue: Promise.resolve(), size: 0 };
    return studio;
  }
  function draw(model) {
    var V = studio.viewer, size = model.tall;
    if (!size) return;
    if (studio.size !== size) { studio.size = size; V.setSize(size, size); }
    if (model.canvas.width !== V.canvas.width) {
      model.canvas.width = model.canvas.height = V.canvas.width;
      model.canvas.style.width = model.canvas.style.height = size + "px";
    }
    model.player.visible = true; V.render(); model.player.visible = false;
    model.pen.clearRect(0, 0, model.canvas.width, model.canvas.height);
    sparks(model);
    model.pen.drawImage(V.canvas, 0, 0);
  }
  /* Square sparks that rise behind a player while they show off. */
  function sparks(model) {
    var pen = model.pen, unit = model.canvas.width / (32 * FRAME), mid = model.canvas.width / 2, list = model.sparks;
    if (!model.glow || calm) return;
    const shouldSpawn = () => (motionSample() < (model.showing ? 0.55 : 0.1) && list.length < 40);
    if (shouldSpawn()) list.push({ x: (motionSample() - 0.5) * 22, y: 15, v: 7 + motionSample() * 12, life: 1, size: motionSample() < 0.3 ? 1.6 : 0.9 });
    pen.fillStyle = model.glow;
    for (var i = list.length; i--;) {
      var s = list[i]; s.y -= s.v * model.dt; s.life -= model.dt * 0.55;
      if (s.life <= 0) { list.splice(i, 1); continue; }
      pen.globalAlpha = Math.min(1, s.life * 1.6); pen.fillRect(Math.round(mid + s.x * unit), Math.round(mid + s.y * unit), Math.ceil(s.size * unit), Math.ceil(s.size * unit));
    }
    pen.globalAlpha = 1;
  }
  function loop(now) {
    if (!active.size) { looping = false; return; }
    window.requestAnimationFrame(loop);
    turn += 1;
    if (active.size > 4 && turn % 2) return;          // a full staff page runs at half rate
    var dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    active.forEach(function (model) { model.dt = dt; model.step(dt); draw(model); });
  }
  function run(model, on) {
    if (!on || calm) { active.delete(model); return; }
    active.add(model);
    if (!looping) { looping = true; lastTime = performance.now(); window.requestAnimationFrame(loop); }
  }
  // Skins load one after another through the shared viewer, which also repairs old and slim skins.
  function dress(player, skin) {
    var ready = studio.queue.then(function () { return studio.viewer.loadSkin(skin); }).catch(function () { return studio.viewer.loadSkin(PLAIN); }).then(function () {
      var source = studio.viewer.skinCanvas, copy = document.createElement("canvas"), own = studio.viewer.playerObject.skin;
      copy.width = source.width; copy.height = source.height;
      copy.getContext("2d").drawImage(source, 0, 0);
      var map = own.map.clone();
      map.source = new map.source.constructor(copy); map.needsUpdate = true;
      player.skin.map = map; player.skin.modelType = own.modelType;
    });
    studio.queue = ready.catch(function () {});
    return ready;
  }

  /* ---- armour: the game's own textures, trims and dyes ---- */
  var kit = null;
  function loadKit() { return kit = kit || fetch(KIT).then(function (answer) { return answer.json(); }); }
  function picture(src) { var art = new Image(); art.src = src; return art.decode().then(function () { return art; }); }
  function tinted(art, rgb) {
    var c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }); c.width = art.width; c.height = art.height; g.drawImage(art, 0, 0);
    var d = g.getImageData(0, 0, c.width, c.height); for (var i = 0; i < d.data.length; i += 4) for (var j = 0; j < 3; j++) d.data[i + j] = d.data[i + j] * rgb[j] / 255;
    g.putImageData(d, 0, 0); return c;
  }
  function trimmed(art, from, to) {
    var c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }); c.width = art.width; c.height = art.height; g.drawImage(art, 0, 0);
    var d = g.getImageData(0, 0, c.width, c.height), p = d.data; for (var i = 0; i < p.length; i += 4) if (p[i + 3]) { var n = from.findIndex(function (f) { return f[0] === p[i] && f[1] === p[i + 1] && f[2] === p[i + 2]; }); if (n >= 0) { p[i] = to[n][0]; p[i + 1] = to[n][1]; p[i + 2] = to[n][2]; } }
    g.putImageData(d, 0, 0); return c;
  }
  async function pieceArt(piece, legs) {
    const customAsset = () => (piece.asset && base[piece.asset] ? piece.asset : piece.m === "golden" ? "gold" : piece.m);
    var K = await loadKit(), base = legs ? K.legs : K.armor, type = customAsset();
    if (!base[type]) return null;
    var c = document.createElement("canvas"), g = c.getContext("2d"), art = await picture(base[type]); c.width = art.width; c.height = art.height;
    if (type === "leather") { var dye = piece.dye == null ? 0xA06540 : piece.dye; g.drawImage(tinted(art, [dye >> 16, dye >> 8 & 255, dye & 255]), 0, 0); g.drawImage(await picture(base.leather_overlay), 0, 0); }
    else g.drawImage(art, 0, 0);
    const trimPalette = () => (K.palette[piece.c === type ? type + "_darker" : piece.c] || K.palette[piece.c]);
    var trims = legs ? K.trimLegs : K.trim, colour = trimPalette();
    const needsTrim = () => (type !== piece.asset && trims[piece.t] && colour);
    if (needsTrim()) g.drawImage(trimmed(await picture(trims[piece.t]), K.base, colour), 0, 0, c.width, c.height);
    return c;
  }
  /* One box with Minecraft's texture layout. */
  function box(T, o) {
    var pos = [], nor = [], uv = [], ix = [], e = o.grow || 0, w = o.w, h = o.h, d = o.d, u = o.u, v = o.v, m = o.mirror ? -1 : 1, X = w / 2 + e, Z = d / 2 + e;
    var top = o.top + e, low = o.top - h - e, va = v + d, vb = v + d + h;
    function face(n, pts) { var i = pos.length / 3; pts.forEach(function (p) { pos.push(p[0] * m + o.x, p[1], p[2]); nor.push(n[0] * m, n[1], n[2]); uv.push(p[3] / o.tw, 1 - p[4] / o.th); }); if (m > 0) ix.push(i, i + 1, i + 2, i, i + 2, i + 3); else ix.push(i, i + 2, i + 1, i, i + 3, i + 2); }
    face([-1, 0, 0], [[-X, low, -Z, u, vb], [-X, low, Z, u + d, vb], [-X, top, Z, u + d, va], [-X, top, -Z, u, va]]);
    face([0, 0, 1], [[-X, low, Z, u + d, vb], [X, low, Z, u + d + w, vb], [X, top, Z, u + d + w, va], [-X, top, Z, u + d, va]]);
    face([1, 0, 0], [[X, low, Z, u + d + w, vb], [X, low, -Z, u + 2 * d + w, vb], [X, top, -Z, u + 2 * d + w, va], [X, top, Z, u + d + w, va]]);
    face([0, 0, -1], [[X, low, -Z, u + 2 * d + w, vb], [-X, low, -Z, u + 2 * d + 2 * w, vb], [-X, top, -Z, u + 2 * d + 2 * w, va], [X, top, -Z, u + 2 * d + w, va]]);
    face([0, 1, 0], [[-X, top, Z, u + d, v + d], [X, top, Z, u + d + w, v + d], [X, top, -Z, u + d + w, v], [-X, top, -Z, u + d, v]]);
    face([0, -1, 0], [[-X, low, -Z, u + d + w, v], [X, low, -Z, u + d + 2 * w, v], [X, low, Z, u + d + 2 * w, v + d], [-X, low, Z, u + d + w, v + d]]);
    var G = new T.Geo(); G.setAttribute("position", new T.Att(new Float32Array(pos), 3)); G.setAttribute("normal", new T.Att(new Float32Array(nor), 3)); G.setAttribute("uv", new T.Att(new Float32Array(uv), 2)); G.setIndex(ix);
    return new T.Mesh(G, o.material);
  }

  function createModel(canvas, skin, sword, mirror, moments, gear, plinth) {
    gear = gear || {}; if (gear.hand) sword = gear.hand;
    openStudio();
    const p=new skinview3d.PlayerObject(),art=sword?itemArt(sword):null,offArt=gear.off?itemArt(gear.off):null;let room=0,follow={},was=null,wasAt,step=null,goal={},blade={},hand=null,ghosts=[],lastSpin=0,off=null,plinthMesh=null,T3=null,tip=null,aimL=null,aimR=null,stand=null;
    p.visible=false;p.cape.visible=false;p.elytra.visible=false;p.ears.visible=false;p.rotation.order='YXZ';studio.viewer.playerWrapper.add(p);
    let act='idle',t0=0,T=motionSample()*3,sw=9,jp=9,alt=0,want=sword,ready=false,look=[0,0],vy=0,ly=0,lry=0;
    const SHOW=/^(twirl|toss|point|raise|wheel|float|flourish)$/,cur={},vel={},rnd=(a,b)=>a+motionSample()*(b-a),life={gx:0,gy:0,gt:1.2,side:motionSample()<0.5?1:-1,st:3};
    const lively=dt=>{ // where to look, which hip to rest on
      if((life.gt-=dt)<0){const back=motionSample()<0.45;life.gx=back?0:rnd(-0.5,0.5);life.gy=back?0:rnd(-0.1,0.16);life.gt=rnd(0.9,2.8)}
    if((life.st-=dt)<0){life.side*=-1;life.st=rnd(3.2,5.5)}};
    const pose=(a,t)=>{const s=Math.sin,q=Math.cos,ab=Math.abs,P=Math.PI,br=s(T*1.9),it=want?-0.3:0,L=life,sd=L.side,b={tx:0.015+br*0.014,ty:sd*0.05,tz:-sd*0.045,px:sd*0.75,py:-0.12,pz:0,hx:L.gy-br*0.012,hy:L.gx,hz:sd*0.05-L.gx*0.08,rax:it+br*0.03-sd*0.05,raz:-0.09-br*0.018,lax:-br*0.03+sd*0.05,laz:0.09+br*0.018,rlx:sd>0?-0.1:0.04,rlz:-0.03,llx:sd>0?0.04:-0.1,llz:0.03,y:0,x:0,ry:0.38,bx:0,bz:0,cr:0,ay:0,hp:0,rly:0,rlf:0,lly:0,llf:0,gr:0,gl:0,st:0,cs:0,cy:0,cw:0};
      const pulse=(u,c,w)=>Math.max(0,1-((u-c)/w)**2),air=(f,h)=>{const u=f%1,g=u<0.2?0:(u-0.2)/0.8,v=1-2*g;return u<0.2?{y:0,py:-1.7*s(u/0.2*Math.PI),tx:0.2,rax:0.35+it,lax:0.35,raz:-0.12,laz:0.12,hx:-0.12}:{y:4*h*g*(1-g),py:0.2,tx:-0.05+0.1*g,rax:it-0.55*v-0.15,lax:-0.55*v-0.15,raz:-0.2-0.18*g,laz:0.2+0.18*g,rlx:-0.32+0.2*g,llx:0.28-0.15*g,hx:-0.08+0.18*g}};
      const A={idle:()=>({}),
        greet:()=>{const u=t%4,d=pulse(u,0.55,0.16)+pulse(u,0.95,0.16);return{cr:Math.min(1,d*1.4),hz:u<1.9?0.2:b.hz,hy:u<2.2?0:b.hy,hx:u<2.2?-0.02:b.hx,tx:0.03,ry:0.25}},
        sleepy:()=>{const u=t%4.4,d=Math.min(1,u/3.2)**1.7,w=u>3.2&&u<4;return w?{hx:-0.14,hy:s(u*24)*0.17,tx:-0.07,rax:0.12,lax:0.12,raz:-0.16,laz:0.16,ry:0.4}:{hx:0.05+0.66*d,hy:0.1*d,hz:0.2*d+s(t*1.3)*0.04,tx:0.03+0.2*d,tz:s(t*0.95)*0.055,px:s(t*0.95)*0.6,rax:-0.02-0.2*d,lax:-0.02-0.2*d,ry:0.4}},
        peek:()=>({cr:0.95,ry:1,ty:s(t*1.1)*0.13,hx:0.22+s(t*2.1)*0.08,hy:s(t*1.1)*0.36,hz:s(t*1.1+0.5)*0.2,rax:-0.72-Math.max(0,s(t*1.7))*0.32,lax:-0.12,px:s(t*1.1)*0.4}),
        talk:()=>{const at=t%2.8<1.1;return{rax:(at?-1.0:-0.82)+s(t*5.2)*0.05,raz:-0.05,ty:at?-0.13:0.1,tz:s(t*2.6)*0.035,hx:at?0.3:-0.02+s(t*5.2)*0.05,hy:at?-0.3:0.12,hz:at?-0.06:0.16,lax:-0.18+s(t*2.6)*0.1,px:s(t*2.6)*0.55,py:-0.12-ab(s(t*5.2))*0.22}},
        // new for the site, on the same skeleton: small things people do while they wait
        // the poses that come with a rank, for the store
        sit:()=>({ry:0.5,hp:9.9,px:0,py:0,ty:0,tz:0,rlx:-1.42,llx:-1.42,rlz:0.16,llz:-0.16,rax:-0.55+it*0.4,lax:-0.5,raz:-0.06,laz:0.06,tx:0.02+br*0.02}),
        lay:()=>({bx:-1.5708,ry:1.25,x:-3.4,y:-17,px:0,py:0,tx:0,ty:0,tz:0,hx:0.1,hy:0,hz:0,rlx:0,llx:0,rax:0.02,lax:-0.02,raz:-0.06,laz:0.06}),
        twist:()=>({ry:0.38+t*9,px:0,ty:0,tz:0,hx:0,hy:0,hz:0,rlx:0,llx:0,rax:0.05,lax:0.05,raz:-0.5,laz:0.5}),
        show:()=>({ry:0.3,rax:-1.15+br*0.03,raz:-0.02,ty:0.14,hx:0.16,hy:-0.16,lax:0.08}),
        shield:()=>({ry:0.18,lax:-0.95+br*0.02,laz:0.04,ay:0.1,ty:-0.12,hy:0.12,hx:0.06,rax:0.1,px:-0.4}),
        look:()=>{const k=s(t*1.5);return{hy:k*0.85,ty:k*0.22,hz:-k*0.08,hx:-0.06,ry:0.3+k*0.12,px:k*0.5}},
        stretch:()=>{const k=Math.min(1,t/0.7)*(t>2?Math.max(0,1-(t-2)/0.4):1);return{rax:-1.95*k,lax:-1.95*k,raz:-0.1-0.28*k,laz:0.1+0.28*k,tx:-0.2*k,hx:-0.38*k,ty:s(t*2)*0.12*k,y:0.5*k,ry:0.3}},
        tap:()=>{const k=Math.max(0,s(t*8));return{rlx:-0.25-k*0.4,rlz:-0.08,hx:0.2,hy:-0.3,hz:0.08,tz:0.04,px:0.9,ty:0.1,rax:0.1,lax:-0.35,laz:0.22}},
        dance:()=>{const f=t*5.6,c=s(f),k=ab(q(f));return{px:c*1.7,tz:c*0.14,ty:c*0.3,hz:-c*0.24,hx:0.04+k*0.08,rax:-1-c*0.85,lax:-1+c*0.85,raz:-0.22,laz:0.22,py:-0.2-k*0.7,rlx:-0.05,llx:0.05,ry:0.25}},
        rock:()=>{const k=s(t*2.6);return{tx:k*0.07,y:Math.max(0,k)*0.8,rax:0.38,lax:0.38,raz:-0.02,laz:0.02,hx:-0.12-k*0.05,hy:s(t*0.9)*0.4,rlx:-k*0.06,llx:-k*0.06}},
        clap:()=>{const k=0.5+0.5*q(t*13),glance=t%2.6>1.7;return{ay:0.16+0.3*(1-k),rax:-1.12,lax:-1.12,raz:-0.02,laz:0.02,ry:0.62,hx:glance?0.12:-0.04,hy:glance?-0.5:0.12,tx:0.05,py:-0.12-0.18*(1-k)}},
        amazed:()=>{const k=Math.exp(-t*1.1);return{tx:-0.2*k-0.02,pz:-0.6*k,hx:-0.3*k+0.02,hy:t<0.35?0:s(t*8.5)*0.42*Math.max(0.25,k),hz:s(t*4.2)*0.06,rax:0.3*k+it,lax:0.3*k,raz:-0.24*k-0.09,laz:0.24*k+0.09,rlx:-0.26*k,llx:0.2*k,ry:0.2}},
        cheer:()=>{const n=Math.floor(t*1.45);return{...air(t*1.45,6),tz:n%2?0.07:-0.07,hz:n%2?-0.12:0.12,ty:n%2?0.12:-0.12,hy:0,ry:0.32}},
        win:()=>{const u=t%2.6,d=pulse(u,0.25,0.15)+pulse(u,0.6,0.15)+pulse(u,0.95,0.15),lk=u>1.25;return{cr:Math.min(1,d*1.4),ry:lk?0.6:0.95,hy:lk?-0.45:-0.1,hz:lk?0.17:0,hx:lk?0:0.2,rax:-0.42,ty:lk?0.1:0,px:lk?0.7:0}},
        // ---- showing off: the weapon can spin in the hand (cs), fly (cy) or stand on its own (st)
        ...(()=>{const TAU=6.2832,ease=u=>{u=Math.max(0,Math.min(1,u));return u*u*(3-2*u)},win=(u,a,z)=>ease((u-a)/0.25)*(1-ease((u-z)/0.3)),POINT=1.4;
          const shoulder=()=>({ry:0.55,rax:-1.2+br*0.03,raz:-0.2,cs:-1.25,lax:0.12-br*0.03,laz:0.2,hx:-0.15+s(t*0.8)*0.04,hy:-0.12+s(t*0.55)*0.22,hz:0.13,tx:-0.06,tz:-0.05,px:1,rlx:-0.05,llx:-0.22,llz:0.1});
          const guard=()=>({st:1,gr:1,gl:1,aim:{at:'plant'},ry:0.12,tx:0.06+br*0.012,ty:0,tz:0,px:0,py:-0.35,hx:0.1-br*0.02+s(t*0.45)*0.03,hy:s(t*0.33)*0.12,hz:0,rlx:0,llx:0,rlz:-0.13,llz:0.13});
          // Kneeling works as in a Bedrock emote: limbs stay stiff but may slide out of their sockets (rly/lly up, rlf/llf forward).
          // The body drops, the front leg stays upright and slots up into it, the back leg lies along the ground.
          const down=(k,g)=>({ry:0.62,hp:8.2-3.4*k,px:0,py:0,ty:0,tz:s(t*1.1)*0.025,llx:0,lly:8.2-3.4*k,llf:6.2-1.4*k,llz:0.03,rlx:1.5-0.55*k,rly:-1.5*(1-k),rlf:1.5*(1-k),rlz:-0.04,hy:s(t*0.7)*0.08,hz:0,...g});
          const kneel=(k=0)=>down(k,{st:1,gr:1,gl:1,aim:{at:'lean'},tx:0.4+s(t*2.7)*0.045-0.2*k,hx:0.5+s(t*2.7)*0.06-0.35*k});
          // the same kneel without the sword: a fist on the ground, the other hand on the knee
          const fist=(k=0)=>down(k,{st:1,gl:1,aim:{at:'floor',l:[2.6,2.4,8.6]},tx:0.41+s(t*2.7)*0.04-0.3*k,hx:0.42+s(t*2.7)*0.06-0.3*k,rax:-0.74+0.25*k,raz:-0.1});
          // sat down with one leg flat and one drawn up, an arm over the knee, the sword dropped beside them
          const slump=()=>({st:1,gl:1,aim:{at:'floor',l:[3.6,5.6,9]},ry:0.6,hp:9.9,px:0,py:0,ty:0.06,tz:-0.05,rlx:-1.5,rlz:-0.16,llx:-0.42,lly:9.1,llf:4.6,llz:0.08,tx:0.2+br*0.04,hx:0.62+br*0.04,hy:0.12,hz:0.1,rax:0.62,raz:-0.3});
          // bent over the sword like a cane, legs braced behind, an arm across the ribs
          const hurt=()=>({st:1,gr:1,gl:1,aim:{at:'cane',l:[-1.2,2.6,3.8]},ry:0.4,px:-1+s(t*1.3)*0.35,tx:0.4+s(t*2.4)*0.05,ty:0.1,tz:0.08,hx:0.2+s(t*2.4)*0.06,hy:0.12,hz:0.1,hp:0.9,rly:0.9,lly:0.9,rlf:-3,llf:-0.4,rlx:0.1,llx:-0.06});
          const hands=()=>({st:1,aim:{at:'floor',l:[3.4,19.4,1],r:[-3.4,19.4,1]},gl:1,gr:1,ry:0.3,tx:0.14+br*0.03,hx:0.3+br*0.05,hy:s(t*3.1)*(t%5<1.6?0.3:0.04),hz:0,ty:0,px:s(t*0.9)*0.6,rlx:-0.05,llx:0.05});
          return{shoulder,guard,kneel:()=>kneel(),slump,hurt,hands,
            fist:()=>fist(),
            tryup:()=>{const k=ease(t/0.9)*(1-ease((t-1.5)/0.35));return{...kneel(k),tz:s(t*22)*0.02*k}},
            pound:()=>{const k=win(t,0.1,0.5)+win(t,0.95,1.35);return{...fist(0.25*k),rax:-0.74-1.1*k,hx:0.42-0.2*k}},
            sigh:()=>{const k=win(t,0.2,1.7);return{...slump(),hx:0.62-0.8*k,hy:s(t*4)*0.2*k,tx:0.2-0.18*k}},
            sway:()=>{const k=win(t,0.1,1.5);return{...hurt(),px:-1+s(t*3.4)*1.3*k,tz:0.08+s(t*3.4)*0.07*k,hx:0.2+0.25*k}},
            twirl:()=>{const a=-TAU*7*ease((t-0.4)/2.35),w=s(a)*win(t,0.4,2.5);return{x:room,ry:0.55,rax:-0.42+w*0.05,raz:-1.5+w*0.04,cw:1,cs:a,lax:0.12+br*0.03,laz:0.18,hx:-0.08,hy:-0.42+w*0.03,hz:0.1,tx:-0.05,ty:-0.06+w*0.02,px:1-w*0.12}},
            toss:()=>{const u=Math.max(0,Math.min(1,(t-0.6)/1.1)),dip=pulse(t,0.42,0.24),give=pulse(t,1.8,0.22);return{ry:0.55,cw:1,rax:-1.05+0.38*dip-0.28*ease((t-0.5)/0.18)+0.34*give,raz:-0.16,cy:15*4*u*(1-u),cs:-TAU*3*u,hx:0.02-0.16*s(u*P),hy:0.4,hz:0.12,laz:0.14+0.05*give,lax:0.05,py:-0.12-0.9*dip-0.8*give,tx:0.05*dip+0.05*give,px:1}},
            point:()=>({ry:0.55,rax:-1.5+br*0.02,raz:-0.05,cs:POINT,ty:0.22,tx:0.05,hx:-0.08,hy:-0.12+s(t*1.3)*0.05,hz:0.05,lax:0.3,laz:0.16,px:0.6,rlx:-0.22,llx:0.2}),
            raise:()=>({ry:0.55,rax:-2.9+br*0.03,raz:-0.1,cs:POINT,tx:-0.12+br*0.015,hx:-0.5,hy:0,hz:0,lax:0.1,laz:0.35,y:0.3,px:0.3,rlz:-0.09,llz:0.09}),
            wheel:()=>{const a=-TAU*8*ease((t-0.45)/2.3),w=s(a)*win(t,0.45,2.5);return{ry:0.55,rax:-2.8+w*0.05,raz:-0.32+w*0.05,cw:1,cs:a,tx:-0.08,ty:w*0.025,hx:-0.34,hy:-0.15,hz:0.05,lax:0.12,laz:0.4,px:0.8-w*0.12}},
            float:()=>({st:1,gr:1,gl:1,aim:{at:'orbit',r:[3.4,7.4,4.1],l:[-3.2,5.8,4.6]},ry:0.25,y:4.2+s(t*2.2)*0.7,tx:-0.05,hx:-0.16,hy:0,hz:0,tz:0,ty:0,px:0,rlx:-0.08+s(t*2.2)*0.03,llx:0.16-s(t*2.2)*0.03}),
        flourish:()=>{const a=-TAU*7*ease((t-0.75)/2.3),w=s(a)*win(t,0.75,2.8);return{ry:0.12,rax:-0.5+w*0.05,raz:-1.5+w*0.04,cw:1,cs:a,lax:0.1,laz:0.22,hx:-0.06,hy:-0.2,tx:-0.02,ty:w*0.02,rlz:-0.13,llz:0.13}}}})(),
    card:()=>({hy:look[0]*0.75,hx:look[1]*0.5,hz:-look[0]*0.12,ty:look[0]*0.2,tx:0.02+look[1]*0.06,ry:0.25+look[0]*0.28})};return Object.assign(b,(A[act]||A.idle)())};
    const upd=(dt,snap)=>{if(!p)return;dt=Math.min(dt,0.05);T+=dt;sw+=dt;jp+=dt;lively(dt);const s=Math.sin,P=Math.PI,g=pose(act,T-t0),aim=g.aim||{};delete g.aim;function reflect(frame){ if(frame && mirror && act!=='card')frame.ry=-frame.ry; } reflect(g);
      // one-shots add onto whatever the body is already doing
      function jumpPose() {
        if(jp<0.62){const u=jp/0.62;if(u<0.18){const h=s(u/0.18*P/2);g.py-=1.7*h;g.tx+=0.16*h;g.rax+=0.35*h;g.lax+=0.35*h}else if(u<0.8){const h=(u-0.18)/0.62,v=1-2*h;g.y+=4*7*h*(1-h);g.rax-=0.5*v+0.1;g.lax-=0.5*v+0.1;g.raz-=0.2;g.laz+=0.2;g.rlx-=0.3;g.llx+=0.26;g.hx-=0.1*v}else{const h=s((u-0.8)/0.2*P);g.py-=1.5*h;g.tx+=0.14*h}}
      }
      jumpPose();
      const hit=sw<0.42?sw/0.42:-1;
      function swingPose(){if(hit>=0){const wind=hit<0.2?hit/0.2:Math.max(0,1-(hit-0.2)/0.18),str=hit<0.2?0:hit<0.45?(hit-0.2)/0.25:Math.max(0,1-(hit-0.45)/0.55),fl=alt?1:-0.35;g.rax+=-1.15*wind-0.75*str+(hit>0.4&&hit<0.7?0.3:0);g.ty+=(-0.26*wind+0.36*str)*fl;g.tx+=-0.09*wind+0.2*str;g.lax+=0.3*str;g.hx+=0.06*str;g.py-=0.45*str;}}
      swingPose();
      // follow the pose; whenever it jumps, ease over from where the joint is now
      const fresh=act!==was||aim.at!==wasAt;
      function followPose(){
        const soon=fresh&&!snap?pose(act,T-t0+0.01):null,W=22,lost=/floor|orbit/.test(aim.at||wasAt||'');reflect(soon);
        for(const c in g) followJoint(c);
        function followJoint(c){
          let f=follow[c];if(!f||snap){follow[c]={g:g[c],raw:g[c],v:0,o:null,at:0};cur[c]=g[c];vel[c]=0;return}
          const jump=g[c]-f.raw,span=SPAN(c),isJump=()=>!fresh&&act!=='card'&&hit<0&&jp>0.7&&!/^c[sy]$/.test(c)&&Math.abs(jump)>0.12*span;const big=isJump();f.raw=g[c];
          if(fresh||big){
            const beginTransition = () => {
              const gv=soon?(soon[c]-g[c])/0.01:0;let x=cur[c]-g[c]+gv*dt;const v0=vel[c]-gv;function coast(){if(c==='cs'||c==='ry')x-=2*P*Math.round((x+(c==='cs'?v0*0.3:0))/(2*P));   // a spin that is cut short coasts on to a full turn
              } coast();
              const far=Math.min(1.6,Math.abs(x)/span);let T1=(TIME[KIND(c)]||0.6)*(0.7+0.35*far),wait=0,v=v0;
              // a weapon changes hands in order: grab it, then lift it; or bring it down, then let go
              function handTiming(){if(c==='st'){if(x<-0.3)wait=0.42;else if(x>0.3)T1=0.4}if(c==='gr'&&x>0.3)wait=0.3;if(c==='gl'&&x<-0.3)wait=0.3}
              if(!lost&&fresh)handTiming();
              function setOffset() {
                if(x*v<0)T1=Math.max(0.18,Math.min(T1,-5*x/v));if(wait)v=0;
                f.g=g[c];f.v=gv;f.o={x,v,T:T1,wait};f.at=0;
                if(c==='x'&&Math.abs(x)>3&&!step)step={T:T1,at:0,d:x<0?1:-1};
              }
              setOffset();
            };
            beginTransition();
          }else{const n=Math.max(1,Math.ceil(dt/0.006)),h=dt/n;for(let i=0;i<n;i++){f.v+=(W*W*(g[c]-f.g)-2*W*f.v)*h;f.g+=f.v*h}} // rounds off corners inside a move
          function updateVelocity() {
            let now=f.g;if(f.o){f.at+=dt;now+=ease5(f.o,f.at);if(f.at>=f.o.T+f.o.wait)f.o=null}
            if(dt>0)vel[c]=vel[c]*0.3+(now-cur[c])/dt*0.7;cur[c]=now;
          }
          updateVelocity();
        }
      }
      followPose();
      const turned=fresh;was=act;wasAt=aim.at;
      const c={...cur};
      function bodyMomentum() {
        if(step){step.at+=dt;const u=step.at/step.T;if(u>=1)step=null;else{const k=s(u*P)**2;c.y+=1.5*k;c.rlx-=0.3*k*step.d;c.llx+=0.3*k*step.d;c.tx+=0.05*k}}   // a sideways move is a step, not a slide
        if(!snap&&dt>0){const v=(c.y-ly)/dt;vy+=(v-vy)*0.25;const yr=Math.max(-3,Math.min(3,(c.ry-lry)/dt));{const lift=Math.max(0,Math.min(0.22,-vy*0.0035));c.raz-=lift;c.laz+=lift;c.hy-=yr*0.05}}ly=c.y;lry=c.ry;
      }
      bodyMomentum();
      const lim=(v,a,b)=>Math.max(a,Math.min(b,v));c.raz=lim(c.raz,-1.6,0);c.laz=lim(c.laz,0,1);c.rax=lim(c.rax,-3.1,1.1);c.lax=lim(c.lax,-1.95,1.1);c.tx=lim(c.tx,-0.3,0.45);c.ty=lim(c.ty,-0.45,0.45);c.tz=lim(c.tz,-0.15,0.15);c.hx=lim(c.hx,-0.95,0.8);c.hz=lim(c.hz,-0.3,0.3);
      const q=p.skin,r=lim(c.cr,0,1.08),out=a=>Math.max(0,Math.cos(a)+2*s(Math.abs(a))-1),E=(o,x,y,z)=>o.rotation.set(x,y,z,'ZYX');
      E(q.body,c.tx+0.5*r,c.ty,c.tz);const Q=q.body.quaternion,hip=[c.px,-12+c.py-1.73*r-c.hp,c.pz-5.75*r],at=(o,x,y,z)=>{o.position.set(x,y,z).applyQuaternion(Q);o.position.x+=hip[0];o.position.y+=hip[1];o.position.z+=hip[2]};
      const breath=s(T*1.9)*0.1;at(q.body,0,6,0);at(q.head,0,12+breath-0.15*r,0);at(q.rightArm,-5-out(c.raz),10+breath,0);at(q.leftArm,5+out(c.laz),10+breath,0);
      E(q.rightArm,c.rax-0.1*r,Math.max(0,c.ay),c.raz);q.rightArm.quaternion.premultiply(Q);E(q.leftArm,c.lax-0.1*r,-Math.max(0,c.ay),c.laz);q.leftArm.quaternion.premultiply(Q);
      // the neck gives back most of the torso's lean, so the gaze stays steady
      E(q.head,c.hx+c.tx*0.3,c.hy+c.ty*0.35,c.hz+c.tz*0.3);
      // planted legs: lean against the hip shift, splay to soak up a dip
      const grounded=lim(1-c.y/1.5,0,1),dip=-c.py*grounded,sp=Math.acos(1-lim(0.5*(dip+Math.sqrt(dip*dip+0.03)),0,2)/12)*0.8,lz=-Math.atan2(c.px,12)*grounded;E(q.rightLeg,c.rlx-sp,0,c.rlz+lz);E(q.leftLeg,c.llx+sp,0,c.llz+lz);q.rightLeg.position.set(-1.9+c.px,-12+c.py*0.9-c.hp+c.rly,-0.1-4*r+c.pz+c.rlf);q.leftLeg.position.set(1.9+c.px,-12+c.py*0.9-c.hp+c.lly,-0.1-4*r+c.pz+c.llf);
      p.rotation.set(c.bx,c.ry,c.bz);p.position.set(c.x,c.y-2*r,0);
      blade.wantFace=g.cw>0.5;
      if(T3)limbs(c,aim,turned,dt,snap,g.st);
      if(plinthMesh){plinthMesh.position.set(-c.x,-(c.y-2*r)-20,0);plinthMesh.rotation.y=0.12-c.ry}
    };
    // the 16px sword icon, extruded into a held item the way the game does it
    const makeItem=I=>{const w=I.width,h=I.height,k=document.createElement('canvas');k.width=w;k.height=h;const g=k.getContext('2d',{willReadFrequently:true});g.drawImage(I,0,0);const d=g.getImageData(0,0,w,h).data,M=p.skin.head.innerLayer||p.skin.head.children[0],box=M.geometry,Geo=Object.getPrototypeOf(box.constructor),Att=Object.getPrototypeOf(box.attributes.position.constructor),pos=[],nor=[],uv=[],ix=[],
      F=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]],solid=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&d[(y*w+x)*4+3]>99,sc=16/w,ox=w/2,oy=h/2;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(solid(x,y))F.forEach(f=>{if(f[2]===0&&solid(x+f[0],y-f[1]))return;const i=pos.length/3,a=f[0]?[0,1,0]:[1,0,0],b=f[2]?[0,1,0]:[0,0,1];[[-1,-1],[1,-1],[1,1],[-1,1]].forEach(e=>{for(let j=0;j<3;j++)pos.push(([x+0.5-ox,oy-y-0.5,0][j]+(f[j]+a[j]*e[0]+b[j]*e[1])*0.5)*sc);nor.push(...f);uv.push((x+0.5)/w,1-(y+0.5)/h)});ix.push(i,i+1,i+2,i,i+2,i+3)});
    const G=new Geo();G.setAttribute('position',new Att(new Float32Array(pos),3));G.setAttribute('normal',new Att(new Float32Array(nor),3));G.setAttribute('uv',new Att(new Float32Array(uv),2));G.setIndex(ix);const m=M.material.clone(),tx=M.material.map.clone();tx.source=new tx.source.constructor(k);tx.needsUpdate=true;m.map=tx;m.side=2;m.transparent=false;m.alphaTest=0.5;m.needsUpdate=true;const o=new M.constructor(G,m);o.matrixAutoUpdate=false;return o};
    /* ---- armour, and a weapon that can leave the hand ---- */
    const HELD=[0,0,0.85,-1,0.48754,-0.69628,0,-9.5,0.69628,0.48754,0,6,0,0,0,1],FLAT=[-0.55,0,0,0,0,0,0.55,-9,0,0.55,0,5,0,0,0,1],TOOL=/sword|axe|pickaxe|shovel|hoe|mace|spear|trident|stick|rod/;
    const build=async()=>{
      const S=p.skin,M=S.head.innerLayer,Mat=M.matrix.constructor,V=M.position.constructor,Q=M.quaternion.constructor;
      tip=new V();T3={Mesh:M.constructor,Geo:Object.getPrototypeOf(M.geometry.constructor),Att:Object.getPrototypeOf(M.geometry.attributes.position.constructor),Mat,V,Q};
      const cloth=c=>{const m=M.material.clone(),x=M.material.map.clone();x.source=new x.source.constructor(c);x.needsUpdate=true;m.map=x;m.side=2;m.transparent=false;m.alphaTest=0.5;m.needsUpdate=true;return m};
      async function dress(){
        const art={};for(const k of['head','chest','legs','feet'])if(gear[k]){const c=await pieceArt(gear[k],k==='legs').catch(()=>null);if(c)art[k]=cloth(c)}
        const A={tw:64,th:32},whole=(host,o)=>host.add(box(T3,{x:0,...A,...o}));
        if(art.head){whole(S.head,{w:8,h:8,d:8,u:0,v:0,top:8,grow:1,material:art.head});whole(S.head,{w:8,h:8,d:8,u:32,v:0,top:8,grow:1.5,material:art.head})}
        if(art.legs)whole(S.body,{w:8,h:12,d:4,u:16,v:16,top:6,grow:0.51,material:art.legs});
        if(art.chest)whole(S.body,{w:8,h:12,d:4,u:16,v:16,top:6,grow:1.01,material:art.chest});
        [[S.rightArm,-1],[S.leftArm,1]].forEach(([limb,x])=>{if(art.chest)whole(limb,{w:4,h:12,d:4,u:40,v:16,top:2,x,grow:1,mirror:x>0,material:art.chest})});
        [S.rightLeg,S.leftLeg].forEach((limb,i)=>{if(art.legs)whole(limb,{w:4,h:12,d:4,u:0,v:16,top:0,grow:0.5,mirror:!!i,material:art.legs});if(art.feet)whole(limb,{w:4,h:12,d:4,u:0,v:16,top:0,grow:0.92,mirror:!!i,material:art.feet})});
      }
      await dress();
      async function addShield(){
        if(gear.shield){const c=await picture(gear.shield).catch(()=>null);if(c){const k=document.createElement('canvas'),n=8;k.width=k.height=64*n;const g=k.getContext('2d');g.scale(n,n);
            g.fillStyle='#6b6b6b';g.fillRect(0,0,28,24);g.fillStyle='#6d4a26';g.fillRect(14,1,12,22);g.fillStyle='#8d8d8d';g.fillRect(1,1,12,22);
            const sc=Math.max(10/c.width,20/c.height),w=10/sc,h=20/sc;g.drawImage(c,(c.width-w)/2,(c.height-h)/2,w,h,2,2,10,20);
        const m=box(T3,{w:12,h:22,d:1,u:0,v:0,tw:64,th:64,x:0,top:11,material:cloth(k)});m.position.set(2,-9.5,3.2);m.rotation.x=0.95;S.leftArm.add(m)}}
      }
      await addShield();
      async function addPlinth(){
        if(plinth){const K=await loadKit().catch(()=>null);if(K){const c=await picture(K.block[plinth]||K.block.plain),k=document.createElement('canvas');k.width=k.height=64;const g=k.getContext('2d');for(let i=0;i<16;i++)g.drawImage(c,i%4*16,(i>>2)*16);plinthMesh=box(T3,{w:16,h:8,d:16,u:0,v:0,tw:64,th:64,x:0,top:4,grow:0,material:cloth(k)});plinthMesh.scale.set(1.3,1,1.3);p.add(plinthMesh)}}
      }
      await addPlinth();
      if(moments.length||sword||offArt){if(hand){S.add(hand);ghosts=[0.34,0.24,0.16,0.09].map(alpha=>{const g=hand.clone();g.traverse(o=>{if(o.material){o.material=o.material.clone();o.material.transparent=true;o.material.opacity=alpha;o.material.alphaTest=0;o.material.depthWrite=false}});g.matrixAutoUpdate=false;g.visible=false;S.add(g);return g})}if(off)S.add(off)}
    };
    const limbs=(c,aim,turned,dt,snap,wants)=>{
      const{Mat,V,Q}=T3,S=p.skin,lim=(v,a,b)=>Math.max(a,Math.min(b,v)),rz=a=>new Q().setFromAxisAngle(new V(0,0,1),a),rx=a=>new Q().setFromAxisAngle(new V(1,0,0),a),ry=a=>new Q().setFromAxisAngle(new V(0,1,0),a);
      function reachWeapon() {
        // where a weapon stands when nobody is swinging it; the ground is at -24
        function restingPlace(at, up) {
          switch(at) {
            case 'plant': return [new V(0,-16.3-up,6.1),rz(-2.356),0.78];
            case 'lean': return [new V(0,-16.9-up,11.4),rx(-0.12).multiply(rz(-2.356)),0.78];
            case 'cane': return [new V(-7.5,-16.3-up,5.5),rz(-2.356),0.78];
            case 'floor': return [new V(-10.5,-23.5-up,5),ry(0.5).multiply(rx(-1.5708)),0.85];
            case 'orbit': {
              const u=T-t0, a=2.6*(u-0.8*(1-Math.exp(-u/0.8)))+3.8;
              return [new V(Math.sin(a)*13,-7+Math.sin(T*2)*1.2,Math.cos(a)*13),ry(a*2).multiply(rz(-2.356)),0.85];
            }
            default: return null;
          }
        }
        const restPosition = restingPlace(aim.at, c.y);
        if (restPosition) stand = [...restPosition, aim.at];
        const grip=n=>stand?new V(n,n,0).multiplyScalar(stand[2]).applyQuaternion(stand[1]).add(stand[0]):null,torso=v=>{const o=v[1]>14?S.head:S.body,w=v[1]>14?new V(v[0],v[1]-12,v[2]):new V(v[0],v[1]-6,v[2]);return w.applyQuaternion(o.quaternion).add(o.position)};
        // reach: a stiff arm points at the spot and slides a little in its socket until the hand is there
        const reach=(arm,to,k)=>{if(!to||k<=0.0002)return;const d=to.clone().sub(arm.position),far=d.length();d.normalize();arm.quaternion.slerp(new Q().setFromUnitVectors(new V(0,-1,0),d),k);arm.position.addScaledVector(d,lim(far-9.2,-3,2.5)*k)};
        const two=/plant|lean|cane/.test(aim.at),spot=(n,want,k)=>{if(k<0.0002&&!want)delete goal[n];const s=goal[n];if(!want)return s?new V(...s.p):null;const from=s?s:goal[n]={};return new V(...glide(from,want.toArray(),turned&&from.p,0.6,dt,snap))};
        function targets(){aimR=spot('r',aim.r?torso(aim.r):two?grip(-6.4):null,c.gr);aimL=spot('l',aim.l?torso(aim.l):two?grip(aim.at==='lean'?-6.6:-4.9):null,c.gl);} targets();
        reach(S.rightArm,aimR,lim(c.gr,0,1));reach(S.leftArm,aimL,lim(c.gl,0,1));
      }
      reachWeapon();
      const inHand=(arm,held,extra)=>{arm.updateMatrix();const m=new Mat().copy(arm.matrix).multiply(new Mat().set(...held));if(extra)m.multiply(new Mat().makeTranslation(-5.5,-5.5,0)).multiply(new Mat().makeRotationZ(extra)).multiply(new Mat().makeTranslation(5.5,5.5,0));return m};
      if(hand){
        const updateBlade = () => {
          const swordGrip=()=>TOOL.test(sword)||SWORDS[sword]?HELD:FLAT;const m=inHand(S.rightArm,swordGrip(),c.cs),a=new V(),b=new Q(),z=new V(),hilt=new V(-5.5,-5.5,0);m.decompose(a,b,z);let at=hilt.clone().applyMatrix4(m),size=z.x;
          const lost=/floor|orbit/.test(aim.at||'');if(wants&&!blade.mode0)blade.wait=lost?0:0.42;blade.mode0=!!wants;if(wants)blade.wait-=dt;
          function placement(){
            if(!wants) return blade.wantFace ? 'face' : 'hand';
            if(blade.wait<=0 || snap) return 'at '+aim.at;
            return blade.mode==='face' ? 'hand' : blade.mode || 'hand';
          }
          const mode=placement();
          function orientBlade() {
            if(mode==='face')b.copy(ry(-p.rotation.y).multiply(rz(0.785+c.cs)));
            if(mode.slice(0,2)==='at'){b.copy(stand[1]);size=stand[2];at=hilt.clone().multiplyScalar(size).applyQuaternion(b).add(stand[0])}
          }
          orientBlade();
          const changed=()=>!snap&&blade.mode&&blade.mode!==mode;const swap=changed(),vec=q=>{if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);const n=Math.hypot(q.x,q.y,q.z),k=n<0.000001?2:2*Math.atan2(n,q.w)/n;return[q.x*k,q.y*k,q.z*k]},span=/at/.test(mode)&&lost?0.6:0.5;
          function startBlend() {
            if(swap){const left=/at/.test(blade.mode),spin=left?blade.w:[0,0,0];blade.turn=vec(blade.q.clone().multiply(b.clone().invert())).map((x,i)=>({x,v:spin[i],T:span,wait:0}));blade.t=0;blade.size=[{x:blade.z-size,v:0,T:span,wait:0}]}
            const moved=swap&&(/at/.test(mode)||/at/.test(blade.mode));
            if(moved){blade.off=[0,1,2].map(i=>({x:blade.p[i]-at.toArray()[i],v:/at/.test(blade.mode)?blade.v[i]-blade.hv[i]:blade.v[i],T:span,wait:0}));blade.ot=0}
          }
          startBlend();
          function blend() {
            if(snap){blade.turn=blade.off=null}
            if(blade.turn){blade.t+=dt;const w=blade.turn.map(o=>ease5(o,blade.t)),n=Math.hypot(...w);if(n>0.000001)b.premultiply(new Q().setFromAxisAngle(new V(w[0]/n,w[1]/n,w[2]/n),n));size+=ease5(blade.size[0],blade.t);if(blade.t>=span+0.2)blade.turn=null}
            if(blade.off){blade.ot+=dt;at.add(new V(...blade.off.map(o=>ease5(o,blade.ot))));if(blade.ot>=0.8)blade.off=null}
          }
          blend();
          function trackBlade() {
            const P3=at.toArray();if(dt>0&&blade.p){blade.v=P3.map((x,i)=>(x-blade.p[i])/dt);blade.w=vec(b.clone().multiply(blade.q.clone().invert())).map(x=>x/dt)}else{blade.v=[0,0,0];blade.w=[0,0,0]}
            const H=hilt.clone().applyMatrix4(m).toArray();blade.hv=blade.h&&dt>0?H.map((x,i)=>(x-blade.h[i])/dt):[0,0,0];blade.h=H;blade.p=P3;blade.q=b.clone();blade.z=size;blade.mode=mode;
          }
          trackBlade();
          function trail(){
            at.y+=Math.max(0,c.cy);const put=(g,turn)=>g.matrix.compose(at.clone().sub(hilt.clone().multiplyScalar(size).applyQuaternion(turn)),turn,new V(size,size,size));put(hand,b);
            // a fast spin leaves a trail of fading copies behind the blade
            const speed=snap||!dt?0:(c.cs-lastSpin)/dt,arc=lim(speed*0.055,-1.3,1.3);lastSpin=c.cs;ghosts.forEach((g,i)=>{g.visible=mode==='face'&&Math.abs(arc)>0.25;if(g.visible)put(g,b.clone().multiply(rz(-arc*(i+1)/4)))});
          }
          trail();
        tip.set(7,7,0).applyMatrix4(hand.matrix)};
        updateBlade();
      }
      if(off){const m=inHand(S.leftArm,TOOL.test(gear.off)?HELD:FLAT,0);const k=lim(1-c.gl*1.5,0.001,1);off.matrix.copy(m).scale(new V(k,k,k));off.visible=k>0.02}
    };
    // Every few seconds a player does one of their moments, never the same twice running, then settles again.
    let chain=0,base='idle',rest=rnd(0.8,6),hold=0,past='';
    const model={player:p,sparks:[],glow:'',canvas:canvas,pen:canvas.getContext('2d'),tall:0,busy:false,step(dt){
        function readyForMoment(){return moments.length&&act===base&&(rest-=dt)<0}
        function advanceMoment(){if((hold-=dt)<0){const more=SHOW.test(act)&&chain<2&&motionSample()<0.5?moments.filter(m=>m!==act&&SHOW.test(m)):[];
        if(more.length){chain++;past=act=more[motionSample()*more.length|0];t0=T;hold=MOMENTS[act]}else{chain=0;model.busy=false;act=base;t0=T;rest=rnd(3.5,8)}}}
        if(model.busy)advanceMoment();
        else if(readyForMoment()){
          let others=0;active.forEach(m=>{if(m.busy)others++});
          const other=moments.filter(m=>m!==past),next=other.length?other:moments,m=next[motionSample()*next.length|0];
          if(others>=3)rest=rnd(0.5,2);
          else{past=m;if(m==='swing'){sw=0;alt^=1;rest=rnd(3.5,8)}else if(m==='jump'){jp=0;rest=rnd(3.5,8)}else{model.busy=true;act=m;t0=T;hold=MOMENTS[m]}}
        }
        model.showing=SHOW.test(act);upd(dt);
    }};
    const still=()=>{if(calm&&ready){upd(0.016,true);draw(model)}};
    return Promise.all([dress(p,skin),art?art.decode().catch(()=>null):null,offArt?offArt.decode().catch(()=>null):null]).then(async()=>{
      if(art&&art.naturalWidth)hand=makeItem(art);if(offArt&&offArt.naturalWidth)off=makeItem(offArt);await build();
      ready=true;
      return {
        size(tall){model.tall=tall;still()},
        run(on){run(model,on)},
        do(a){base=a;model.busy=false;rest=rnd(2.5,7);if(a!==act){act=a;t0=T}still()},
        settled(){upd(0.016,true)},                    // already in the pose, with nothing to ease from
        quiet(){rest=Math.max(rest,4);if(model.busy){model.busy=false;act=base;t0=T}},
        look(x,y){look=[x,y]},
        swing(){sw=0;alt^=1},
        jump(){jp=0},
        glow(colour){model.glow=colour},
        show(){const able=moments.filter(m=>MOMENTS[m]),fresh=able.filter(m=>m!==past),list=fresh.length?fresh:able;if(!list.length){jp=0;return}const m=list[motionSample()*list.length|0];past=m;model.busy=true;act=m;t0=T;hold=MOMENTS[m]},
        turn(){return p.rotation.y},
        auto(on){model.auto=on},
        probe(a,dt){if(a){act=a;t0=T}model.auto?model.step(dt):upd(dt);const S=p.skin,V=T3.V,e=(o,x,y,z)=>new V(x,y,z).applyQuaternion(o.quaternion).add(o.position).toArray();return{hand:e(S.rightArm,-1,-10,0),left:e(S.leftArm,1,-10,0),head:e(S.head,0,4,4),foot:e(S.rightLeg,0,-12,0),tip:tip.toArray(),cs:cur.cs,body:[p.position.x,p.position.y,p.rotation.y*10],act}},
        room(units){room=units},
        test(a){base=act=a;t0=T;rest=1000000000},
        freeze(at){run(model,false);for(let i=0;i<at*60;i++)upd(1/60);draw(model)},
        end(){run(model,false);studio.viewer.playerWrapper.remove(p);p.skin.map.dispose()}
      };
    });
  }

  /* ---- where the site shows a full player ---- */
  var CARD = ".staff-card";                                   // what a visitor points at
  var SORE = { kneel: ["tryup"], fist: ["pound"], slump: ["sigh"], hurt: ["sway"], hands: [] };              // a loser, by the pose they end in
  var MOMENTS = { look: 4.2, stretch: 2.6, tap: 2.8, dance: 4.5, rock: 4.8, sleepy: 4.2, peek: 3.4, talk: 3.6, cheer: 2.05, twirl: 2.9, toss: 2.15, point: 2, raise: 2.2, wheel: 2.9, float: 4, flourish: 3.2, tryup: 2.3, pound: 1.9, sigh: 2.3, sway: 2.2, greet: 2.2, amazed: 1.8, clap: 2.6 };   // seconds each one lasts
  function modelPlaces() {
    var WAITING = ["look", "stretch", "tap", "dance", "rock", "sleepy", "peek", "talk", "jump"];
    var FLEX = ["twirl", "toss", "point", "raise", "wheel", "twirl", "float", "wheel"];                 // a winner, showing off

    return [
      // First celebrates, second applauds the winner, third cannot believe it and then bows and waits.
      { pick: ".podium-1 img.podium-visual", arrive: "cheer", then: "shoulder", sword: "netherite", glow: "#ffdb2e", moments: FLEX },
      { pick: ".podium-2 img.podium-visual", arrive: "clap", then: "idle", moments: ["clap", "clap", "look", "tap", "talk", "stretch", "dance"] },
      { pick: ".podium-3 img.podium-visual", arrive: "amazed", then: "idle", mirror: true, moments: ["greet", "amazed", "sleepy", "tap", "look", "rock", "stretch"] },
      { pick: "img.player-profile-skin", arrive: "greet", then: "card", moments: WAITING },
      // Staff stay calm; the one you point at nods and looks at you.
      { pick: ".staff-card > img", arrive: "idle", then: "idle", hover: true, moments: WAITING },
      // A finished duel: the winner shows off towards the loser, who takes it badly (data-pose says how).
      { pick: ".mh-side:first-child img.duelist.winner", arrive: "twirl", then: "shoulder", sword: "netherite", glow: "#ffdb2e", moments: FLEX },
      { pick: ".mh-side:last-child img.duelist.winner", arrive: "twirl", then: "shoulder", sword: "netherite", glow: "#ffdb2e", mirror: true, moments: FLEX },
      { pick: ".mh-side:first-child img.duelist.loser", arrive: "amazed", then: "kneel", sword: "netherite", sore: true },
      { pick: ".mh-side:last-child img.duelist.loser", arrive: "amazed", then: "kneel", sword: "netherite", mirror: true, sore: true },
      { pick: ".mh-side:first-child img.duelist.even", arrive: "greet", then: "idle", moments: ["greet", "talk", "look"] },
      { pick: ".mh-side:last-child img.duelist.even", arrive: "greet", then: "idle", mirror: true, moments: ["greet", "talk", "look"] },
      { pick: "img.mx-player", arrive: "greet", then: "card", moments: WAITING },
      // Wanted posters: the one on stage keeps looking over a shoulder, the rest wait on the wall.
      { pick: ".bt-big img.bt-player", arrive: "amazed", then: "idle", moments: ["look", "look", "peek", "amazed", "tap", "rock"] },
      // Hall of Prestige statues hold Guard and nothing else, as they do in-game.
      { pick: "img.hall-statue", arrive: "guard", then: "guard", sword: "netherite", moments: [], still: true },
      // The store: whoever's name is typed in, trying on a rank (the page picks the pose).
      { pick: "img.mv-player", arrive: "greet", then: "card", moments: ["look", "talk", "stretch", "rock"] },
      { pick: "img.store-player", arrive: "greet", then: "card", moments: [] },
      { pick: "img.guild-leader", arrive: "greet", then: "idle", moments: WAITING }
    ];
  }
  var PLACES = modelPlaces();
  var models = new Set();
  function skinUrl(img) {
    var url = new URL(img.dataset.playerSrc || img.src, location.href), card = img.closest(".staff-card"), player = null;
    if (card) {
      var line = Array.prototype.find.call(card.querySelectorAll("p"), function (p) { return /^\s*Minecraft\s/.test(p.textContent); });
      player = line && line.textContent.replace(/^\s*Minecraft\s+/, "").trim();
    } else if (url.pathname.endsWith("/api/player-skin")) player = url.searchParams.get("player");
    return player ? "/api/player-skin?" + new URLSearchParams({ player: player, view: "skin" }) : null;
  }
  function mount(img, place) {
    var skin = skinUrl(img);
    if (!skin) return;
    var gear = null, settle = place.sore && SORE[img.dataset.pose] ? img.dataset.pose : place.then; try { gear = JSON.parse(img.dataset.gear); } catch { /* nothing worn */ }
    var stage = document.createElement("span"), canvas = document.createElement("canvas");
    stage.className = "player-model"; canvas.setAttribute("aria-hidden", "true");
    img.before(stage); stage.append(img, canvas);
    var entry = { stage: stage, model: null, seen: false, timers: [] };
    models.add(entry);
    entry.stop = function () {
      models.delete(entry); watch.disconnect(); entry.timers.forEach(clearTimeout);
      if (entry.model) entry.model.end();
    };
    var watch = new IntersectionObserver(function (list) {
      var on = list[list.length - 1].isIntersecting;
      if (on && !entry.seen) { entry.seen = true; start(); }
      entry.on = on;
      show();
    });
    watch.observe(stage);
    function show() {
      var tall = stage.clientHeight;                   // 0 while its tab is closed
      if (!entry.model) return;
      if (tall && tall !== entry.tall) { entry.tall = tall; entry.model.size(Math.round(tall * FRAME)); }
      entry.model.run(entry.on && tall > 0 && !document.hidden);
    }
    function start() {
      loadLibrary().then(function () { return createModel(canvas, window.EnthusiaPlayerSkin ? window.EnthusiaPlayerSkin(skin) : skin, place.sword, place.mirror, place.sore ? SORE[settle] : place.moments, gear, img.dataset.plinth); }).then(function (model) {
        if (!stage.isConnected) { model.end(); return; }
        entry.model = model;
        function applyGlow() { if (place.glow) model.glow(img.dataset.glow || place.glow); } applyGlow();
        // near the edge of a picture they hop in a little before they swing a sword out to the side
        var frame = (stage.closest(".gd-pic") || document.body).getBoundingClientRect(), spot = stage.getBoundingClientRect();
        model.room(Math.max(0, Math.min(10, 34 - (spot.left + spot.width / 2 - frame.left) / (spot.height / 32))));
        stage.model = model;
        model.do(calm ? (place.then === "card" ? "idle" : settle) : place.arrive);
        if (place.still) model.settled();
        show();
        stage.classList.add("is-3d");
        if (calm) return;
        function bindGestures(){
          if (place.arrive !== settle) entry.timers.push(setTimeout(function () { model.do(settle); }, place.arrive === "twirl" ? 2900 : 2300));
          if (place.still) stage.style.cursor = 'default'; else stage.addEventListener("click", function () { if (place.sword) model.show(); else model.jump(); });
          if (place.hover) {
            var card = stage.closest(CARD);
            card.addEventListener("pointerenter", function () { model.do("greet"); entry.timers.push(setTimeout(function () { if (card.matches(":hover")) model.do("card"); }, 1300)); });
            card.addEventListener("pointerleave", function () { model.do(place.then); });
          }
          if (place.then === "card" || place.hover) document.addEventListener("pointermove", function (event) {
            if (!entry.on) return;
            var box = stage.getBoundingClientRect(), lim = function (v) { return Math.max(-1, Math.min(1, v)); };
            if (stage.isConnected && (!place.hover || stage.closest(CARD).matches(":hover"))) model.quiet();
            if (stage.isConnected) model.look(lim((event.clientX - box.x - box.width / 2) / 400), lim((event.clientY - box.y - box.height / 4) / 300));
          }, { passive: true });
        }
        bindGestures();
      }).catch(function () { canvas.remove(); });      // the flat picture is still there
    }
  }
  function scan() {
    models.forEach(function (entry) { if (!entry.stage.isConnected) entry.stop(); });
    PLACES.forEach(function (place) {
      document.querySelectorAll(place.pick).forEach(function (img) { if (!img.closest(".player-model")) mount(img, place); });
    });
  }
  document.addEventListener("visibilitychange", function () { models.forEach(function (entry) { if (entry.model) entry.model.run(entry.on && !document.hidden); }); });
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
