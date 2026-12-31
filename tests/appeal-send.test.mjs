import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { appealPlainText } from "../public/assets/appeal-markup.js";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8");
const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

test("Send appeal reveals a short previewed answer without posting", async () => {
  const input = {
    hidden: true, value: "**abc**", validity: {},
    setCustomValidity(message) { this.validationMessage = message; this.validity.valid = !message; },
    reportValidity() { this.reported = true; }
  };
  const field = { count: {}, input, minimum: 5, preview: { hidden: false }, root: { querySelector: () => ({}) } };
  const ui = {
    state: { draftId: "draft", submitting: false, uploading: false, selected: { appealable: true } }, cooldownDraft: null,
    submitButton: {}, result: {}, answerFields: [field], appealPlainText
  };
  vm.runInNewContext(section("function validateAnswer", "function selectedLines")
    + section("function togglePreview", "function formatDate")
    + section("async function submitAppeal", "for (const control of [accountSelect"), ui);
  ui.updateSubmitState();
  assert.equal(ui.submitButton.disabled, false);
  field.preview.hidden = true;
  ui.updateAnswer(field);
  assert.match(field.count.textContent, /3 of 5/);
  field.preview.hidden = false;
  await ui.submitAppeal({ preventDefault() {} });
  assert.equal(input.hidden, false);
  assert.ok(input.reported);
  assert.match(ui.result.textContent, /5 characters/);
  ui.state.uploading = true;
  ui.updateSubmitState();
  assert.equal(ui.submitButton.disabled, true);
});
