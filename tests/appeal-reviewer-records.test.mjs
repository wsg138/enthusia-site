import assert from "node:assert/strict";
import test from "node:test";

const origin = "https://reviewer.invalid:8443";

// Import the real queue + lifecycle modules. Only DOM nodes and fetch are fake.
function node(tag = "") {
  return {
    tag, children: [], dataset: {}, value: "",
    append(...items) {
      this.children.push(...items);
      for (const item of items) item.remove = () => { this.children = this.children.filter(child => child !== item); };
    },
    replaceChildren(...items) { this.children = items; },
    insertBefore(item, before) { this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, item); },
    setAttribute() {},
    addEventListener(event, listener) { this[event] = listener; },
    querySelectorAll(selector) {
      const matches = child => selector.split(", ").some(part =>
        part === child.tag || (part.startsWith(".") && child.className?.split(" ").includes(part.slice(1))));
      return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  };
}

test("claim and reopen use the displayed appeal's UUID and version, never the case", async t => {
  const queue = node(), search = node(), refresh = node(), status = node();
  const controls = { "#appeals": queue, "#review-search": search, "#refresh": refresh, "#status": status, "#reviewer-status": node(), "#load-more-appeals": node() };
  globalThis.document = { location: { origin }, createElement: node, querySelector: selector => controls[selector] };
  globalThis.window = node();
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const a = { id: "123e4567-e89b-12d3-a456-426614174001", version: 3, caseId: "0123456789ABCDEF", player: "First", claimed: false };
  const b = { ...a, id: "123e4567-e89b-12d3-a456-426614174002", version: 4, player: "Second" };
  let rows = [a, b], reads = 0;
  const writes = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (options.method === "POST") {
      writes.push([path, JSON.parse(options.body).expectedVersion]);
      return { status: 409 };
    }
    reads++;
    return Response.json({ canReopen: true, appeals: rows.map(row => ({ ...row, status: status.value })) });
  });
  status.value = "OPEN";
  await import("../public/assets/reviewer-appeals.js");
  await new Promise(resolve => setImmediate(resolve));
  for (const action of ["claim", "reopen"]) {
    if (action === "reopen") {
      status.value = "DENIED";
      await status.change();
    }
    for (const [filter, index, record] of [["", 0, a], ["", 1, b], [a.id, 0, a]]) {
      search.value = filter;
      search.input();
      const control = queue.children[index].querySelector(".reviewer-lifecycle");
      if (action === "reopen") control.querySelector("textarea").value = "Fixture reason";
      await control.querySelector("button").click();
      assert.deepEqual(writes.shift(), [`/api/reviewer/appeals/${record.id}/${action}`, record.version]);
      assert.equal(writes.length, 0);
    }
  }
  assert.equal(reads, 2, "no second lookup on render or filter");

  // A filtered-out duplicate must still block the visible row, not its sibling.
  status.value = "OPEN";
  rows = [a, { ...a, id: a.id.toUpperCase(), player: "Hidden", version: 7 }, b,
    { ...a, id: undefined }, { ...a, id: "invalid" }, { ...a, id: a.id.slice(0, -1) + "3", version: null }];
  search.value = "First";
  await refresh.click();
  assert.equal(queue.children.length, 4);
  assert.equal(queue.querySelectorAll("button, textarea").length, 0);
  search.value = "";
  search.input();
  assert.equal(queue.querySelectorAll(".reviewer-lifecycle").length, 1);
  await queue.children[2].querySelector(".reviewer-lifecycle").querySelector("button").click();
  assert.deepEqual(writes, [[`/api/reviewer/appeals/${b.id}/claim`, b.version]]);
});

