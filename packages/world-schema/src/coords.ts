/**
 * Coordinate & spatial grid utilities for WorldSandbox.
 * Storage & network standard: WGS-84 (lon, lat, alt in meters).
 * Rendering standard: Local ENU (East-North-Up in meters around a region/floating anchor).
 * Note: Three.js uses +X east, +Y up, +Z south (i.e. x = east, y = up, z = -north).
 */

export interface GeoCoord {
  lon: number; // WGS-84 degrees (-180..180)
  lat: number; // WGS-84 degrees (-85.0511..85.0511)
  alt?: number; // meters above ellipsoid/datum
}

export interface LocalPos {
  x: number; // east (m)
  y: number; // up (m)
  z: number; // south (m)
}

export interface CellCoord {
  cx: number;
  cy: number;
  id: string;
}

const EARTH_A = 6378137.0;
const EARTH_E2 = 0.00669437999014;
const EARTH_CIRC = 40075016.686;
const HALF_CIRC = EARTH_CIRC * 0.5;
const DEG2RAD = Math.PI / 180;

export const DEFAULT_CELL_SIZE_M = 500;

export function clampLat(lat: number): number {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}

export function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function wgs84ToLocal(coord: GeoCoord, origin: GeoCoord): LocalPos {
  const lat0 = origin.lat * DEG2RAD;
  const sinLat = Math.sin(lat0);
  const den = Math.sqrt(1 - EARTH_E2 * sinLat * sinLat);
  const mx = (DEG2RAD * EARTH_A * Math.cos(lat0)) / den;
  const my = (DEG2RAD * EARTH_A * (1 - EARTH_E2)) / (den * den * den);

  let dLon = coord.lon - origin.lon;
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;

  return {
    x: dLon * mx,
    y: (coord.alt ?? 0) - (origin.alt ?? 0),
    z: (origin.lat - coord.lat) * my,
  };
}

export function localToWgs84(pos: LocalPos, origin: GeoCoord): GeoCoord {
  const lat0 = origin.lat * DEG2RAD;
  const sinLat = Math.sin(lat0);
  const den = Math.sqrt(1 - EARTH_E2 * sinLat * sinLat);
  const mx = (DEG2RAD * EARTH_A * Math.cos(lat0)) / den;
  const my = (DEG2RAD * EARTH_A * (1 - EARTH_E2)) / (den * den * den);

  return {
    lon: normalizeLon(origin.lon + pos.x / mx),
    lat: clampLat(origin.lat - pos.z / my),
    alt: (origin.alt ?? 0) + pos.y,
  };
}

/** WGS-84 (lon, lat) -> Web Mercator meters (+mx = East, +my = North). */
export function lonLatToMercatorMeters(lon: number, lat: number): [number, number] {
  const clamped = clampLat(lat);
  const mx = (normalizeLon(lon) / 180) * HALF_CIRC;
  const latR = clamped * DEG2RAD;
  const my = (Math.log(Math.tan(Math.PI / 4 + latR / 2)) / Math.PI) * HALF_CIRC;
  return [mx, my];
}

/** Web Mercator meters -> WGS-84 (lon, lat). */
export function mercatorMetersToLonLat(mx: number, my: number): [number, number] {
  const lon = normalizeLon((mx / HALF_CIRC) * 180);
  const lat = (Math.atan(Math.sinh((my / HALF_CIRC) * Math.PI)) * 180) / Math.PI;
  return [lon, clampLat(lat)];
}

/** Great-circle surface distance in meters between two WGS-84 coordinates. */
export function haversineMeters(a: GeoCoord, b: GeoCoord): number {
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const s1 = Math.sin(dLat * 0.5);
  const s2 = Math.sin(dLon * 0.5);
  const h = s1 * s1 + Math.cos(lat1) * Math.cos(lat2) * s2 * s2;
  return 2 * EARTH_A * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Map a WGS-84 coordinate to a deterministic spatial grid cell (default 500m). */
export function geoToCell(coord: GeoCoord, cellSizeM = DEFAULT_CELL_SIZE_M): CellCoord {
  const [mx, my] = lonLatToMercatorMeters(coord.lon, coord.lat);
  const cx = Math.floor(mx / cellSizeM);
  const cy = Math.floor(my / cellSizeM);
  return { cx, cy, id: `${cx}:${cy}` };
}

/** Return surrounding cell IDs within Chebyshev radius (radius=1 -> 3x3 cells). */
export function getNeighborCellIds(cell: Pick<CellCoord, 'cx' | 'cy'>, radius = 1): string[] {
  const ids: string[] = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      ids.push(`${cell.cx + dx}:${cell.cy + dy}`);
    }
  }
  return ids;
}

/** Offset a WGS-84 coordinate by (eastM, southM) meters (useful for non-overlapping spawns). */
export function offsetGeoMeters(origin: GeoCoord, eastM: number, southM: number): GeoCoord {
  return localToWgs84({ x: eastM, y: 0, z: southM }, origin);
}

/**
 * Placeholder boundary for mainland China GCJ-02 <-> WGS-84 conversion.
 * Call only at data ingestion boundaries when consuming GCJ-02 sources.
 */
export function gcj02ToWgs84(coord: GeoCoord): GeoCoord {
  // TODO: plug in standard iterative inverse transform when ingesting GCJ-02 data
  return { ...coord };
}
