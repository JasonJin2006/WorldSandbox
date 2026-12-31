import * as THREE from 'three';
import type { TileBbox3D } from './tile-types';

export const EARTH_CIRC_M = 40075016.686;
export const HALF_EARTH_CIRC_M = EARTH_CIRC_M * 0.5;

/** WGS-84 (lon, lat) -> Web Mercator meters (mx, my), +mx East, +my North */
export function wgs84ToMercator(lon: number, lat: number): [number, number] {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const mx = (lon / 180) * HALF_EARTH_CIRC_M;
  const latR = (clampedLat * Math.PI) / 180;
  const my = (Math.log(Math.tan(Math.PI / 4 + latR / 2)) / Math.PI) * HALF_EARTH_CIRC_M;
  return [mx, my];
}

/** Web Mercator meters (mx, my) -> WGS-84 (lon, lat) with antimeridian wrap */
export function mercatorToWgs84(mx: number, my: number): [number, number] {
  let lon = (mx / HALF_EARTH_CIRC_M) * 180;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const lat = (Math.atan(Math.sinh((my / HALF_EARTH_CIRC_M) * Math.PI)) * 180) / Math.PI;
  return [lon, lat];
}

/** Web Mercator (mx, my) -> XYZ tile index (tx, ty) at zoom level z */
export function mercatorToXyz(mx: number, my: number, z: number): [number, number] {
  const n = 2 ** z;
  const u = (mx + HALF_EARTH_CIRC_M) / EARTH_CIRC_M;
  const v = (HALF_EARTH_CIRC_M - my) / EARTH_CIRC_M;
  const tx = (((Math.floor(u * n) % n) + n) % n);
  const ty = Math.max(0, Math.min(n - 1, Math.floor(v * n)));
  return [tx, ty];
}

/** XYZ tile (z, tx, ty) -> quadkey string (compatible with quadtree spatial indexing) */
export function xyzToQuadkey(z: number, tx: number, ty: number): string {
  let qk = '';
  for (let i = z; i > 0; i--) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((tx & mask) !== 0) digit += 1;
    if ((ty & mask) !== 0) digit += 2;
    qk += String(digit);
  }
  return qk;
}

/** Compute shortest distance from a 3D point to an axis-aligned 3D bounding box */
export function distancePointToBbox3D(px: number, py: number, pz: number, bbox: TileBbox3D): number {
  const dx = Math.max(bbox[0] - px, 0, px - bbox[3]);
  const dy = Math.max(bbox[1] - py, 0, py - bbox[4]);
  const dz = Math.max(bbox[2] - pz, 0, pz - bbox[5]);
  return Math.hypot(dx, dy, dz);
}

/** Estimate projected screen height ratio of a bounding sphere */
export function projectedScreenRatio(
  center: THREE.Vector3,
  radius: number,
  camera: THREE.PerspectiveCamera
): number {
  const dist = Math.max(1, camera.position.distanceTo(center));
  const fovRad = (camera.fov * Math.PI) / 180;
  const halfHeightAtDist = dist * Math.tan(fovRad * 0.5);
  return radius / Math.max(0.1, halfHeightAtDist);
}

/** Convert an XYZ tile at zoom z into local metric bbox relative to a floating origin */
export function xyzTileToLocalBbox(
  z: number,
  tx: number,
  ty: number,
  originMx: number,
  originMy: number,
  cosLat: number,
  heightMeters = 30
): TileBbox3D {
  const n = 2 ** z;
  const tileMerc = EARTH_CIRC_M / n;
  const minMx = -HALF_EARTH_CIRC_M + tx * tileMerc;
  const maxMx = minMx + tileMerc;
  const maxMy = HALF_EARTH_CIRC_M - ty * tileMerc;
  const minMy = maxMy - tileMerc;

  const wrap = (d: number) => {
    if (d > HALF_EARTH_CIRC_M) return d - EARTH_CIRC_M;
    if (d < -HALF_EARTH_CIRC_M) return d + EARTH_CIRC_M;
    return d;
  };

  const x0 = wrap(minMx - originMx) * cosLat;
  const x1 = wrap(maxMx - originMx) * cosLat;
  const z0 = -(maxMy - originMy) * cosLat;
  const z1 = -(minMy - originMy) * cosLat;
  return [
    Math.min(x0, x1),
    -1,
    Math.min(z0, z1),
    Math.max(x0, x1),
    heightMeters,
    Math.max(z0, z1),
  ];
}
