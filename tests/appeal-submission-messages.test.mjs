import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/assets/appeals.js", import.meta.url), "utf8");
const start = source.indexOf("const unconfirmedSubmission");
const end = source.indexOf("async function submitAppeal");
const { submissionMessage } = vm.runInNewContext(source.slice(start, end) + "\n({ submissionMessage })");

test("uncertain and conflicting submissions should not claim success or direct a refresh", () => {
  for (const [error, status] of [["appeal_service_unavailable", 503], ["appeal_draft_conflict", 409]]) {
    const copy = submissionMessage({ error }, status);
    assert.match(copy, /Your appeals/);
    assert.match(copy, /retry/i);
    assert.doesNotMatch(copy, /refresh|already sent/i);
  }
  assert.match(submissionMessage({}, 503), /not confirmed/i);
  assert.match(submissionMessage({ error: "appeal_draft_conflict" }, 409), /original punishment, answers and files/i);
});

test("authoritative cooldown and ineligible responses keep their own instructions", () => {
  assert.match(submissionMessage({ error: { code: "APPEAL_COOLDOWN" } }, 409), /14 days/);
  assert.match(submissionMessage({ error: { code: "PUNISHMENT_NOT_APPEALABLE" } }, 409), /no longer available/);
});
