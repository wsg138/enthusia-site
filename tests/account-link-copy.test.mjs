import assert from "node:assert/strict";
import test from "node:test";
import { bindLinkCommand } from "../public/assets/account-link-copy.js";

const code = "/enthusiastaff:link ABCDEF2345";
function fixture(clipboard) {
  let click;
  const text = {}, label = {}, feedback = {};
  const button = {
    querySelector: (selector) => selector === "code" ? text : label,
    addEventListener: (event, handler) => { if (event === "click") click = handler; },
  };
  const control = bindLinkCommand(button, feedback, clipboard);
  return { control, button, text, label, feedback, click: () => click() };
}

test("click copies the whole command, and clearing it disables the control", async () => {
  const copied = [];
  const f = fixture({ writeText: async value => copied.push(value) });
  assert.equal(f.button.hidden, true);
  await f.click();
  f.control.setCommand(code);
  assert.equal(f.button.disabled, false);
  assert.equal(f.text.textContent, code);
  await f.click();
  assert.deepEqual(copied, [code]);
  assert.equal(f.label.textContent, "Copied");
  assert.match(f.feedback.textContent, /paste it in minecraft/i);
  f.control.setCommand("");
  await f.click();
  assert.deepEqual(copied, [code]);
  assert.equal(f.text.textContent, "");
});

test("clipboard denial leaves the full command visible and a manual fallback", async () => {
  const f = fixture({ writeText: async () => { throw new Error("denied"); } });
  f.control.setCommand(code);
  await f.click();
  assert.equal(f.button.hidden, false);
  assert.equal(f.text.textContent, code);
  assert.match(f.feedback.textContent, /copy the full command/i);
});

test("late clipboard completion does not reveal success for a cleared code", async () => {
  let finish;
  const f = fixture({ writeText: () => new Promise(resolve => { finish = resolve; }) });
  f.control.setCommand(code);
  const clicking = f.click();
  f.control.setCommand("");
  finish();
  await clicking;
  assert.equal(f.button.hidden, true);
  assert.equal(f.feedback.textContent, "");
});
