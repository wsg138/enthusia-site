import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { onRequestGet } from '../functions/news/[slug].js';

const template = await readFile(new URL('../public/news.html', import.meta.url), 'utf8');
const image = '/api/community/news-media/' + 'a'.repeat(32);
async function article(post) {
  const request = new Request('https://example.test/news/winterfell');
  const env = {
    ASSETS: { fetch: () => new Response(template) },
    COMMUNITY_DB: { prepare: () => ({ bind: () => ({ first: () => post && { payload: JSON.stringify(post) } }) }) }
  };
  return onRequestGet({ params: { slug: 'winterfell' }, request, env });
}

test('published News replaces the real index with the article, cover and working reader', async () => {
  const response = await article({ title: 'Snow & ice', body: 'Hold the hill.', category: 'Event', image });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes('class="release-body md">Hold the hill.</div>'));
  assert.ok(html.includes('src="' + image + '" alt="Cover for Snow &amp; ice"'));
  assert.match(html, /src="\/assets\/news-article\.js/);
  assert.doesNotMatch(html, /news-row-template|pickKAll|exact-news\.js/);
});

test('unpublished news shows the missing post view without inert filters', async () => {
  const response = await article(null);
  assert.equal(response.status, 404);
  const html = await response.text();
  assert.match(html, /<h1>Post not found<\/h1>/);
  assert.doesNotMatch(html, /news-row-template|pickKAll/);
});
