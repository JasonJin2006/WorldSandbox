import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { domainCenter, domainDimensions, type OsmDesignDomain } from './design-domains';

export interface SharedSeam {
  edgeIndex: number;
  p0: [number, number]; // local XZ relative to domain center
  p1: [number, number];
  neighborId: string;
  lengthMeters: number;
}

export interface ValidationCheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface DomainValidationReport {
  ok: boolean;
  checks: ValidationCheckItem[];
  tris: number;
  sizeText: string;
  /** Local coordinates (centered at domain cx, groundY, cz) of vertices violating footprint/overhang/height. */
  outOfBoundsPoints: [number, number, number][];
  /** Local coordinate segments where shared seams or ground-level walls have continuity gaps. */
  seamGapSegments: Array<[[number, number, number], [number, number, number]]>;
  floatingGapM: number;
}

export interface PackageManifest {
  schemaVersion: string;
  domainId: string;
  regionId: string;
  label: string;
  source: string;
  baseRevisionId: string | null;
  exportedAt: string;
  anchor: [number, number, number];
  footprintMeters: [number, number];
  heightMeters: number;
}

export const PACKAGE_TOLERANCES = {
  groundToleranceM: 0.25,
  deepEmbedToleranceM: 1.5,
  baseOutwardToleranceM: 0.35,
  overhangMinHeightM: 2.8,
  overhangMaxM: 1.0,
  baseRecessionMaxM: 0.55,
  seamGapMaxM: 0.45,
  maxTriangles: 20000,
  maxBytes: 4 * 1024 * 1024,
};

// ---------- Zero-Dependency Standard ZIP Writer & Reader ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(files: Array<{ name: string; data: Uint8Array | string }>): Blob {
  const enc = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // method: Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localChunks.push(lfh, dataBytes);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    centralChunks.push(cdh);

    offset += lfh.length + dataBytes.length;
  }

  let cdSize = 0;
  for (const c of centralChunks) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, eocd] as BlobPart[], { type: 'application/zip' });
}

export async function extractZipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();

  // Locate EOCD
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('无效的 ZIP 创作包');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let pos = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const lfhOffset = view.getUint32(pos + 42, true);
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      out.set(name, raw.slice());
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const ab = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
      out.set(name, new Uint8Array(ab));
    }
  }
  return out;
}

// ---------- Geometry Helpers & Shared Seam Detection ----------

export function getLocalFootprintRing(d: OsmDesignDomain): [number, number][] {
  const [cx, cz] = domainCenter(d);
  const ring =
    d.polygon && d.polygon.length >= 3
      ? d.polygon
      : [
          [d.minX, d.minZ],
          [d.maxX, d.minZ],
          [d.maxX, d.maxZ],
          [d.minX, d.maxZ],
        ];
  return ring.map(([x, z]) => [x - cx, z - cz]);
}

function pointToSegmentDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function pointInPolygon2D(px: number, pz: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistToPolygonEdges(px: number, pz: number, ring: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const d = pointToSegmentDist2D(px, pz, ax, az, bx, bz);
    if (d < best) best = d;
  }
  return best;
}

