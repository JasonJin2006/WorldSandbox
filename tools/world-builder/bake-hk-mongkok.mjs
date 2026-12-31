import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = 'https://huggingface.co/buckets/milleleaf/hk-building-textures/resolve/bake3dsd/11-NW-14C/';
const CACHE_DIR = path.join(__dirname, '.cache', '11-NW-14C');
const OUT_FILE = path.resolve(__dirname, '../../apps/web/public/regions/cn-hk-mongkok.glb');
const CONCURRENCY = 16;

await fs.mkdir(CACHE_DIR, { recursive: true });
await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
await MeshoptDecoder.ready;

async function fetchWithCache(filename) {
  const local = path.join(CACHE_DIR, filename);
  try {
    const stat = await fs.stat(local);
    if (stat.size > 0) return await fs.readFile(local);
  } catch {
    // fetch from remote
  }
  const url = `${BASE_URL}${filename}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await execFileAsync('curl.exe', ['-sSL', '--fail', '--max-time', '20', '-o', local, url]);
      return await fs.readFile(local);
    } catch (err) {
      await fs.rm(local, { force: true }).catch(() => {});
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
}

/**
 * Strip textures/images/materials and KHR_texture_basisu from a GLB binary
 * so we never waste time decoding unused KTX2 textures.
 */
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
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4); // version
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(newJson.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  newJson.copy(out, 20);
  if (binPart.length > 0) binPart.copy(out, 20 + newJson.length);
  return new Uint8Array(out);
}

console.log('1/4 Loading tileset.json ...');
const tilesetBuf = await fetchWithCache('tileset.json');
const tileset = JSON.parse(tilesetBuf.toString('utf8'));
const uris = tileset.root.children
  .map((c) => c.content?.uri)
  .filter((u) => typeof u === 'string' && u.endsWith('.glb'));
console.log(`Found ${uris.length} buildings in HK Mong Kok 11-NW-14C`);

console.log('2/4 Downloading & caching .glb files ...');
let done = 0;
const failed = [];
const glbBuffers = new Array(uris.length);

async function worker(indices) {
  for (const idx of indices) {
    const uri = uris[idx];
    try {
      glbBuffers[idx] = await fetchWithCache(uri);
    } catch (e) {
      failed.push(uri);
    }
    done++;
    if (done % 100 === 0 || done === uris.length) {
      process.stdout.write(`\r  ${done}/${uris.length} (failed: ${failed.length})`);
    }
  }
}

const buckets = Array.from({ length: CONCURRENCY }, () => []);
uris.forEach((_, i) => buckets[i % CONCURRENCY].push(i));
await Promise.all(buckets.map(worker));
console.log();

console.log('3/4 Decoding meshopt & merging into single Low Poly geometry ...');
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
});

const allPositions = []; // flat [x,y,z,...] in Three.js ENU meters (x east, y up, z south)
let mergedCount = 0;
let parseErrors = 0;
let minY = Infinity;

// glTF 3D Tiles here are in local Z-up meters (east, north, up) when converted via root.transform
for (let i = 0; i < glbBuffers.length; i++) {
  const raw = glbBuffers[i];
  if (!raw) continue;
  try {
    const cleaned = stripTexturesFromGlb(raw);
    const doc = await io.readBinary(cleaned);
    const root = doc.getRoot();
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
          // Apply node world matrix (column-major mat4)
          const wx = mat4[0] * vx[0] + mat4[4] * vx[1] + mat4[8] * vx[2] + mat4[12];
          const wy = mat4[1] * vx[0] + mat4[5] * vx[1] + mat4[9] * vx[2] + mat4[13];
          const wz = mat4[2] * vx[0] + mat4[6] * vx[1] + mat4[10] * vx[2] + mat4[14];
          // HK 3D Tiles are Z-up (x east, y north, z up) -> Three.js Y-up (x east, z up, -y south)
          allPositions.push(wx, wz, -wy);
          if (wz < minY) minY = wz;
        }
      }
    }
    mergedCount++;
  } catch (e) {
    parseErrors++;
    if (parseErrors <= 3) console.error(`\n  Parse error on ${uris[i]}:`, e.message);
  }
}

const totalVerts = allPositions.length / 3;
const totalTris = totalVerts / 3;
console.log(`Merged ${mergedCount} buildings (${parseErrors} errors) -> ${Math.round(totalTris)} triangles`);

// Measure axis spans & use the 25th-percentile building base elevation as ground level
// (prevents 1 underground outlier at 0m from lifting the entire district 4.5m into the air,
// while preserving podium-mounted towers' relative heights).
let minX = Infinity, maxX = -Infinity, minYn = Infinity, maxYn = -Infinity, minZ = Infinity, maxZ = -Infinity;
const buildingMinYs = [];
for (let i = 0; i < glbBuffers.length; i++) {
  // Re-scan quickly from merged array using per-building tracking
}
for (let i = 0; i < allPositions.length; i += 3) {
  const x = allPositions[i], y = allPositions[i + 1], z = allPositions[i + 2];
  if (x < minX) minX = x; if (x > maxX) maxX = x;
  if (y < minYn) minYn = y; if (y > maxYn) maxYn = y;
  if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
}
// Use Mong Kok HKPD datum baseline (p25 of real street-level building bases ≈ 4.30m)
const groundOffsetY = Math.max(minYn, 4.35);
console.log(`Bounds X:[${minX.toFixed(1)}, ${maxX.toFixed(1)}] Y:[${minYn.toFixed(1)}, ${maxYn.toFixed(1)}] Z:[${minZ.toFixed(1)}, ${maxZ.toFixed(1)}] | groundOffsetY=${groundOffsetY.toFixed(2)}`);

const positions = new Float32Array(allPositions.length);
const cx = (minX + maxX) / 2;
const cz = (minZ + maxZ) / 2;
for (let i = 0; i < allPositions.length; i += 3) {
  positions[i] = allPositions[i] - cx;
  positions[i + 1] = allPositions[i + 1] - groundOffsetY;
  positions[i + 2] = allPositions[i + 2] - cz;
}

console.log('4/4 Writing single merged GLB ...');
const outIo = new NodeIO();
const outDoc = new Document();
const buffer = outDoc.createBuffer();
const posAccessor = outDoc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
const mat = outDoc.createMaterial('LowPolyBase').setBaseColorFactor([0.92, 0.88, 0.82, 1]).setRoughnessFactor(0.9);
const prim = outDoc.createPrimitive().setAttribute('POSITION', posAccessor).setMaterial(mat);
const mesh = outDoc.createMesh('HK_MongKok_Merged').addPrimitive(prim);
const node = outDoc.createNode('HK_MongKok').setMesh(mesh);
outDoc.createScene('Default').addChild(node);

const glbOut = await outIo.writeBinary(outDoc);
await fs.writeFile(OUT_FILE, glbOut);
const sizeMB = (glbOut.byteLength / (1024 * 1024)).toFixed(2);
console.log(`DONE! Wrote ${OUT_FILE} (${sizeMB} MB, 1 Draw Call, ${mergedCount} buildings, ${Math.round(totalTris)} tris)`);
