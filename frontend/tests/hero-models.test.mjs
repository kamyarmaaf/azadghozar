import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import validator from 'gltf-validator';
const root = new URL('../', import.meta.url), manifest = JSON.parse(await readFile(new URL('src/lib/hero-model-assets.json', root), 'utf8'));
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const faces = document => document.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((count, primitive) => count + primitive.getIndices().getCount() / 3, 0), 0);
function paint(document) { return document.getRoot().listMaterials().map(material => ({ name: material.getName(), color: material.getBaseColorFactor(), metal: material.getMetallicFactor(), roughness: material.getRoughnessFactor(), emissive: material.getEmissiveFactor(), alpha: material.getAlphaMode() })); }
test('hero model budget excludes originals and keeps only four versioned public GLBs', async () => {
  assert.deepEqual(Object.keys(manifest), ['mercedes', 'bentley', 'rolls', 'porsche']);
  const files = (await readdir(new URL('public/images/hero-light-3d/models/', root))).filter(name => name.endsWith('.glb'));
  assert.equal(files.length, 4); assert(files.every(name => !name.endsWith('-hq.glb')));
  const total = Object.values(manifest).reduce((sum, model) => sum + model.bytes, 0), original = Object.values(manifest).reduce((sum, model) => sum + model.originalBytes, 0);
  assert(total < 12_000_000 && total < original * .33, 'Hero transfer budget must stay at least 67% below the original models.');
});
for (const [name, model] of Object.entries(manifest)) test(`${name}: compressed geometry decodes, validates and retains paint, bounds and texture budget`, async () => {
  assert.match(model.path, new RegExp(`/models/${name}-[0-9a-f]{12}\\.glb$`));
  const bytes = await readFile(new URL('public' + model.path, root)), source = await readFile(new URL(`source-assets/hero-models/${name}-hq.glb`, root));
  assert.equal(bytes.length, model.bytes); assert.equal(source.length, model.originalBytes); assert(bytes.length < 3_500_000);
  assert(model.path.includes(createHash('sha256').update(bytes).digest('hex').slice(0, 12)));
  const document = await io.readBinary(bytes), original = await io.readBinary(source);
  assert.deepEqual(paint(document), paint(original));
  assert.equal(faces(document), model.triangles); assert(faces(document) < faces(original) * .7);
  const a = getBounds(original.getRoot().listScenes()[0]), b = getBounds(document.getRoot().listScenes()[0]), extent = Math.max(...a.max.map((value, i) => value - a.min[i]));
  assert([...a.min, ...a.max].every((value, i) => Math.abs(value - [...b.min, ...b.max][i]) < extent * .003));
  for (const texture of document.getRoot().listTextures()) { assert.equal(texture.getMimeType(), 'image/webp'); assert(Math.max(...texture.getSize()) <= 2048); }
  assert.equal((await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 100 })).issues.numErrors, 0);
});