/** Detect shared party walls between target domain and immediately adjacent sibling domains. */
export function detectSharedSeams(target: OsmDesignDomain, siblings: OsmDesignDomain[]): SharedSeam[] {
  const [tcx, tcz] = domainCenter(target);
  const ringA = getLocalFootprintRing(target);
  const seams: SharedSeam[] = [];
  const nearNeighbors = siblings.filter(
    (n) =>
      n.id !== target.id &&
      n.maxX >= target.minX - 2.0 &&
      n.minX <= target.maxX + 2.0 &&
      n.maxZ >= target.minZ - 2.0 &&
      n.minZ <= target.maxZ + 2.0
  );

  for (let i = 0; i < ringA.length; i++) {
    const [ax, az] = ringA[i];
    const [bx, bz] = ringA[(i + 1) % ringA.length];
    const lenA = Math.hypot(bx - ax, bz - az);
    if (lenA < 1.0) continue;
    const ux = (bx - ax) / lenA;
    const uz = (bz - az) / lenA;

    for (const nb of nearNeighbors) {
      const ringB =
        nb.polygon && nb.polygon.length >= 3
          ? nb.polygon
          : [
              [nb.minX, nb.minZ],
              [nb.maxX, nb.minZ],
              [nb.maxX, nb.maxZ],
              [nb.minX, nb.maxZ],
            ];
      let matched = false;
      for (let j = 0; j < ringB.length; j++) {
        const cx0 = ringB[j][0] - tcx;
        const cz0 = ringB[j][1] - tcz;
        const cx1 = ringB[(j + 1) % ringB.length][0] - tcx;
        const cz1 = ringB[(j + 1) % ringB.length][1] - tcz;
        const lenB = Math.hypot(cx1 - cx0, cz1 - cz0);
        if (lenB < 1.0) continue;
        const vx = (cx1 - cx0) / lenB;
        const vz = (cz1 - cz0) / lenB;
        if (Math.abs(ux * vx + uz * vz) < 0.92) continue;

        // Perpendicular distance between parallel lines
        const perp = Math.abs((cx0 - ax) * -uz + (cz0 - az) * ux);
        if (perp > 1.25) continue;

        // Overlap along edge A direction
        const t0 = (cx0 - ax) * ux + (cz0 - az) * uz;
        const t1 = (cx1 - ax) * ux + (cz1 - az) * uz;
        const lo = Math.max(0, Math.min(t0, t1));
        const hi = Math.min(lenA, Math.max(t0, t1));
        const overlap = hi - lo;
        if (overlap >= 1.2) {
          seams.push({
            edgeIndex: i,
            p0: [Number((ax + ux * lo).toFixed(3)), Number((az + uz * lo).toFixed(3))],
            p1: [Number((ax + ux * hi).toFixed(3)), Number((az + uz * hi).toFixed(3))],
            neighborId: nb.id,
            lengthMeters: Number(overlap.toFixed(2)),
          });
          matched = true;
          break;
        }
      }
      if (matched) break;
    }
  }
  return seams;
}

// ---------- Geometric Continuity & Constraint Validator ----------

