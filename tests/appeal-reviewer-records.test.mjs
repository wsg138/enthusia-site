import assert from "node:assert/strict";
import test from "node:test";

// Import the real queue + lifecycle modules. Only DOM nodes and fetch are fake.
function node(tag = "") {
  return {
    tag, children: [], dataset: {}, value: "",
    append(...items) { this.children.push(...items); },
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
  const controls = { "#appeals": queue, "#review-search": search, "#refresh": refresh, "#status": status, "#reviewer-status": node() };
  globalThis.document = { createElement: node, querySelector: selector => controls[selector] };
  t.after(() => { delete globalThis.document; });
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
