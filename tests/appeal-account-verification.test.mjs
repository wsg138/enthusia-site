import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8")
  .replace(/^import .*;$/m, "").replace(/\nloadSession\(\);\s*$/, "");
const sessionPath = "/api/competitions/auth/session";

async function open(status, payload, followups = []) {
  const responses = [[status, payload], ...followups];
  const calls = [], reloads = [];
  const location = { pathname: "/appeal.html", search: "?includeExpired=1", hash: "#new",
    reload() { reloads.push(this.pathname + this.search + this.hash); } };
  const node = tag => ({
    tag, hidden: tag === "#appeal-form", children: [], after() {}, setAttribute() {},
    append(...parts) { this.children.push(...parts); },
    replaceChildren(...parts) { this.children = parts; },
    addEventListener(type, callback) { if (type === "click") this.click = callback; }
  });
  const ui = vm.runInNewContext(source + "\n({loadSession, authRoot, historyAuthRoot, form, state, answerFields, fileInput})", {
    Option: class {}, crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
    sessionStorage: { getItem: () => null, setItem() {} },
    URLSearchParams, location, window: { location, addEventListener() {} },
    document: { querySelector: node, querySelectorAll: () => [], createElement: node },
    fetch: async path => {
      calls.push(path);
      if (path === sessionPath) {
        const [code, body] = responses.shift() ?? [status, payload];
        return Response.json(body, { status: code });
      }
      if (path.startsWith("/api/appeals/attachments?")) return Response.json({ attachments: [] });
      if (path.startsWith("/api/appeals/eligible?")) return Response.json({ punishments: [] });
      return Response.json({ appeals: [] });
    }
  });
  await ui.loadSession();
  return { ...ui, calls, reloads };
}

test("signed out or denied retains the sign-in route and does not request history", async () => {
  for (const status of [200, 401, 403]) {
    const ui = await open(status, { authenticated: false });
    for (const panel of [ui.authRoot, ui.historyAuthRoot]) {
      assert.equal(panel.children[1].href, "/api/competitions/auth/discord/start?returnTo=%2Fappeal.html%3FincludeExpired%3D1");
    }
    assert.deepEqual(ui.calls, [sessionPath]);
    assert.equal(ui.form.hidden, true);
  }
});

test("temporary failure is neither signed out nor unlinked; both panels offer an in-place retry", async () => {
  for (const [status, payload] of [[503, { error: "competition_identity_unavailable" }],
    [200, { authenticated: true, linkedMinecraftAccounts: [], networkAccountsUnavailable: true }],
    [200, {}], [200, { authenticated: true }]]) {
    const ui = await open(status, payload);
    for (const panel of [ui.authRoot, ui.historyAuthRoot]) {
      const [message, retry] = panel.children;
      assert.match(message.children[1].textContent, /verification unavailable/i);
      assert.equal(retry.href, undefined);
      assert.equal(retry.type, "button");
      assert.equal(retry.textContent, "Try again");
      assert.equal(typeof retry.click, "function");
    }
    assert.deepEqual(ui.reloads, []);
    assert.deepEqual(ui.calls, [sessionPath]);
    assert.equal(ui.form.hidden, true);
  }
});

test("a verified empty link list keeps owner history and sends linking to Account", async () => {
  const ui = await open(200, { authenticated: true, linkedMinecraftAccounts: [] });
  assert.deepEqual(ui.calls, [sessionPath, "/api/appeals"]);
  assert.equal(ui.authRoot.children[1].textContent, "Manage account links");
  assert.equal(ui.authRoot.children[1].href, "/account.html");
  assert.equal(ui.form.hidden, true);
});

test("retry is single-flight across both panels and stale controls cannot rerun a valid session", async () => {
  const account = { uuid: "22222222-2222-4222-8222-222222222222", name: "Fixture" };
  const ready = { authenticated: true, discord: { id: "fiction" }, linkedMinecraftAccounts: [account], linkedPunishmentAppeals: true };
  const ui = await open(503, {}, [[200, ready], [503, {}]]);
  const first = ui.authRoot.children[1], second = ui.historyAuthRoot.children[1];
  assert.equal(typeof first.click, "function");
  const pending = first.click();
  second.click();
  await pending;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.form.hidden, false);
  assert.deepEqual(ui.calls, [sessionPath, sessionPath, "/api/appeals",
    "/api/appeals/attachments?draftId=" + ui.state.draftId, "/api/appeals/eligible?minecraftUuid=" + account.uuid + "&includeExpired=1"]);
  const draft = ui.state.draftId;
  const file = new File(["synthetic"], "sample.txt");
  ui.fileInput.files = [file];
  ui.answerFields.push({ input: { value: "Unsaved text" } });
  ui.state.attachments = [{ id: "existing" }];
  await second.click();
  assert.equal(ui.calls.length, 5);
  // Defensive regression: even if invoked again after a valid render, a failed check
  // may hide the form, but must not offer reinitialization, reload or clear its fields.
  await ui.loadSession();
  assert.equal(ui.calls.length, 6);
  assert.equal(ui.form.hidden, true);
  for (const panel of [ui.authRoot, ui.historyAuthRoot]) {
    assert.equal(panel.children.length, 1);
    assert.match(panel.children[0].children[2].textContent, /unsaved answers or selected files/i);
  }
  assert.equal(ui.state.draftId, draft);
  assert.equal(ui.fileInput.files[0], file);
  assert.equal(ui.answerFields[0].input.value, "Unsaved text");
  assert.equal(ui.state.attachments[0].id, "existing");
  assert.deepEqual(ui.reloads, []);
});

test("a second outage offers a fresh retry and a subsequent 401 offers sign-in", async () => {
  const ui = await open(503, {}, [[503, {}], [401, {}]]);
  const previous = ui.historyAuthRoot.children[1];
  assert.equal(typeof previous.click, "function");
  await previous.click();
  const retry = ui.authRoot.children[1];
  assert.notEqual(retry, previous);
  await retry.click();
  assert.equal(ui.authRoot.children[1].textContent, "Sign in");
  assert.deepEqual(ui.calls, [sessionPath, sessionPath, sessionPath]);
  assert.deepEqual(ui.reloads, []);
});
