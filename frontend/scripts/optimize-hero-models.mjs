// Offline asset processing only. Originals live outside public/ and are never overwritten.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { compressTexture, dedup, dequantize, getBounds, listTextureSlots, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import validator from 'gltf-validator';

// Functions also loads ndarray-pixels' Sharp. Share that exact native instance on Windows.
const functionRequire = createRequire(import.meta.resolve('@gltf-transform/functions'));
const sharp = createRequire(functionRequire.resolve('ndarray-pixels'))('sharp');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; }
const source = resolve(root, option('--source', 'source-assets/hero-models'));
const publish = args.includes('--publish');
const output = resolve(root, publish ? 'public/images/hero-light-3d/models' : option('--output', 'artifacts/hero-models/candidate'));
assert(output.startsWith(root + '\\') || output.startsWith(root + '/'), 'Output must stay inside the frontend workspace.');
assert.notEqual(output, source, 'Source models must never be overwritten.');
const ratio = Number(option('--ratio', '.5')), error = Number(option('--error', '.0005'));
assert(ratio > 0 && ratio <= 1 && error > 0 && error <= .002, 'Use a conservative valid geometry budget.');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
await mkdir(output, { recursive: true }); await mkdir(join(root, 'artifacts/hero-models'), { recursive: true });
const report = [], manifest = {};
function triangles(document) { return document.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((total, primitive) => total + (primitive.getIndices()?.getCount() || primitive.getAttribute('POSITION')?.getCount() || 0) / 3, 0), 0); }
for (const name of ['mercedes', 'bentley', 'rolls', 'porsche']) {
  const path = join(source, `${name}-hq.glb`), original = await readFile(path), document = await io.read(path);
  const scene = document.getRoot().listScenes()[0], beforeBounds = getBounds(scene), beforeTriangles = triangles(document);
  const materials = document.getRoot().listMaterials().map(material => material.getName());
  const textures = document.getRoot().listTextures().map(texture => ({ name: texture.getName(), bytes: texture.getImage()?.byteLength || 0, size: texture.getSize(), slots: listTextureSlots(texture) }));
  await document.transform(
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.BUFFER], keepSolidTextures: true, keepAttributes: false, keepLeaves: true }),
    dequantize(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error, lockBorder: true }),
  );
  for (const texture of document.getRoot().listTextures()) {
    const normal = listTextureSlots(texture).some(slot => /normal/i.test(slot));
    await compressTexture(texture, { encoder: sharp, targetFormat: 'webp', resize: normal ? [2048, 2048] : [1024, 1024], lossless: normal, quality: 88, effort: 80 });
  }
  if (document.getRoot().listTextures().some(texture => texture.getMimeType() === 'image/webp')) document.createExtension(EXTTextureWebP).setRequired(true);
  await document.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE, PropertyType.BUFFER], keepSolidTextures: true, keepAttributes: true, keepLeaves: true }),
    meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, cleanup: false }),
    // Quantization creates replacement accessors; discard their unused originals without merging materials.
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE, PropertyType.BUFFER], keepSolidTextures: true, keepAttributes: true, keepLeaves: true }),
  );
  assert.deepEqual(document.getRoot().listMaterials().map(material => material.getName()), materials, 'Material names used by paint styling must be retained.');
  const binary = await io.writeBinary(document), digest = createHash('sha256').update(binary).digest('hex').slice(0, 12);
  const filename = `${name}-${digest}.glb`, destination = join(output, filename);
  const check = await io.readBinary(binary), afterBounds = getBounds(check.getRoot().listScenes()[0]);
  const extent = Math.max(...beforeBounds.max.map((value, i) => value - beforeBounds.min[i]));
  assert([...beforeBounds.min, ...beforeBounds.max].every((value, i) => Math.abs(value - [...afterBounds.min, ...afterBounds.max][i]) < extent * .003), 'The visible model bounds must be preserved.');
  console.log(`candidate ${name}: ${original.length} -> ${binary.length} bytes; ${beforeTriangles} -> ${triangles(check)} triangles`);
  assert(binary.length < original.length, 'Optimization must reduce each model.');
  const validation = await validator.validateBytes(binary, { uri: filename, maxIssues: 100 });
  assert.equal(validation.issues.numErrors, 0, JSON.stringify(validation.issues.messages));
  await writeFile(destination, binary);
  const entry = { name, filename, originalBytes: original.length, bytes: binary.length, beforeTriangles, triangles: triangles(check), beforeBounds, afterBounds, textures, validation: validation.issues };
  report.push(entry);
  manifest[name] = { path: `/images/hero-light-3d/models/${filename}`, bytes: binary.length, originalBytes: original.length, triangles: entry.triangles };
  console.log(`${name}: ${(original.length / 1e6).toFixed(2)} MB -> ${(binary.length / 1e6).toFixed(2)} MB; ${beforeTriangles} -> ${entry.triangles} triangles`);
}
await writeFile(join(root, 'artifacts/hero-models/report.json'), JSON.stringify({ ratio, error, report }, null, 2));
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (publish) {
  await writeFile(join(root, 'src/lib/hero-model-assets.json'), JSON.stringify(manifest, null, 2) + '\n');
  // Keep the CC BY-SA model download valid when the generated filename changes.
  const creditsPath = join(root, 'public/images/hero-light-3d/credits.html');
  const credits = await readFile(creditsPath, 'utf8');
  const downloadLink = /href="(?:\/images\/hero-light-3d\/)?models\/porsche-(?:hq|[0-9a-f]{12})\.glb"/;
  assert(downloadLink.test(credits), 'Porsche attribution download link is missing.');
  await writeFile(creditsPath, credits.replace(downloadLink, `href="${manifest.porsche.path}"`));
}
