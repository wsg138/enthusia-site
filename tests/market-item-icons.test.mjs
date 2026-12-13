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
    POPLAR_LOG: 'generated/inventory/poplar_log.png',
    ENDER_CHEST: 'generated/inventory/ender_chest.png',
    HEAVY_CORE: 'generated/inventory/heavy_core.png',
    WITHER_SKELETON_SKULL: 'generated/item/wither_skeleton_skull_gui.png',
  };
  assert.equal(manifest.materials.POPLAR_LOG.resolution, manifest.materials.OAK_LOG.resolution);
  for (const [material, texture] of Object.entries(textures)) {
    const path = 'minecraft/vanilla/textures/' + texture;
    assert.equal(browser.window.ENTHUSIA_MINECRAFT_ASSETS.materials[material]?.layers[0].src, path);
    assert.equal(manifest.materials[material]?.layers[0].src, path);
    const png = await readFile(new URL(path, assets));
    const size = 64;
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
    const size = 64;
    assert.equal(png.subarray(1, 4).toString(), 'PNG', id);
    assert.equal(png.readUInt32BE(16), size, id);
    assert.equal(png.readUInt32BE(20), size, id);
    const file = provenance.get(layer.src.replace(/^minecraft\//, ''));
    assert.equal(file?.sourceVersion, clientVersion, id);
    assert.equal(file?.sha256, createHash('sha256').update(png).digest('hex'), id);
  }
});

test('Every catalog material has a square inventory sprite without placeholder substitutions', async () => {
  const manifest = JSON.parse(await readFile(new URL(manifestPath + '.json', assets), 'utf8'));
  const catalog = JSON.parse(await readFile(new URL('minecraft/item-catalog.json', assets), 'utf8'));
  for (const item of catalog.items) {
    const key = item.id.replace(/^minecraft:/, '').toUpperCase();
    const definition = manifest.materials[key];
    assert.ok(definition?.layers.length, key);
    for (const layer of definition.layers) {
      if (key !== 'PAPER') assert.doesNotMatch(layer.src, /\/paper\.png$/, key);
      if (key !== 'BARRIER') assert.doesNotMatch(layer.src, /\/barrier\.png$/, key);
      if (key.endsWith('_BED') || key.endsWith('_BANNER')) assert.doesNotMatch(layer.src, /_wool\.png$/, key);
      const png = await readFile(new URL(layer.src, assets));
      assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), key);
    }
  }
});

test('Price tracker canvases fit the slot outside the shop CSS scope', async () => {
  const css = await readFile(new URL('exact-insights.css', assets), 'utf8');
  const rule = css.split('.mi-item-slot .item-raster')[1]?.split('}')[0] || '';
  for (const property of ['width:100%', 'height:100%', 'image-rendering:pixelated']) {
    assert.ok(rule.replaceAll(' ', '').includes(property), property);
  }
});
