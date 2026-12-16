import { playerSkinUrl } from '../player-skin-url.js';
import { marketWeekStart } from './eastern-week.js?v=market-periods';

function heldForWeek(stall,id,start) {
  return stall?.id===id && stall.owner?.type==='PLAYER' && Date.parse(stall.ownerSince)<=start.getTime();
}

export function weeklyCard(row,stall) {
  const start=marketWeekStart(row.week);
  const end=new Date(start);
  end.setUTCDate(end.getUTCDate()+6);
  const fmt={month:'short',day:'numeric',timeZone:'UTC'};
  const period=start.toLocaleDateString('en-US',fmt)+' - '+end.toLocaleDateString('en-US',{...fmt,year:'numeric'});
  const card={...row,period};
  if(row.confirmed){
    card.player=row.representativeUuid || (row.category==='guild' ? undefined : row.ownerName);
  } else if(heldForWeek(stall,row.name,start)){
    card.ownerName=stall.owner.name;
    card.player=stall.owner.uuid || stall.owner.id || stall.owner.name;
  }
  return card;
}

async function portrait(player,loadImage){
  const image=player && await loadImage(playerSkinUrl(player,128));
  return image || loadImage(new URL('./unowned-stall.svg',import.meta.url).href);
}

export function loadMarketShareImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }
export function drawMarketShareCard(w, {gold,loadImage=loadMarketShareImage,sl,displayName}) {
    var c = document.createElement("canvas"), W = 1200, H = 630;
    c.width = W; c.height = H;
    var x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    var font = function (px) { return px + 'px "Minecraft", "Courier New", monospace'; };
    var ready = document.fonts && document.fonts.load ? Promise.all([document.fonts.load(font(32)), document.fonts.load("bold " + font(32))]) : Promise.resolve();
    return ready.then(function () {
      return Promise.all([portrait(w.player,loadImage), loadImage(new URL("../ui/logo-256.png",import.meta.url).href)]);
    }).then(function (imgs) {
      x.fillStyle = "#c0261d"; x.fillRect(0, 0, W, H);
      x.fillStyle = "#4a0b08"; x.fillRect(0, 0, W, 12); x.fillRect(0, H - 12, W, 12); x.fillRect(0, 0, 12, H); x.fillRect(W - 12, 0, 12, H);
      x.fillStyle = "#ffcf1f"; x.fillRect(24, 24, W - 48, 8); x.fillRect(24, H - 32, W - 48, 8); x.fillRect(24, 24, 8, H - 48); x.fillRect(W - 32, 24, 8, H - 48);
      // fretwork corners
      [[44, 44, 1, 1], [W - 44, 44, -1, 1], [44, H - 44, 1, -1], [W - 44, H - 44, -1, -1]].forEach(function (k) {
        x.fillStyle = "#ffcf1f";
        x.fillRect(k[0] + (k[2] < 0 ? -40 : 0), k[1] + (k[3] < 0 ? -8 : 0), 40, 8);
        x.fillRect(k[0] + (k[2] < 0 ? -8 : 0), k[1] + (k[3] < 0 ? -40 : 0), 8, 40);
        x.fillRect(k[0] + k[2] * 16 + (k[2] < 0 ? -8 : 0), k[1] + k[3] * 16 + (k[3] < 0 ? -8 : 0), 8, 8);
      });
      x.fillStyle = "#a51b16"; x.fillRect(80, 150, W - 160, 380);
      x.textBaseline = "top";
      function text(t, px, color, X, Y, shadow, width=W-X-112) {
        x.font = font(px);
        if (shadow) { x.fillStyle = shadow; x.fillText(t, X + px / 8, Y + px / 8,width); }
        x.fillStyle = color; x.fillText(t, X, Y,width);
      }
      if (imgs[1]) x.drawImage(imgs[1], 80, 56, 72, 72);
      text("STALL OF THE WEEK", 48, "#ffdb2e", 172, 62, "#6b0f0b");
      x.font = font(24);
      const dateWidth = x.measureText(w.period).width;
      text(w.period, 24, "#ffe9a8", W - 80 - dateWidth, 80, null, dateWidth);
      const offset = w.best?.length ? 0 : 42;
      x.fillStyle = "#4a0b08"; x.fillRect(112, 190 + offset, 200, 200);
      if (imgs[0]) x.drawImage(imgs[0], 120, 198 + offset, 184, 184);
      text(w.ownerName || displayName(w.name), 56, "#ffdb2e", 352, 196 + offset, "#6b0f0b");
      const label=w.confirmed===false ? "Recorded stall leader" : "Enthusia Market";
      text(w.ownerName ? sl(w.name) + " · " + label : label, 24, "#fff6e0", 352, 270 + offset);
      if(Number.isFinite(w.gold)) text(gold(w.gold) + " raw gold earned", 40, "#ffffff", 352, 318 + offset, "#6b0f0b");
      const buyers=Number.isFinite(w.buyers) ? " to " + w.buyers + (w.buyers===1 ? " unique buyer" : " unique buyers") : "";
      if(Number.isFinite(w.sales)) text(w.sales.toLocaleString("en-US") + (w.sales===1 ? " item sold" : " items sold") + buyers, 24, "#ffdcc8", 352, 378 + offset);
      if(w.best?.length) text("Best sellers: " + w.best.map(b=>b[0]).join(", "), 24, "#ffe9a8", 112, 440);
      text("enthusia.info/market", 24, "#ffdb2e", 112, 560);
      text("PLAY.ENTHUSIA.NET", 24, "#fff6e0", W - 112 - 17 * 15, 560);
      return c;
    });
  }