export function validateDomainMesh(params: {
  domain: OsmDesignDomain;
  seams: SharedSeam[];
  positions: Float32Array; // local coordinates centered at domain (cx, groundY, cz)
  byteLength: number;
  manifest?: Partial<PackageManifest> | null;
  currentBaseRevisionId?: string | null;
}): DomainValidationReport {
  const { domain, seams, positions, byteLength, manifest, currentBaseRevisionId } = params;
  const ring = getLocalFootprintRing(domain);
  const tris = Math.floor(positions.length / 9);
  const checks: ValidationCheckItem[] = [];
  const outOfBoundsPoints: [number, number, number][] = [];
  const seamGapSegments: Array<[[number, number, number], [number, number, number]]> = [];

  // 1. Identity & Base Revision Check
  if (manifest?.domainId && manifest.domainId !== domain.id) {
    checks.push({
      id: 'identity',
      label: '建造域身份与基准版本',
      ok: false,
      detail: `创作包目标域 (${manifest.domainId}) 与当前选中建造域不一致`,
    });
  } else if (
    manifest?.baseRevisionId &&
    currentBaseRevisionId &&
    manifest.baseRevisionId !== currentBaseRevisionId
  ) {
    checks.push({
      id: 'identity',
      label: '建造域身份与基准版本',
      ok: false,
      detail: `基准版本已过期（草稿基于 ${manifest.baseRevisionId}，当前生效为 ${currentBaseRevisionId}），请先对照新版复核`,
    });
  } else {
    checks.push({
      id: 'identity',
      label: '建造域身份与基准版本',
      ok: true,
      detail: currentBaseRevisionId ? `已对齐当前生效基准 ${currentBaseRevisionId}` : '已对齐当前 OSM 初始基准',
    });
  }

  // 2. Performance Budget
  const budgetOk = byteLength <= PACKAGE_TOLERANCES.maxBytes && tris > 0 && tris <= PACKAGE_TOLERANCES.maxTriangles;
  checks.push({
    id: 'budget',
    label: '文件与网格预算',
    ok: budgetOk,
    detail: `${(byteLength / 1024).toFixed(0)} KB · ${tris.toLocaleString()} 面（上限 4 MB / 20,000 面）`,
  });

  // 3. Exact Polygon Boundary, Overhang & Height
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const maxAllowedHeight = Math.max(domain.height * 1.45, domain.height + 6);
  let baseOobCount = 0;
  let overhangOobCount = 0;
  let heightOobCount = 0;
  const lowerWallPts: [number, number][] = [];

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;

    if (y <= Math.min(domain.height, 5.5) && y >= -0.4) {
      lowerWallPts.push([x, z]);
    }

    const inside = pointInPolygon2D(x, z, ring);
    if (!inside) {
      const dist = minDistToPolygonEdges(x, z, ring);
      const allowedOut =
        y >= PACKAGE_TOLERANCES.overhangMinHeightM
          ? PACKAGE_TOLERANCES.overhangMaxM
          : PACKAGE_TOLERANCES.baseOutwardToleranceM;
      if (dist > allowedOut) {
        if (y >= PACKAGE_TOLERANCES.overhangMinHeightM) overhangOobCount++;
        else baseOobCount++;
        if (outOfBoundsPoints.length < 180) outOfBoundsPoints.push([x, y, z]);
      }
    }
    if (y > maxAllowedHeight) {
      heightOobCount++;
      if (outOfBoundsPoints.length < 180) outOfBoundsPoints.push([x, y, z]);
    }
  }

  const boundaryOk = baseOobCount === 0 && overhangOobCount === 0 && heightOobCount === 0;
  checks.push({
    id: 'footprint_polygon',
    label: 'OSM 多边形边界与外挑许可',
    ok: boundaryOk,
    detail: boundaryOk
      ? `全部顶点位于真实轮廓与许可外挑范围内（限高 ${maxAllowedHeight.toFixed(1)}m）`
      : [
          baseOobCount ? `底层越界 ${baseOobCount} 处` : '',
          overhangOobCount ? `超限外挑 ${overhangOobCount} 处` : '',
          heightOobCount ? `超出限高 ${heightOobCount} 处` : '',
        ]
          .filter(Boolean)
          .join(' · '),
  });

  // 4. Grounding / Floating Check
  const floatingGapM = minY > PACKAGE_TOLERANCES.groundToleranceM ? minY : 0;
  const groundingOk =
    Number.isFinite(minY) &&
    minY <= PACKAGE_TOLERANCES.groundToleranceM &&
    minY >= -PACKAGE_TOLERANCES.deepEmbedToleranceM &&
    maxY >= 1.5;
  checks.push({
    id: 'grounding',
    label: '接地高程与防悬空',
    ok: groundingOk,
    detail: groundingOk
      ? `底面贴地（最低点 ${minY.toFixed(2)}m，容差 ±${PACKAGE_TOLERANCES.groundToleranceM}m）`
      : minY > PACKAGE_TOLERANCES.groundToleranceM
        ? `模型悬空 ${minY.toFixed(2)}m，请将墙脚对齐本地 Y = 0`
        : `模型底面异常（minY=${minY.toFixed(2)}m, maxY=${maxY.toFixed(2)}m）`,
  });

  // 5. Shared-Seam Continuity & Base Recession Check (prevents wall-foot shrinkage gaps!)
  const hasLowerNear = (sx: number, sz: number, maxDist: number): boolean => {
    const rSq = maxDist * maxDist;
    for (let i = 0; i < lowerWallPts.length; i++) {
      const dx = lowerWallPts[i][0] - sx;
      const dz = lowerWallPts[i][1] - sz;
      if (dx * dx + dz * dz <= rSq) return true;
    }
    return false;
  };

  let brokenSeamCount = 0;
  for (const seam of seams) {
    const steps = Math.max(2, Math.ceil(seam.lengthMeters / 1.5));
    let miss = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const sx = seam.p0[0] + (seam.p1[0] - seam.p0[0]) * t;
      const sz = seam.p0[1] + (seam.p1[1] - seam.p0[1]) * t;
      if (!hasLowerNear(sx, sz, PACKAGE_TOLERANCES.seamGapMaxM + 0.35)) miss++;
    }
    if (miss > steps * 0.35) {
      brokenSeamCount++;
      seamGapSegments.push([
        [seam.p0[0], 0.4, seam.p0[1]],
        [seam.p1[0], 0.4, seam.p1[1]],
      ]);
    }
  }

  // Also check overall ground perimeter recession across non-seam edges
  let totalPerimeterSamples = 0;
  let recessedSamples = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(len / 2.2));
    let edgeMiss = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const sx = ax + (bx - ax) * t;
      const sz = az + (bz - az) * t;
      totalPerimeterSamples++;
      if (!hasLowerNear(sx, sz, PACKAGE_TOLERANCES.baseRecessionMaxM + 0.45)) {
        recessedSamples++;
        edgeMiss++;
      }
    }
    if (edgeMiss > steps * 0.65 && seamGapSegments.length < 24) {
      seamGapSegments.push([
        [ax, 0.35, az],
        [bx, 0.35, bz],
      ]);
    }
  }
  const recessionRatio = totalPerimeterSamples > 0 ? recessedSamples / totalPerimeterSamples : 0;
  const continuityOk = brokenSeamCount === 0 && recessionRatio <= 0.45;
  checks.push({
    id: 'shared_seams',
    label: '共墙接缝与墙脚连续性',
    ok: continuityOk,
    detail: continuityOk
      ? seams.length
        ? `已贴合 ${seams.length} 条邻楼共墙接缝，墙脚无露缝`
        : '独立基底轮廓贴合良好，无明显墙脚内缩露缝'
      : [
          brokenSeamCount ? `${brokenSeamCount}/${seams.length} 条共墙接缝存在内缩露缝` : '',
          recessionRatio > 0.45 ? `底层墙脚内缩占比 ${Math.round(recessionRatio * 100)}%` : '',
        ]
          .filter(Boolean)
          .join(' · '),
  });

  const sx = Number.isFinite(minX) ? maxX - minX : 0;
  const sy = Number.isFinite(minY) ? maxY - minY : 0;
  const sz = Number.isFinite(minZ) ? maxZ - minZ : 0;

  return {
    ok: checks.every((c) => c.ok),
    checks,
    tris,
    sizeText: `${sx.toFixed(1)}m × ${sz.toFixed(1)}m × ${sy.toFixed(1)}m`,
    outOfBoundsPoints,
    seamGapSegments,
    floatingGapM,
  };
}

