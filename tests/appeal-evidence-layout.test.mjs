import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = relative => readFileSync(new URL('../public/' + relative, import.meta.url), 'utf8');

test('reviewer routes load evidence sizing from their actual theme stylesheet', () => {
  for (const route of ['reviewer/appeals.html', 'preview/reviewer/appeals.html']) {
    assert.match(read(route), /href="(?:\.\.\/)+assets\/exact-workflows\.css\?v=appeal-evidence-fit"/);
  }
  const css = read('assets/exact-workflows.css');
  assert.match(css, /\.reviewer-evidence-list\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.reviewer-evidence-preview img\{[^}]*max-inline-size:100%[^}]*max-block-size:[^}]*object-fit:contain/);
  assert.match(css, /\.reviewer-evidence-item>div\{[^}]*overflow-wrap:anywhere/);
});

test('long attachment links can wrap in both appeal history routes', () => {
  for (const route of ['appeal.html', 'preview/appeal.html']) {
    assert.match(read(route), /exact-workflows\.css\?v=appeal-evidence-fit/);
  }
  assert.match(read('assets/exact-workflows.css'), /\.appeal-original-evidence\{[^}]*overflow-wrap:anywhere/);
});
