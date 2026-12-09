import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const assets = new URL('../public/assets/market/', import.meta.url);
const manifestPath = 'minecraft/material-icon-manifest';

test('Market uses its dedicated log, chest, Heavy Core and Wither Skeleton Skull sprites', async () => {
  const browser = {window: {}};
  runInNewContext(await readFile(new URL(manifestPath + '.js', assets), 'utf8'), browser);
  const manifest = JSON.parse(await readFile(new URL(manifestPath + '.json', assets), 'utf8'));

  const textures = {
    POPLAR_LOG: 'block/poplar_log.png',
    ENDER_CHEST: 'generated/item/ender_chest.png',
    HEAVY_CORE: 'generated/item/heavy_core_gui.png',
    WITHER_SKELETON_SKULL: 'generated/item/wither_skeleton_skull_gui.png',
  };
  assert.equal(manifest.materials.POPLAR_LOG.resolution, manifest.materials.OAK_LOG.resolution);
  for (const [material, texture] of Object.entries(textures)) {
    const path = 'minecraft/vanilla/textures/' + texture;
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material]?.layers[0].src, path);
    assert.equal(manifest.materials[material]?.layers[0].src, path);
    const png = await readFile(new URL(path, assets));
    const size = texture.endsWith('_gui.png') ? 64 : 16;
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material].layers[0].rasterSize ?? 16, size);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('Every Java 26.x addition has an inventory icon and a public catalog entry', async () => {
  const browser = {window: {}};
  const catalogPath = 'minecraft/item-catalog';
  const read = name => readFile(new URL(name, assets), 'utf8');
  runInNewContext(await read(manifestPath + '.js'), browser);
  runInNewContext(await read(catalogPath + '.js'), browser);
  const manifest = JSON.parse(await read(manifestPath + '.json'));
  const catalog = JSON.parse(await read(catalogPath + '.json'));
  const source = JSON.parse(await read('minecraft/asset-source-manifest.json'));
  const { addedItemIds, clientVersion } = source.java26Inventory;
  for (const example of ['cinnabar', 'golden_dandelion', 'sulfur_cube_bucket', 'poplar_shelf',
    'yellow_concrete_slab', 'straw_bed', 'ice_crystal', 'snow_brick_wall', 'ice_ball']) {
    assert.ok(addedItemIds.includes(example), example + ' missing from the Java 26.x audit');
  }
  assert.equal(new Set(addedItemIds).size, 181);
  assert.equal(manifest.minecraftVersion, clientVersion);
  assert.equal(catalog.minecraftVersion, clientVersion);
  assert.equal(JSON.stringify(browser.window.ENTHUSIA_MINECRAFT_ITEM_CATALOG), JSON.stringify(catalog));
  assert.equal(JSON.stringify(browser.window.ENTHUSIA_MINECRAFT_ASSETS), JSON.stringify(manifest));
  const publishedItems = new Set(catalog.items.map(item => item.id));
  const provenance = new Map(source.files.map(file => [file.path, file]));
  for (const id of addedItemIds) {
    assert.ok(publishedItems.has('minecraft:' + id), id + ' missing from the public catalog');
    const layer = manifest.materials[id.toUpperCase()]?.layers[0];
    assert.ok(layer, id + ' is missing its Market icon');
    const png = await readFile(new URL(layer.src, assets));
    const size = id === 'poplar_log' ? 16 : 64;
    assert.equal(png.subarray(1, 4).toString(), 'PNG', id);
    assert.equal(png.readUInt32BE(16), size, id);
    assert.equal(png.readUInt32BE(20), size, id);
    if (id === 'poplar_log') continue;
    const file = provenance.get(layer.src.replace(/^minecraft\//, ''));
    assert.equal(file?.sourceVersion, clientVersion, id);
    assert.equal(file?.sha256, createHash('sha256').update(png).digest('hex'), id);
  }
});
