import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, '.cache', '11-NW-14C');
const OUT_DIR = path.join(__dirname, '.cache', 'hk-mongkok-pack');

await fs.mkdir(OUT_DIR, { recursive: true });
await MeshoptDecoder.ready;

function stripTexturesFromGlb(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error('Not a valid GLB');
  const jsonLen = buf.readUInt32LE(12);
  const jsonChunk = buf.subarray(20, 20 + jsonLen);
  const binHeaderStart = 20 + jsonLen;
  const json = JSON.parse(jsonChunk.toString('utf8'));

  delete json.images;
  delete json.textures;
  delete json.samplers;
  delete json.materials;
  if (json.extensionsUsed) {
    json.extensionsUsed = json.extensionsUsed.filter((e) => e !== 'KHR_texture_basisu');
  }
  if (json.extensionsRequired) {
    json.extensionsRequired = json.extensionsRequired.filter((e) => e !== 'KHR_texture_basisu');
  }
  if (json.meshes) {
    for (const mesh of json.meshes) {
      for (const prim of mesh.primitives || []) {
        delete prim.material;
        if (prim.attributes) {
          delete prim.attributes.TEXCOORD_0;
          delete prim.attributes.TEXCOORD_1;
        }
      }
    }
  }

  let newJson = Buffer.from(JSON.stringify(json), 'utf8');
  const pad = (4 - (newJson.length % 4)) % 4;
  if (pad > 0) newJson = Buffer.concat([newJson, Buffer.alloc(pad, 0x20)]);

  const binPart = binHeaderStart < buf.length ? buf.subarray(binHeaderStart) : Buffer.alloc(0);
  const totalLen = 12 + 8 + newJson.length + binPart.length;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(newJson.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  newJson.copy(out, 20);
  if (binPart.length > 0) binPart.copy(out, 20 + newJson.length);
  return new Uint8Array(out);
}

const tileset = JSON.parse(await fs.readFile(path.join(CACHE_DIR, 'tileset.json'), 'utf8'));
const uris = tileset.root.children
  .map((c) => c.content?.uri)
  .filter((u) => typeof u === 'string' && u.endsWith('.glb'));

console.log(`Unpacking ${uris.length} HK Mong Kok buildings...`);

const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const rawBuildings = [];
let minX = Infinity, maxX = -Infinity;
let minY = Infinity, maxY = -Infinity;
let minZ = Infinity, maxZ = -Infinity;
let parseErrors = 0;

for (let i = 0; i < uris.length; i++) {
  const uri = uris[i];
  const filePath = path.join(CACHE_DIR, uri);
  let raw;
  try {
    raw = await fs.readFile(filePath);
  } catch {
    continue;
  }
  try {
    const cleaned = stripTexturesFromGlb(raw);
    const doc = await io.readBinary(cleaned);
    const root = doc.getRoot();
    const pts = [];
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const mat4 = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const indices = prim.getIndices();
        const vCount = indices ? indices.getCount() : pos.getCount();
        for (let k = 0; k < vCount; k++) {
          const vi = indices ? indices.getScalar(k) : k;
          const vx = pos.getElement(vi, [0, 0, 0]);
          const wx = mat4[0] * vx[0] + mat4[4] * vx[1] + mat4[8] * vx[2] + mat4[12];
          const wy = mat4[1] * vx[0] + mat4[5] * vx[1] + mat4[9] * vx[2] + mat4[13];
          const wz = mat4[2] * vx[0] + mat4[6] * vx[1] + mat4[10] * vx[2] + mat4[14];
          // Z-up (east, north, up) -> Three.js Y-up (east, up, south)
          const tx = wx, ty = wz, tz = -wy;
          pts.push(tx, ty, tz);
          if (tx < minX) minX = tx; if (tx > maxX) maxX = tx;
          if (ty < minY) minY = ty; if (ty > maxY) maxY = ty;
          if (tz < minZ) minZ = tz; if (tz > maxZ) maxZ = tz;
        }
      }
    }
    if (pts.length >= 9) {
      rawBuildings.push({ id: uri.replace(/\.glb$/i, ''), pts });
    }
  } catch (e) {
    parseErrors++;
    if (parseErrors <= 3) console.error(`Parse error on ${uri}:`, e.message);
  }
}

const cx = (minX + maxX) / 2;
const cz = (minZ + maxZ) / 2;
const groundOffsetY = Math.max(minY, 4.35);

let totalFloats = 0;
for (const b of rawBuildings) totalFloats += b.pts.length;

const binArr = new Float32Array(totalFloats);
const manifestBuildings = [];
let floatOffset = 0;

for (const b of rawBuildings) {
  let bMinX = Infinity, bMaxX = -Infinity;
  let bMinY = Infinity, bMaxY = -Infinity;
  let bMinZ = Infinity, bMaxZ = -Infinity;

  for (let i = 0; i < b.pts.length; i += 3) {
    const x = b.pts[i] - cx;
    const y = b.pts[i + 1] - groundOffsetY;
    const z = b.pts[i + 2] - cz;
    binArr[floatOffset + i] = x;
    binArr[floatOffset + i + 1] = y;
    binArr[floatOffset + i + 2] = z;
    if (x < bMinX) bMinX = x; if (x > bMaxX) bMaxX = x;
    if (y < bMinY) bMinY = y; if (y > bMaxY) bMaxY = y;
    if (z < bMinZ) bMinZ = z; if (z > bMaxZ) bMaxZ = z;
  }

  const vertCount = b.pts.length / 3;
  const ax = (bMinX + bMaxX) / 2;
  const az = (bMinZ + bMaxZ) / 2;
  const spanX = Math.max(0.5, bMaxX - bMinX);
  const spanZ = Math.max(0.5, bMaxZ - bMinZ);
  const height = Math.max(0, bMaxY - Math.max(0, bMinY));

  manifestBuildings.push({
    id: b.id,
    anchor: [Number(ax.toFixed(3)), 0, Number(az.toFixed(3))],
    bbox: [
      Number(bMinX.toFixed(3)), Number(bMinY.toFixed(3)), Number(bMinZ.toFixed(3)),
      Number(bMaxX.toFixed(3)), Number(bMaxY.toFixed(3)), Number(bMaxZ.toFixed(3)),
    ],
    area: Number((spanX * spanZ * 0.72).toFixed(1)),
    height: Number(height.toFixed(2)),
    vertOffset: floatOffset / 3,
    vertCount,
  });

  floatOffset += b.pts.length;
}

const manifest = {
  regionId: 'cn-hk-mongkok',
  source: 'Hong Kong Lands Department 3D Spatial Data (11-NW-14C)',
  origin: tileset.asset.extras.origin,
  centerOffset: { cx, cz, groundOffsetY },
  bounds: {
    minX: Number((minX - cx).toFixed(2)),
    maxX: Number((maxX - cx).toFixed(2)),
    minY: Number((minY - groundOffsetY).toFixed(2)),
    maxY: Number((maxY - groundOffsetY).toFixed(2)),
    minZ: Number((minZ - cz).toFixed(2)),
    maxZ: Number((maxZ - cz).toFixed(2)),
  },
  buildingCount: manifestBuildings.length,
  totalVerts: totalFloats / 3,
  totalTris: totalFloats / 9,
  buildings: manifestBuildings,
};

await fs.writeFile(path.join(OUT_DIR, 'raw.bin'), Buffer.from(binArr.buffer));
await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

console.log(
  `DONE! Exported ${manifest.buildingCount} buildings (${Math.round(manifest.totalTris)} tris, ${(binArr.byteLength / 1024 / 1024).toFixed(2)} MB) -> ${OUT_DIR}`
);
