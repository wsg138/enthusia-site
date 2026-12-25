/* Enthusia SMP - Start playing: remembers the edition and checklist, opens guides from links, copies commands. */
(function () {
  "use strict";
  var all = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function save(key, value) { try { localStorage.setItem(key, value); } catch { /* private window: works, just not remembered */ } }
  function pick(group, value) { var b = document.querySelector('[data-switch="' + group + '"][data-value="' + value + '"]'); if (b) b.click(); return !!b; }

  /* edition: last choice, else Bedrock on phones and tablets */
  var edition = read("enthusia-edition");
  if (edition !== "java" && edition !== "bedrock") edition = /Android|iPhone|iPad/i.test(navigator.userAgent) ? "bedrock" : "java";
  pick("device", edition);
  document.addEventListener("enthusia:switch", function (event) { if (event.detail.group === "device") save("enthusia-edition", event.detail.value); });

  /* first hour */
  var ticks = all("[data-step]"), folds = all(".jg-todo details"), segs = all(".jg-segs .seg"), line = document.querySelector("[data-step-line]"), reset = document.querySelector("[data-step-reset]");
  var done = (read("enthusia-first-hour") || "").split(",").filter(function (n) { return n !== "" && ticks[n]; }).map(Number);
  function open(index) { folds.forEach(function (fold, i) { fold.open = i === index; }); }
  function next() { return ticks.findIndex(function (_, i) { return done.indexOf(i) === -1; }); }
  function draw() {
    ticks.forEach(function (tick, i) { var on = done.indexOf(i) !== -1; tick.setAttribute("aria-pressed", String(on)); tick.closest("li").classList.toggle("done", on); });
    segs.forEach(function (seg, i) { seg.classList.toggle("on", i < done.length); });
    line.textContent = done.length === ticks.length ? "All " + ticks.length + " done. You are set." : done.length + " of " + ticks.length + " done";
    reset.hidden = !done.length;
  }
  ticks.forEach(function (tick, i) {
    tick.addEventListener("click", function () {
      var at = done.indexOf(i);
      if (at === -1) done.push(i); else done.splice(at, 1);
      save("enthusia-first-hour", done.join(",")); draw();
      open(at === -1 ? next() : i);
    });
  });
  folds.forEach(function (fold, i) { fold.querySelector("summary").addEventListener("click", function (event) { event.preventDefault(); open(fold.open ? -1 : i); }); });
  reset.addEventListener("click", function () { done = []; save("enthusia-first-hour", ""); draw(); open(0); ticks[0].focus(); });
  draw(); open(next());

  /* links such as join.html#warzone open the right guide */
  var OLD = { "join-faq-title": "faq", "warzone-title": "warzone" };
  function follow() {
    var id = location.hash.slice(1); id = OLD[id] || id;
    var panel = id && document.getElementById(id);
    if (!panel) return;
    if (panel.dataset.switchPanel === "guide") { pick("guide", id); var top = document.getElementById("guides"); top.scrollIntoView(); setTimeout(function () { top.scrollIntoView(); }, 60); }
  }
  window.addEventListener("hashchange", follow);
  document.addEventListener("click", function (event) { var a = event.target.closest('a[href^="#"]'); if (a && a.hash === location.hash) follow(); });
  follow();
  window.addEventListener("load", follow);

  /* tap a command to copy it */
  var toast = document.querySelector("[data-toast]"), timer = 0;
  function copied(button, text, ok) {
    if (ok) { button.classList.add("ok"); setTimeout(function () { button.classList.remove("ok"); }, 900); }
    if (!toast) return;
    toast.querySelector("[data-toast-title]").textContent = ok ? "Command copied!" : "Copy failed - the command is:";
    toast.querySelector("[data-server-ip]").textContent = text;
    toast.classList.remove("hide"); clearTimeout(timer); timer = setTimeout(function () { toast.classList.add("hide"); }, 2200);
  }
  function button(text) {
    var b = document.createElement("button"); b.type = "button"; b.className = "cmd"; b.textContent = text; b.setAttribute("aria-label", "Copy " + text);
    b.addEventListener("click", function () {
      if (!navigator.clipboard) { copied(b, text, false); return; }
      navigator.clipboard.writeText(text).then(function () { copied(b, text, true); }, function () { copied(b, text, false); });
    });
    return b;
  }
  all("main span.cmd").forEach(function (span) {
    var parts = span.textContent.trim().split(" and "), pair = document.createElement("span"); pair.className = "jg-pair";
    parts.forEach(function (part) { pair.append(button(part)); });
    span.replaceWith(parts.length > 1 ? pair : pair.firstChild);
  });
})();
