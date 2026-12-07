import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const assets = new URL('../public/assets/market/', import.meta.url);
const manifestPath = 'minecraft/material-icon-manifest';

test('Market uses matching log textures and dedicated Ender Chest and Heavy Core sprites', async () => {
  const browser = {window: {}};
  runInNewContext(await readFile(new URL(manifestPath + '.js', assets), 'utf8'), browser);
  const manifest = JSON.parse(await readFile(new URL(manifestPath + '.json', assets), 'utf8'));

  const textures = {
    POPLAR_LOG: 'block/poplar_log.png',
    ENDER_CHEST: 'generated/item/ender_chest.png',
    HEAVY_CORE: 'generated/item/heavy_core_gui.png',
  };
  assert.equal(manifest.materials.POPLAR_LOG.resolution, manifest.materials.OAK_LOG.resolution);
  for (const [material, texture] of Object.entries(textures)) {
    const path = 'minecraft/vanilla/textures/' + texture;
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material]?.layers[0].src, path);
    assert.equal(manifest.materials[material]?.layers[0].src, path);
    const png = await readFile(new URL(path, assets));
    const size = material === 'HEAVY_CORE' ? 64 : 16;
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material].layers[0].rasterSize ?? 16, size);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
