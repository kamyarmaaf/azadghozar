import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
const directory = resolve(process.argv[2] || 'public/images/hero-light-3d/models');
for (const name of await readdir(directory)) {
  if (!name.endsWith('.glb')) continue;
  const bytes = await readFile(resolve(directory, name)), length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + length)), binaryStart = 28 + length;
  const images = [];
  for (const [index, image] of (json.images || []).entries()) {
    const view = json.bufferViews[image.bufferView];
    const metadata = await sharp(bytes.subarray(binaryStart + (view.byteOffset || 0), binaryStart + (view.byteOffset || 0) + view.byteLength)).metadata();
    images.push({ index, bytes: view.byteLength, width: metadata.width, height: metadata.height, alpha: metadata.hasAlpha });
  }
  console.log(JSON.stringify({ name, bytes: bytes.length, extensions: json.extensionsUsed, triangles: json.meshes.reduce((total, mesh) => total + mesh.primitives.reduce((sum, primitive) => sum + (json.accessors[primitive.indices]?.count || 0) / 3, 0), 0), images }));
}