// ---------- 6-File Build Package (.zip) Exporter ----------

function buildExtrudedMesh(d: OsmDesignDomain, cxRef: number, czRef: number, groundYRef: number, colorHex: number): THREE.Mesh {
  const ring =
    d.polygon && d.polygon.length >= 3
      ? d.polygon
      : [
          [d.minX, d.minZ],
          [d.maxX, d.minZ],
          [d.maxX, d.maxZ],
          [d.minX, d.maxZ],
        ];
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0] - cxRef, -(ring[0][1] - czRef));
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0] - cxRef, -(ring[i][1] - czRef));
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(3, d.height), bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, d.groundY - groundYRef, 0);
  const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.88 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = d.id;
  return mesh;
}

export async function exportBuildPackageZip(params: {
  domain: OsmDesignDomain;
  siblings: OsmDesignDomain[];
  modelObject: THREE.Object3D;
  baseRevisionId: string | null;
}) {
  const { domain, siblings, modelObject, baseRevisionId } = params;
  const [cx, cz] = domainCenter(domain);
  const dims = domainDimensions(domain);
  const ring = getLocalFootprintRing(domain);
  const seams = detectSharedSeams(domain, siblings);
  const exporter = new GLTFExporter();

  // 1. model.glb
  const modelGlb = new Uint8Array((await exporter.parseAsync(modelObject, { binary: true })) as ArrayBuffer);

  // 2. boundary.glb (locked footprint shell + shared seam vertical planes)
  const boundaryRoot = new THREE.Group();
  boundaryRoot.name = 'locked_boundary_reference';
  const shellMesh = buildExtrudedMesh(domain, cx, cz, domain.groundY, 0xffffff);
  shellMesh.name = 'footprint_boundary_shell';
  boundaryRoot.add(shellMesh);
  for (const seam of seams) {
    const len = seam.lengthMeters;
    const h = Math.max(3, domain.height);
    const planeGeo = new THREE.PlaneGeometry(len, h);
    const planeMat = new THREE.MeshStandardMaterial({ color: 0xffd2cc, side: THREE.DoubleSide });
    const plane = new THREE.Mesh(planeGeo, planeMat);
    const mx = (seam.p0[0] + seam.p1[0]) * 0.5;
    const mz = (seam.p0[1] + seam.p1[1]) * 0.5;
    plane.position.set(mx, h * 0.5, mz);
    plane.rotation.y = -Math.atan2(seam.p1[1] - seam.p0[1], seam.p1[0] - seam.p0[0]);
    plane.name = `shared_seam_${seam.edgeIndex}`;
    boundaryRoot.add(plane);
  }
  const boundaryGlb = new Uint8Array((await exporter.parseAsync(boundaryRoot, { binary: true })) as ArrayBuffer);
  boundaryRoot.traverse((o: any) => {
    o.geometry?.dispose?.();
    o.material?.dispose?.();
  });

  // 3. context.glb (nearby sibling buildings within 65m + ground plane reference)
  const contextRoot = new THREE.Group();
  contextRoot.name = 'surrounding_context_readonly';
  const groundGeo = new THREE.PlaneGeometry(140, 140);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.95 }));
  groundMesh.name = 'ground_reference_y0';
  contextRoot.add(groundMesh);

  for (const nb of siblings) {
    if (nb.id === domain.id) continue;
    const [nx, nz] = domainCenter(nb);
    if (Math.hypot(nx - cx, nz - cz) > 65) continue;
    const nbMesh = buildExtrudedMesh(nb, cx, cz, domain.groundY, 0xcfd4dc);
    nbMesh.name = `neighbor_${nb.id}`;
    contextRoot.add(nbMesh);
  }
  const contextGlb = new Uint8Array((await exporter.parseAsync(contextRoot, { binary: true })) as ArrayBuffer);
  contextRoot.traverse((o: any) => {
    o.geometry?.dispose?.();
    o.material?.dispose?.();
  });

  // 4. manifest.json
  const manifest: PackageManifest = {
    schemaVersion: 'worldsandbox.build-package/v1',
    domainId: domain.id,
    regionId: domain.regionId,
    label: domain.label,
    source: domain.source,
    baseRevisionId,
    exportedAt: new Date().toISOString(),
    anchor: [Number(cx.toFixed(3)), Number(domain.groundY.toFixed(3)), Number(cz.toFixed(3))],
    footprintMeters: [Number(dims.width.toFixed(2)), Number(dims.depth.toFixed(2))],
    heightMeters: Number(domain.height.toFixed(2)),
  };

  // 5. constraints.json
  const constraints = {
    units: 'meters',
    coordinateSystem: 'right-handed Y-up (Three.js / glTF 2.0)',
    origin: 'Horizontal center of domain footprint, ground level at Y = 0',
    domainId: domain.id,
    footprintPolygonXZ: ring.map(([x, z]) => [Number(x.toFixed(3)), Number(z.toFixed(3))]),
    sharedSeams: seams,
    maxAllowedHeightM: Number(Math.max(domain.height * 1.45, domain.height + 6).toFixed(2)),
    tolerances: PACKAGE_TOLERANCES,
    lockedRules: [
      '底层墙脚（Y < 2.8m）须紧贴 footprintPolygonXZ，不得向外越界 > 0.35m，亦不得向内大幅缩进露缝',
      'sharedSeams 所列共墙接缝边必须保持连续贴合，禁止外移侵入邻域或内缩产生缝隙',
      '模型底面最低点须贴合 Y = 0（容差 ±0.25m），禁止悬空',
      'Y >= 2.8m 的屋檐/阳台允许在许可范围内最多外挑 1.0m',
    ],
  };

  // 6. palette.json
  const palette = {
    style: 'WorldSandbox Low-Poly Architectural Daylight',
    materialsNote: '导入时系统会移除自带位图贴图与内嵌灯光，优先使用顶点色 COLOR_0 并按世界统一着色器洗色。',
    recommendedSwatches: {
      plasterLight: '#ebe7df',
      warmBrick: '#b86b54',
      terracottaRoof: '#9e5344',
      slateRoof: '#525b68',
      darkTrim: '#353941',
      windowGlass: '#4c657a',
    },
  };

  // 7. AI_GUIDE.md
  const aiGuide = `# WorldSandbox 建造域创作包说明

- **建造域**：${domain.label}（\`${domain.id}\`）
- **区域**：\`${domain.regionId}\` · 来源：${domain.source}
- **基底尺寸**：${dims.width.toFixed(1)}m × ${dims.depth.toFixed(1)}m（约 ${Math.round(dims.area)} m²） · 基准高度 ${domain.height.toFixed(1)}m
- **共墙接缝**：检测到 ${seams.length} 条邻楼共墙（详见 \`constraints.json\` -> \`sharedSeams\`）

## 压缩包文件清单
1. \`model.glb\` — **唯一需要编辑并回传的目标模型**
2. \`boundary.glb\` — 只读：基底边界壳与共墙接缝面参考
3. \`context.glb\` — 只读：周边 65m 邻楼与 Y=0 地面参照
4. \`constraints.json\` — 机器可读边界多边形、共墙接缝与误差容限
5. \`palette.json\` — 世界材质与推荐配色
6. \`manifest.json\` — 域 ID、基准版本与坐标锚点

## 编辑与回传红线（自动安检门必查）
1. **只导出目标模型**为 \`model.glb\`（或直接将修改后的整个 \`.zip\` 拖回建造面板），不要把 \`context.glb\` 合并进去。
2. **保持原点与单位**：1 单位 = 1 米，Y 轴朝上，底面贴合 \`Y = 0\`，不得平移旋转整体锚点。
3. **边缘连续性**：底层墙脚紧贴 \`footprintPolygonXZ\`，所有 \`sharedSeams\` 共墙边不可外移或内缩露缝；\`Y >= 2.8m\` 处阳台/屋檐外挑不超过 \`1.0m\`。
4. **性能预算**：文件 <= 4 MB，三角面 <= 20,000 面。
`;

  const zipBlob = buildZipBlob([
    { name: 'model.glb', data: modelGlb },
    { name: 'boundary.glb', data: boundaryGlb },
    { name: 'context.glb', data: contextGlb },
    { name: 'constraints.json', data: JSON.stringify(constraints, null, 2) },
    { name: 'palette.json', data: JSON.stringify(palette, null, 2) },
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { name: 'AI_GUIDE.md', data: aiGuide },
  ]);

  const link = document.createElement('a');
  link.href = URL.createObjectURL(zipBlob);
  link.download = `${domain.id.replace(/[^a-zA-Z0-9._-]/g, '_')}_package.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);

  return { seamCount: seams.length, neighborCount: contextRoot.children.length - 1 };
}