test("reviewer pages use a status-scoped cursor and keep exact record identity", async t => {
  const queue = node(), search = node(), refresh = node(), status = node(), more = node(), notice = node();
  const controls = { "#appeals": queue, "#review-search": search, "#refresh": refresh, "#status": status,
    "#reviewer-status": notice, "#load-more-appeals": more };
  globalThis.document = { location: { origin }, createElement: node, querySelector: selector => controls[selector] };
  globalThis.window = node();
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  const record = n => ({ id: "123e4567-e89b-42d3-a456-" + String(n).padStart(12, "0"), version: n + 3,
    caseId: "0123456789ABCDEF", player: "Player" + n, claimed: false, status: "OPEN" });
  const rows = Array.from({ length: 50 }, (_, i) => record(i + 1));
  const page = (appeals, nextCursor = null, canReopen = true) => Response.json({ appeals, nextCursor, canReopen });
  const replies = [page(rows, "next_A-1")], reads = [], writes = [];
  const destinations = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (options.method === "POST") {
      writes.push([path, JSON.parse(options.body).expectedVersion]);
      return { status: 409 };
    }
    destinations.push(path);
    reads.push([String(path), options.credentials, options.signal, options.mode, options.redirect]);
    return replies.shift();
  });
  status.value = "OPEN";
  await import("../public/assets/reviewer-appeals.js?pagination");
  await new Promise(resolve => setImmediate(resolve));
  const route = origin + "/api/reviewer/appeals?status=OPEN";
  const next = route + "&cursor=next_A-1";
  assert.equal(queue.children.length, 50);
  assert.equal(more.hidden, false);
  search.value = "Player51";
  search.input();
  assert.match(notice.textContent, /0 of 50/);
  assert.equal(reads.length, 1);
  assert.equal(reads[0][0], route);

  await t.test("failed append is retryable without replacing cards or changing cursors", async () => {
    search.value = "";
    search.input();
    const prior = queue.children[0];
    for (const reply of [new Response(null, { status: 503 }), Response.json({}),
      page([], "next_A-1"), page([], "?not-a-cursor"), page([], "a".repeat(129)),
      page([], ""), page([], "x\n"), page([], "caf\u00e9"), page([], "wrong/path"), page([], "token#fragment")]) {
      replies.push(reply);
      await more.click();
      assert.equal(queue.children[0], prior);
      assert.equal(queue.children.length, 50);
      assert.equal(more.hidden, false);
      assert.match(more.textContent, /retry/i);
      assert.equal(reads.at(-1)[0], next);
    }
    const later = record(51);
    replies.push(page([later], "next_B"));
    await more.click();
    assert.equal(queue.children[0], prior);
    assert.equal(queue.children.length, 51);
    assert.equal(reads.at(-1)[0], next);
    await queue.children[50].querySelector("button").click();
    assert.deepEqual(writes.shift(), ["/api/reviewer/appeals/" + later.id + "/claim", later.version]);
  });

  await t.test("a second page must revoke controls on a duplicate even when search hides it", async () => {
    search.value = "Player51";
    search.input();
    replies.push(page([{ ...record(51), id: record(51).id.toUpperCase(), version: 99, player: "Hidden" }]));
    await more.click();
    assert.equal(reads.at(-1)[0], route + "&cursor=next_B");
    assert.equal(queue.children.length, 1);
    assert.equal(queue.querySelectorAll("button, textarea").length, 0);
    assert.equal(more.hidden, true);
    search.value = "";
    search.input();
    assert.equal(queue.querySelectorAll(".reviewer-lifecycle").length, 50);
    assert.equal(writes.length, 0);
  });

  await t.test("a status change wins over a pending append, even if the old body arrives later", async () => {
    let finish;
    replies.push(page(rows, "next_A-1"), { ok: true, json: () => new Promise(resolve => { finish = resolve; }) });
    await refresh.click();
    const slow = more.click();
    await new Promise(resolve => setImmediate(resolve));
    const [url, credentials, signal] = reads.at(-1);
    assert.equal(url, next);
    assert.equal(credentials, "same-origin");
    const count = reads.length;
    await more.click();
    assert.equal(reads.length, count);
    status.value = "ALL";
    const denied = { ...record(70), status: "DENIED", detailsState: "COMPLETE" };
    replies.push(page([denied], "next_A-1"));
    await status.change();
    assert.equal(signal.aborted, true);
    assert.equal(reads.at(-1)[0], origin + "/api/reviewer/appeals?status=ALL");
    finish({ appeals: rows, canReopen: false });
    await slow;
    assert.equal(queue.children.length, 1);
    assert.equal(more.hidden, false);
    const reopen = queue.querySelector(".reviewer-lifecycle");
    reopen.querySelector("textarea").value = "Synthetic reason";
    await reopen.querySelector("button").click();
    assert.deepEqual(writes.shift(), ["/api/reviewer/appeals/" + denied.id + "/reopen", denied.version]);
    const original = queue.children[0];
    const reply = original.querySelector(".reviewer-comment-form").querySelector("textarea");
    reply.value = "Keep this reply";
    replies.push(page([record(80)], "next_B", false));
    await more.click();
    assert.equal(reads.at(-1)[0], origin + "/api/reviewer/appeals?status=ALL&cursor=next_A-1");
    assert.equal(queue.children[0].querySelector(".reviewer-lifecycle"), undefined);
    assert.equal(queue.children[1].querySelector(".reviewer-lifecycle").dataset.reviewLifecycle, "claim");
    assert.equal(queue.children[0], original);
    assert.equal(queue.children[0].querySelector("textarea").value, "Keep this reply");
    replies.push(page([{ ...denied, id: record(81).id }]));
    await more.click();
    assert.equal(queue.children[2].querySelector(".reviewer-lifecycle"), undefined);
  });

  await t.test("only known statuses and bounded URL-safe cursors reach the fixed endpoint", async () => {
    const count = reads.length;
    status.value = "UNRECOGNIZED";
    await status.change();
    assert.equal(reads.length, count);
    status.value = "OPEN";
    const cursor = "aZ-_0123".repeat(16);
    replies.push(page(rows, cursor), page([]));
    await status.change();
    await more.click();
    assert.equal(reads.at(-1)[0], route + "&cursor=" + cursor);
    for (const url of destinations) {
      assert.ok(url instanceof URL);
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/api/reviewer/appeals");
      assert.equal(url.hash, "");
    }
    assert.ok(reads.every(([, , , mode, redirect]) => mode === "same-origin" && redirect === "manual"));
  });

  await t.test("expired or denied authorization clears every page and cannot be undone by search", async () => {
    for (const response of [new Response(null, { status: 401 }), new Response(null, { status: 403 }),
      { type: "opaqueredirect" }]) {
      replies.push(page(rows, "next_A-1"), response);
      await refresh.click();
      await more.click();
      const count = reads.length;
      search.input();
      await more.click();
      assert.equal(queue.children.length, 0);
      assert.equal(more.hidden, true);
      assert.equal(reads.length, count);
      assert.match(notice.textContent, /not authorized/);
    }
  });

  await t.test("Back discards the old reviewer's drafts even when the next account has access", async () => {
    assert.equal(typeof globalThis.window.pageshow, "function");
    const old = { ...record(1), detailsState: "COMPLETE" };
    replies.push(page([old], "next_A-1"));
    await refresh.click();
    const prior = queue.children[0];
    prior.querySelector("textarea").value = "Unsent reply";
    search.value = "Player1";
    search.input();
    const count = reads.length;
    globalThis.window.pageshow({ persisted: false });
    assert.equal(reads.length, count);
    assert.equal(queue.children[0].querySelector("textarea").value, "Unsent reply");

    let finish;
    replies.push(new Promise(resolve => { finish = resolve; }));
    const restore = globalThis.window.pageshow({ persisted: true });
    assert.equal(queue.children.length, 0);
    assert.equal(more.hidden, true);
    assert.equal(search.value, "");
    assert.equal(reads.at(-1)[0], route);
    finish(page([old]));
    await restore;
    assert.equal(queue.children.length, 1);
    assert.notEqual(queue.children[0], prior);
    assert.equal(queue.children[0].querySelector("textarea").value, "");
    assert.equal(more.hidden, true);
  });

  for (const late of [false, true]) {
    await t.test(`old page resolves ${late ? "after" : "before"} a restored denial`, async () => {
      assert.equal(typeof globalThis.window.pagehide, "function");
      let finishOld, finishAccess;
      replies.push(page([record(1)], "next_A-1"),
        { ok: true, json: () => new Promise(resolve => { finishOld = resolve; }) },
        new Promise(resolve => { finishAccess = resolve; }));
      await refresh.click();
      const append = more.click();
      await new Promise(resolve => setImmediate(resolve));
      const oldSignal = reads.at(-1)[2];
      globalThis.window.pagehide({ persisted: true });
      assert.equal(oldSignal.aborted, true);
      assert.equal(queue.children.length, 0);
      assert.equal(more.hidden, true);
      const restore = globalThis.window.pageshow({ persisted: true });
      assert.equal(reads.at(-1)[0], route);
      const finish = () => finishOld({ appeals: [record(51)], nextCursor: "next_B" });
      if (!late) { finish(); await append; }
      assert.equal(queue.children.length, 0);
      finishAccess(new Response(null, { status: 403 }));
      await restore;
      if (late) { finish(); await append; }
      search.input();
      assert.equal(queue.children.length, 0);
      assert.equal(more.hidden, true);
      assert.match(notice.textContent, /not authorized/);
      assert.equal(refresh.disabled, false);
    });
  }
});
