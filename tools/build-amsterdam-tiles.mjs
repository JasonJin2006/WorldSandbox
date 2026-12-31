#!/usr/bin/env node
/**
 * Offline Amsterdam Curated District Tiling Tool (Phase 2)
 *
 * Splits the existing Amsterdam Blender-refined pack (apps/web/public/regions/nl-amsterdam/)
 * into independently loadable spatial tile chunks under apps/web/public/data/amsterdam-tiles/
 * WITHOUT modifying or deleting any original source files.
 *
 * Guarantees:
 * - All 114 buildings and exact NL.IMBAG.Pand.* IDs preserved (single-owner by anchor, zero duplicates/losses)
 * - Cross-tile boundary buildings keep intact geometry with expanded tile renderBbox
 * - Separate per-tile near (Blender refined), far (LoD 1.2 coarse), and orig22 (lazy LoD 2.2) binaries
 * - Full 3DBAG / BGT provenance, parts, anchors, colors, and GLB references preserved
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'apps', 'web', 'public', 'regions', 'nl-amsterdam');
const OUT_DIR = path.join(ROOT, 'apps', 'web', 'public', 'data', 'amsterdam-tiles');
const TILES_DIR = path.join(OUT_DIR, 'tiles');

// Amsterdam WGS-84 local origin (matches world-schema & GlobalEarthStream)
const ORIGIN_LON = 4.88943;
const ORIGIN_LAT = 52.37073;
const EARTH_CIRC = 40075016.686;
const HALF_CIRC = EARTH_CIRC * 0.5;
const COS_LAT = Math.cos((ORIGIN_LAT * Math.PI) / 180);

// 75m grid splits the ~230m x 230m Amsterdam patch into ~12 well-balanced tiles (6-16 buildings/tile)
const TILE_SIZE = 75;
const GRID_MIN_X = -150;
const GRID_MIN_Z = -150;
const XYZ_ZOOM = 17;

function lonLatToMercator(lon, lat) {
  const mx = (lon / 180) * HALF_CIRC;
  const latR = (lat * Math.PI) / 180;
  const my = (Math.log(Math.tan(Math.PI / 4 + latR / 2)) / Math.PI) * HALF_CIRC;
  return [mx, my];
}

function mercatorToLonLat(mx, my) {
  const lon = (mx / HALF_CIRC) * 180;
  const lat = (Math.atan(Math.sinh((my / HALF_CIRC) * Math.PI)) * 180) / Math.PI;
  return [lon, lat];
}

const [ORIGIN_MX, ORIGIN_MY] = lonLatToMercator(ORIGIN_LON, ORIGIN_LAT);

function localToLonLat(lx, lz) {
  const mx = ORIGIN_MX + lx / COS_LAT;
  const my = ORIGIN_MY - lz / COS_LAT;
  return mercatorToLonLat(mx, my);
}

function localToXyz(lx, lz, zoom = XYZ_ZOOM) {
  const mx = ORIGIN_MX + lx / COS_LAT;
  const my = ORIGIN_MY - lz / COS_LAT;
  const n = 2 ** zoom;
  const u = (mx + HALF_CIRC) / EARTH_CIRC;
  const v = (HALF_CIRC - my) / EARTH_CIRC;
  return [zoom, Math.floor(u * n), Math.floor(v * n)];
}

function readBuffer(name) {
  return fs.readFileSync(path.join(SRC_DIR, name));
}

function toFloat32Array(buf) {
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function toUint8Array(buf) {
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function main() {
  console.log('[tiles:amsterdam] Reading source assets from:', SRC_DIR);
  const manifest = JSON.parse(readBuffer('manifest.json').toString('utf8'));
  const processedManifest = JSON.parse(readBuffer('processed_manifest.json').toString('utf8'));

  const pos22 = toFloat32Array(readBuffer('2.2.bin'));
  const pos12 = toFloat32Array(readBuffer('1.2.bin'));
  const procPos = toFloat32Array(readBuffer('processed_pos.bin'));
  const procCol = toUint8Array(readBuffer('processed_col.bin'));
  const procSem = toUint8Array(readBuffer('processed_sem.bin'));

  const procById = new Map(processedManifest.buildings.map((b) => [b.id, b]));
  const totalBuildings = manifest.buildings.length;
  console.log(`[tiles:amsterdam] Source buildings: ${totalBuildings}`);

  // Pre-slice original 2.2 / 1.2 offsets identically to amsterdam.ts
  let cur22 = 0;
  let cur12 = 0;
  const records = manifest.buildings.map((b) => {
    const n22 = b.lod['2.2'].reduce((a, v) => a + v, 0);
    const n12 = b.lod['1.2'].reduce((a, v) => a + v, 0);
    const orig22Slice = pos22.subarray(cur22 * 3, (cur22 + n22) * 3);
    const orig12Slice = pos12.subarray(cur12 * 3, (cur12 + n12) * 3);
    cur22 += n22;
    cur12 += n12;

    const proc = procById.get(b.id);
    if (!proc) throw new Error(`Missing processed entry for ${b.id}`);
    const nearPosSlice = procPos.subarray(proc.vert_offset * 3, (proc.vert_offset + proc.vert_count) * 3);
    const nearColSlice = procCol.subarray(proc.vert_offset * 3, (proc.vert_offset + proc.vert_count) * 3);
    const nearSemSlice = procSem.subarray(proc.vert_offset, proc.vert_offset + proc.vert_count);

    // Compute exact building geometry bbox from near vertices
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < nearPosSlice.length; i += 3) {
      const x = nearPosSlice[i], y = nearPosSlice[i + 1], z = nearPosSlice[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    // Single-owner spatial tile assignment by building anchor (prevents duplicate or lost cross-tile buildings)
    const gx = Math.floor((b.anchor[0] - GRID_MIN_X) / TILE_SIZE);
    const gz = Math.floor((b.anchor[2] - GRID_MIN_Z) / TILE_SIZE);
    const tileId = `ams_${gx}_${gz}`;

    return {
      tileId,
      gx,
      gz,
      raw: b,
      proc,
      n22,
      n12,
      orig22Slice,
      orig12Slice,
      nearPosSlice,
      nearColSlice,
      nearSemSlice,
      bbox: [
        +minX.toFixed(3), +minY.toFixed(3), +minZ.toFixed(3),
        +maxX.toFixed(3), +maxY.toFixed(3), +maxZ.toFixed(3),
      ],
    };
  });

  // Group into spatial tiles
  const tileGroups = new Map();
  for (const rec of records) {
    if (!tileGroups.has(rec.tileId)) {
      tileGroups.set(rec.tileId, { id: rec.tileId, gx: rec.gx, gz: rec.gz, items: [] });
    }
    tileGroups.get(rec.tileId).items.push(rec);
  }

  fs.mkdirSync(TILES_DIR, { recursive: true });

  const tileEntries = [];
  let totalNearBytes = 0;
  let totalFarBytes = 0;
  let totalOrig22Bytes = 0;
  let verifiedBuildingCount = 0;
  const seenIds = new Set();

  const sortedTiles = [...tileGroups.values()].sort((a, b) => a.gz - b.gz || a.gx - b.gx);

  for (const tile of sortedTiles) {
    let nearVerts = 0;
    let farVerts = 0;
    let orig22Verts = 0;
    let rMinX = Infinity, rMinY = Infinity, rMinZ = Infinity;
    let rMaxX = -Infinity, rMaxY = -Infinity, rMaxZ = -Infinity;

    for (const item of tile.items) {
      nearVerts += item.proc.vert_count;
      farVerts += item.n12;
      orig22Verts += item.n22;
      const [bx0, by0, bz0, bx1, by1, bz1] = item.bbox;
      if (bx0 < rMinX) rMinX = bx0;
      if (by0 < rMinY) rMinY = by0;
      if (bz0 < rMinZ) rMinZ = bz0;
      if (bx1 > rMaxX) rMaxX = bx1;
      if (by1 > rMaxY) rMaxY = by1;
      if (bz1 > rMaxZ) rMaxZ = bz1;
    }

    // Pack near.bin: [Float32 pos (nearVerts*12)] [Uint8 col (nearVerts*3)] [Uint8 sem (nearVerts)]
    const nearPosBytes = nearVerts * 12;
    const nearColBytes = nearVerts * 3;
    const nearSemBytes = nearVerts;
    const nearBuf = Buffer.allocUnsafe(nearPosBytes + nearColBytes + nearSemBytes);
    const nearPosOut = new Float32Array(nearBuf.buffer, nearBuf.byteOffset, nearVerts * 3);
    const nearColOut = new Uint8Array(nearBuf.buffer, nearBuf.byteOffset + nearPosBytes, nearColBytes);
    const nearSemOut = new Uint8Array(nearBuf.buffer, nearBuf.byteOffset + nearPosBytes + nearColBytes, nearSemBytes);

    // Pack far.bin: [Float32 pos (farVerts*12)]
    const farBuf = Buffer.allocUnsafe(farVerts * 12);
    const farPosOut = new Float32Array(farBuf.buffer, farBuf.byteOffset, farVerts * 3);

    // Pack orig22.bin: [Float32 pos (orig22Verts*12)]
    const orig22Buf = Buffer.allocUnsafe(orig22Verts * 12);
    const orig22PosOut = new Float32Array(orig22Buf.buffer, orig22Buf.byteOffset, orig22Verts * 3);

    let nearOff = 0;
    let farOff = 0;
    let orig22Off = 0;
    const buildingsMeta = [];

    for (const item of tile.items) {
      if (seenIds.has(item.raw.id)) {
        throw new Error(`Duplicate building ID across tiles: ${item.raw.id}`);
      }
      seenIds.add(item.raw.id);
      verifiedBuildingCount++;

      nearPosOut.set(item.nearPosSlice, nearOff * 3);
      nearColOut.set(item.nearColSlice, nearOff * 3);
      nearSemOut.set(item.nearSemSlice, nearOff);

      farPosOut.set(item.orig12Slice, farOff * 3);
      orig22PosOut.set(item.orig22Slice, orig22Off * 3);

      buildingsMeta.push({
        id: item.raw.id,
        parts: item.raw.parts,
        year: item.raw.year,
        base: item.raw.base,
        area: item.raw.area,
        anchor: item.raw.anchor,
        lod: item.raw.lod,
        wall: item.proc.wall,
        roof: item.proc.roof,
        glb: item.proc.glb,
        bbox: item.bbox,
        nearOffset: nearOff,
        nearCount: item.proc.vert_count,
        farOffset: farOff,
        farCount: item.n12,
        orig22Offset: orig22Off,
        orig22Count: item.n22,
      });

      nearOff += item.proc.vert_count;
      farOff += item.n12;
      orig22Off += item.n22;
    }

    const nearFile = `tiles/${tile.id}.near.bin`;
    const farFile = `tiles/${tile.id}.far.bin`;
    const orig22File = `tiles/${tile.id}.orig22.bin`;

    fs.writeFileSync(path.join(OUT_DIR, nearFile), nearBuf);
    fs.writeFileSync(path.join(OUT_DIR, farFile), farBuf);
    fs.writeFileSync(path.join(OUT_DIR, orig22File), orig22Buf);

    totalNearBytes += nearBuf.byteLength;
    totalFarBytes += farBuf.byteLength;
    totalOrig22Bytes += orig22Buf.byteLength;

    const gMinX = GRID_MIN_X + tile.gx * TILE_SIZE;
    const gMinZ = GRID_MIN_Z + tile.gz * TILE_SIZE;
    const gMaxX = gMinX + TILE_SIZE;
    const gMaxZ = gMinZ + TILE_SIZE;

    const cx = (rMinX + rMaxX) * 0.5;
    const cy = (rMinY + rMaxY) * 0.5;
    const cz = (rMinZ + rMaxZ) * 0.5;
    const radius = Math.hypot(rMaxX - cx, rMaxY - cy, rMaxZ - cz);

    const [minLon, maxLat] = localToLonLat(rMinX, rMinZ);
    const [maxLon, minLat] = localToLonLat(rMaxX, rMaxZ);
    const xyz = localToXyz(cx, cz, XYZ_ZOOM);

    tileEntries.push({
      id: tile.id,
      gx: tile.gx,
      gz: tile.gz,
      zoom: XYZ_ZOOM,
      xyz,
      gridBbox: [gMinX, gMinZ, gMaxX, gMaxZ],
      renderBbox: [
        +rMinX.toFixed(3), +rMinY.toFixed(3), +rMinZ.toFixed(3),
        +rMaxX.toFixed(3), +rMaxY.toFixed(3), +rMaxZ.toFixed(3),
      ],
      geoBbox: [+minLon.toFixed(6), +minLat.toFixed(6), +maxLon.toFixed(6), +maxLat.toFixed(6)],
      center: [+cx.toFixed(3), +cy.toFixed(3), +cz.toFixed(3)],
      radius: +radius.toFixed(3),
      buildingCount: buildingsMeta.length,
      layers: ['buildings'],
      resources: {
        near: { file: nearFile, bytes: nearBuf.byteLength, verts: nearVerts, tris: nearVerts / 3 },
        far: { file: farFile, bytes: farBuf.byteLength, verts: farVerts, tris: farVerts / 3 },
        orig22: { file: orig22File, bytes: orig22Buf.byteLength, verts: orig22Verts, tris: orig22Verts / 3 },
      },
      buildings: buildingsMeta,
    });
  }

  if (verifiedBuildingCount !== totalBuildings) {
    throw new Error(`Building count mismatch: expected ${totalBuildings}, got ${verifiedBuildingCount}`);
  }

  const outManifest = {
    version: '2.0.0',
    generatedAt: new Date().toISOString(),
    regionId: 'nl-amsterdam',
    pack: manifest.pack,
    pipelineVersion: processedManifest.pipeline_version,
    blenderVersion: processedManifest.blender_version,
    inputSha256: processedManifest.input_sha256,
    crs: manifest.crs,
    originWgs84: [ORIGIN_LON, ORIGIN_LAT],
    originLocalCrs: manifest.origin,
    bboxLocalCrs: manifest.bbox,
    tileSizeMeters: TILE_SIZE,
    gridOrigin: [GRID_MIN_X, GRID_MIN_Z],
    xyzZoom: XYZ_ZOOM,
    buildingCount: verifiedBuildingCount,
    tileCount: tileEntries.length,
    spawn: manifest.spawn,
    sources: manifest.sources,
    tiles: tileEntries,
  };

  const manifestPath = path.join(OUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(outManifest));
  const manifestBytes = fs.statSync(manifestPath).size;

  console.log(`[tiles:amsterdam] Done! ${tileEntries.length} tiles, ${verifiedBuildingCount}/${totalBuildings} buildings verified.`);
  console.log(`[tiles:amsterdam] Manifest: ${(manifestBytes / 1024).toFixed(1)} KB`);
  console.log(
    `[tiles:amsterdam] Chunks: near=${(totalNearBytes / 1024).toFixed(1)} KB, far=${(totalFarBytes / 1024).toFixed(1)} KB, orig22=${(totalOrig22Bytes / 1024).toFixed(1)} KB`
  );
  for (const t of tileEntries) {
    console.log(
      `  - ${t.id} (z${t.xyz[0]}/${t.xyz[1]}/${t.xyz[2]}): ${t.buildingCount} bldgs | near ${(t.resources.near.bytes / 1024).toFixed(1)} KB | far ${(t.resources.far.bytes / 1024).toFixed(1)} KB`
    );
  }
}

main();
