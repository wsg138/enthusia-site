import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const asset = name => readFile(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const capabilities = (await asset('staff-capabilities.js')).replace(/^export /gm, '');
const navigation = (await asset('staff-navigation.js')).replace(/^import .*;$/gm, '');
const settle = () => new Promise(resolve => setImmediate(resolve));
const granted = () => Response.json({ appeals:true });

function fixture(reviewer, signedIn=true) {
  const calls = [], listeners = {}, links = [];
  const shortcut = () => links.find(link => 'reviewAppeals' in link.dataset);
  const actions = { querySelector:shortcut, prepend:link => links.unshift(link) };
  let controls = signedIn ? actions : null;
  const account = { querySelector:selector => selector === '.account-session-actions' ? controls : shortcut() };
  const template = {
    content:{ firstElementChild:{ cloneNode:() => ({
      dataset:{}, matches:selector => selector === '[data-staff-link]',
      remove() { template.nextElementSibling = null; }
    }) } },
    after(link) { this.nextElementSibling = link; }
  };
  const document = {
    querySelector:selector => selector === '#account-session' ? account : template,
    createElement:tag => ({ tag, dataset:{}, remove() { links.splice(links.indexOf(this), 1); } })
  };
  const window = { addEventListener(name, fn) { listeners[name] = fn; } };
  async function fetch(path, options) {
    calls.push({path, options});
    return path === '/api/reviewer/session' ? reviewer() : Response.json({});
  }
  vm.runInNewContext(capabilities + '\n' + navigation, { document, window, fetch });
  return {
    links, calls, template,
    render() { controls = actions; listeners['enthusia:account-rendered']?.(); },
    restore() { listeners.pageshow({ persisted:true }); }
  };
}

test('Account shows the queue shortcut only after signed-in controls and review permission are both ready', async () => {
  const page = fixture(granted, false);
  await settle();
  assert.equal(page.links.length, 0);
  assert.ok(page.template.nextElementSibling);
  page.render();
  page.render();
  await settle();
  assert.equal(page.links.length, 1);
  const [link] = page.links;
  assert.equal(link.tag, 'a');
  assert.equal(link.textContent, 'Review appeals');
  assert.equal(link.href, '/reviewer/appeals.html');
  assert.deepEqual(page.calls.map(call => call.path), [
    '/api/reviewer/session', '/api/community/admin/session', '/api/gallery/session'
  ]);
  assert.equal(page.calls[0].options.credentials, 'same-origin');
  assert.equal(page.calls[0].options.cache, 'no-store');
});

test('other staff tools, non-boolean grants, denials and outages never grant the queue shortcut', async () => {
  for (const reviewer of [
    () => Response.json({ appeals:false, competitions:true }),
    () => Response.json({ appeals:'true' }),
    ...[401, 403, 503].map(status => () => Response.json({ appeals:true }, { status })),
    () => { throw new Error('offline'); }
  ]) {
    const page = fixture(reviewer);
    await settle();
    assert.equal(page.links.length, 0);
  }
  const competitions = fixture(() => Response.json({ competitions:true }));
  await settle();
  assert.ok(competitions.template.nextElementSibling);
});

test('a restored page hides the old link immediately and ignores late grants', async () => {
  let finish;
  const delayed = new Promise(resolve => { finish = resolve; });
  const replies = [granted(), delayed, Response.json({ appeals:false })];
  const page = fixture(() => replies.shift());
  await settle();
  assert.equal(page.links.length, 1);
  page.restore();
  page.render();
  assert.equal(page.links.length, 0);
  page.restore();
  await settle();
  finish(granted());
  await settle();
  assert.equal(page.links.length, 0);
  assert.equal(page.template.nextElementSibling, null);
});
