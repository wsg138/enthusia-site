import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = 'dist/client';
const pages = readdirSync(root, { recursive: true }).filter(file => file.endsWith('.html'));
assert.ok(pages.includes('index.html'), 'Build the site first');
const missing = pages.filter(file => {
  const html = readFileSync(join(root, file), 'utf8');
  const tag = html.match(/<html\b[^>]*>/i)?.[0] ?? '';
  return !/\slang=["']?[a-z]/i.test(tag);
});
assert.deepEqual(missing, [], 'Missing document language');
assert.equal(existsSync(join(root, 'celestial-test.html')), false, 'Private motion test in public build');
console.log(`Verified document language on ${pages.length} pages and excluded the private motion test.`);
