import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const assets = new URL('../public/assets/market/', import.meta.url);
const manifestPath = 'minecraft/material-icon-manifest';

test('Market uses separate inventory sprites for Poplar Log, Ender Chest and Heavy Core', async () => {
  const browser = {window: {}};
  runInNewContext(await readFile(new URL(manifestPath + '.js', assets), 'utf8'), browser);
  const manifest = JSON.parse(await readFile(new URL(manifestPath + '.json', assets), 'utf8'));

  for (const material of ['POPLAR_LOG', 'ENDER_CHEST', 'HEAVY_CORE']) {
    const path = 'minecraft/vanilla/textures/generated/item/' + material.toLowerCase() + '.png';
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material]?.layers[0].src, path);
    assert.equal(manifest.materials[material]?.layers[0].src, path);
    const png = await readFile(new URL(path, assets));
    assert.equal(png.readUInt32BE(16), 16);
    assert.equal(png.readUInt32BE(20), 16);
  }
});
