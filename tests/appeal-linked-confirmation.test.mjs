import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8")
  .replace(/^import .*;$/m, "").replace(/\nloadSession\(\);\s*$/, "");
const player = "11111111-1111-4111-8111-111111111111";
const punishmentId = "22222222-2222-4222-8222-000000000101";
const draft = "44444444-4444-4444-8444-444444444444";
const evidence = "55555555-5555-4555-8555-555555555555";
const receipt = { id: "33333333-3333-4333-8333-333333333333", punishmentId, caseId: "0000000000000101",
  status: "OPEN", version: 1, replayed: false };
const answer = "Synthetic original response.";
const send = { preventDefault() {} };

function setup(first, linked = true) {
  const log = { requests: [], resets: 0, history: 0, rotations: 0 };
  const node = () => ({ addEventListener() {}, replaceChildren() {}, setAttribute() {}, after() {},
    reset() { log.resets++; } });
  const ui = vm.runInNewContext(source + '\nloadPunishments = async () => {}; loadAppealHistory = async () => { log.history++; }; setView = () => {};\n'
    + "({ state, result, accountSelect, answerFields, submitAppeal })", {
    log, URLSearchParams, location: { search: "" }, window: { location: { hash: "#new" }, addEventListener() {} },
    document: { querySelector: node, querySelectorAll: () => [], createElement: node },
    crypto: { randomUUID() { log.rotations++; return "66666666-6666-4666-8666-666666666666"; } },
    appealPlainText: value => value,
    fetch: async (path, options) => {
      assert.equal(path, "/api/appeals");
      log.requests.push(options.body);
      if (log.requests.length === 1) return first();
      return Response.json({ ...receipt, status: "DENIED", version: 4, replayed: true });
    }
  });
  ui.accountSelect.value = player;
  Object.assign(ui.state, { session: { linkedPunishmentAppeals: linked }, draftId: draft, attachments: [{ id: evidence }],
    selected: { id: punishmentId, caseId: receipt.caseId, minecraftUuid: player, appealable: true } });
  ui.answerFields.push({ name: "whatHappened", input: { value: answer, validity: { valid: true }, setCustomValidity() {} },
    preview: { hidden: true }, count: {} });
  return { ...ui, log };
}

function intact(ui) {
  assert.doesNotMatch(ui.result.textContent, /appeal sent/i);
  assert.equal(ui.log.resets + ui.log.rotations + ui.log.history, 0);
  assert.equal(ui.log.requests.length, 1);
  assert.equal(ui.state.draftId, draft);
  assert.equal(ui.state.attachments[0].id, evidence);
  assert.equal(ui.answerFields[0].input.value, answer);
}

test("ambiguous linked acknowledgments keep the form intact; only an explicit byte-identical retry clears it", async () => {
  const changes = [{ id: undefined }, { id: "bad" }, { id: [receipt.id] }, { punishmentId: undefined }, { punishmentId: player },
    { caseId: undefined }, { caseId: "0000000000000002" }, { status: "UNKNOWN" }, { status: null }, { version: 0 },
    { version: 1.5 }, { version: "1" }, { version: 2 ** 53 }, { replayed: undefined }, { replayed: 1 }, { error: "unavailable" }];
  for (const reply of [
    () => new Response("{", { headers: { "content-type": "application/json" } }),
    () => new Response(JSON.stringify(receipt), { headers: { "content-type": "text/html" } }),
    () => new Response(null, { status: 204 }), () => Response.json(receipt, { status: 202 }),
    () => Object.defineProperty(Response.json(receipt), "redirected", { value: true }),
    ...[null, [], {}, "ok"].map(body => () => Response.json(body)),
    ...changes.map(change => () => Response.json({ ...receipt, ...change }))
  ]) {
    const ui = setup(reply);
    await ui.submitAppeal(send);
    intact(ui);
    assert.match(ui.result.textContent, /Submission not confirmed/);
    await ui.submitAppeal(send);
    assert.equal(ui.log.requests.length, 2);
    assert.equal(ui.log.requests[0], ui.log.requests[1]);
    assert.equal(ui.log.resets, 1);
    assert.equal(ui.log.rotations, 1);
    assert.equal(ui.log.history, 1);
  }
});

test("401/403, conflict and transport failure never clear a linked draft", async () => {
  for (const reply of [() => { throw new Error("timeout"); },
    ...[401, 403, 409, 503].map(status => () => Response.json({ error: "unavailable" }, { status }))]) {
    const ui = setup(reply);
    await ui.submitAppeal(send);
    intact(ui);
  }
});

test("a matching receipt does not wipe newer answers, selections, attachments or account context", async () => {
  for (const change of [
    ui => { ui.answerFields[0].input.value = "Later edits"; },
    ui => { ui.state.attachments.push({ id: player }); },
    ui => { ui.state.attachments[0].id = player; },
    ui => { ui.state.selected = { ...ui.state.selected, id: player }; },
    ui => { ui.state.session = { linkedPunishmentAppeals: true }; },
    ui => { ui.state.draftId = player; },
    ui => { ui.accountSelect.value = draft; }
  ]) {
    const ui = setup(() => Response.json(receipt));
    const pending = ui.submitAppeal(send);
    change(ui);
    await pending;
    assert.match(ui.result.textContent, /Submission not confirmed/);
    assert.equal(ui.log.resets + ui.log.rotations + ui.log.history, 0);
  }
});

test("valid linked success clears once and legacy success handling is unchanged", async () => {
  for (const linked of [true, false]) {
    const ui = setup(() => Response.json(linked ? receipt : { legacy: true }), linked);
    await ui.submitAppeal(send);
    assert.match(ui.result.textContent, /Appeal sent/);
    assert.equal(ui.log.resets, 1);
    assert.equal(ui.log.rotations, 1);
    assert.equal(ui.log.history, 1);
    assert.equal(ui.log.requests.length, 1);
  }
});
