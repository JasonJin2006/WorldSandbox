/// <reference types="vite/client" />
import { PMTiles, type Header } from 'pmtiles';
import type * as maplibregl from 'maplibre-gl';
import { getApiBase } from './config';

const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const MAX_CACHE_TILES = 520;

interface LoadedArchive {
  url: string;
  pmtiles: PMTiles;
  header: Header;
}

const rawCache = new Map<string, ArrayBuffer>();
const inFlightTiles = new Map<string, Promise<ArrayBuffer | null>>();
let archivesPromise: Promise<LoadedArchive[]> | null = null;
let loadedArchives: LoadedArchive[] = [];
let fallbackTemplate: string | null = null;
let fallbackTemplatePromise: Promise<string | null> | null = null;

let offlineOnly =
  import.meta.env.VITE_MAP_OFFLINE_ONLY === '1' ||
  localStorage.getItem('ws-map-offline') === '1';

export function isOfflineOnly(): boolean {
  return offlineOnly;
}

export function setOfflineOnly(next: boolean): void {
  offlineOnly = next;
  localStorage.setItem('ws-map-offline', next ? '1' : '0');
}

function tileBoundsLonLat(z: number, x: number, y: number) {
  const n = 2 ** z;
  const minLon = (x / n) * 360 - 180;
  const maxLon = ((x + 1) / n) * 360 - 180;
  const latAt = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return { minLon, maxLon, minLat: latAt(y + 1), maxLat: latAt(y) };
}

function archiveMayContain(header: Header, z: number, x: number, y: number): boolean {
  if (z < header.minZoom || z > header.maxZoom) return false;
  const b = tileBoundsLonLat(z, x, y);
  return !(
    b.maxLon < header.minLon ||
    b.minLon > header.maxLon ||
    b.maxLat < header.minLat ||
    b.minLat > header.maxLat
  );
}

function candidateArchiveUrls(): string[] {
  const urls: string[] = [];
  const envUrl = (import.meta.env.VITE_PMTILES_URL as string | undefined)?.trim();
  const storedUrl = localStorage.getItem('ws-pmtiles-url')?.trim();
  if (storedUrl) urls.push(...storedUrl.split(',').map((s) => s.trim()).filter(Boolean));
  if (envUrl) urls.push(...envUrl.split(',').map((s) => s.trim()).filter(Boolean));

  const apiBase = getApiBase();
  // Local static archives (highest-priority regional extracts first, then global low-zoom/planet)
  const localNames = [
    'amsterdam.pmtiles',
    'beijing.pmtiles',
    'hongkong.pmtiles',
    'regions.pmtiles',
    'planet.pmtiles',
    'world-low.pmtiles',
  ];
  for (const name of localNames) urls.push(`/tiles/${name}`);
  for (const name of localNames) urls.push(`${apiBase}/api/tiles/${name}`);
  return Array.from(new Set(urls));
}

async function probeArchive(url: string): Promise<LoadedArchive | null> {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return null;
    const contentType = head.headers.get('content-type') || '';
    if (contentType.includes('text/html')) return null;
    const pmtiles = new PMTiles(url);
    const header = await pmtiles.getHeader();
    return { url, pmtiles, header };
  } catch {
    return null;
  }
}

export async function ensureTileArchives(): Promise<LoadedArchive[]> {
  if (!archivesPromise) {
    archivesPromise = (async () => {
      const results = await Promise.all(candidateArchiveUrls().map(probeArchive));
      loadedArchives = results.filter((a): a is LoadedArchive => a !== null);
      // Prefer higher maxZoom archives (regional detail) before low-zoom global archives
      loadedArchives.sort((a, b) => b.header.maxZoom - a.header.maxZoom);
      return loadedArchives;
    })();
  }
  return archivesPromise;
}

async function ensureFallbackTemplate(): Promise<string | null> {
  if (fallbackTemplate) return fallbackTemplate;
  if (!fallbackTemplatePromise) {
    fallbackTemplatePromise = fetch(OPENFREEMAP_TILEJSON)
      .then((r) => (r.ok ? r.json() : null))
      .then((meta) => {
        fallbackTemplate = meta?.tiles?.[0] ?? null;
        return fallbackTemplate;
      })
      .catch(() => {
        fallbackTemplatePromise = null;
        return null;
      });
  }
  return fallbackTemplatePromise;
}

function cachePut(key: string, buf: ArrayBuffer) {
  if (rawCache.has(key)) rawCache.delete(key);
  else if (rawCache.size >= MAX_CACHE_TILES) {
    const oldest = rawCache.keys().next().value;
    if (oldest) rawCache.delete(oldest);
  }
  rawCache.set(key, buf);
}

async function getBaseLowZoomTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ArrayBuffer | null> {
  const key = `base:${z}/${x}/${y}`;
  const cached = rawCache.get(key);
  if (cached) {
    rawCache.delete(key);
    rawCache.set(key, cached);
    return cached;
  }
  const archives = await ensureTileArchives();
  // Prefer global low-zoom archive (e.g. world-low.pmtiles, maxZoom <= 8)
  const lowArcs = archives.filter((a) => a.header.maxZoom <= 8);
  for (const arc of lowArcs.length ? lowArcs : archives) {
    if (!archiveMayContain(arc.header, z, x, y)) continue;
    try {
      const res = await arc.pmtiles.getZxy(z, x, y, signal);
      if (res?.data && res.data.byteLength > 0) {
        const buf: ArrayBuffer = res.data;
        cachePut(key, buf);
        return buf;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Unified OpenMapTiles vector tile getter shared by 2D MapLibre and 3D GlobalEarthStream.
 * 1. In-memory LRU cache
 * 2. Local / self-hosted PMTiles archives (via HTTP Range)
 * 3. Optional OpenFreeMap fallback (skipped when offlineOnly is true)
 */
export async function getVectorTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ArrayBuffer | null> {
  const key = `${Number(offlineOnly)}:${z}/${x}/${y}`;
  const cached = rawCache.get(key);
  if (cached) {
    rawCache.delete(key);
    rawCache.set(key, cached);
    return cached;
  }

  const pending = inFlightTiles.get(key);
  if (pending) return pending;

  const task = (async (): Promise<ArrayBuffer | null> => {
    const archives = await ensureTileArchives();
    for (const arc of archives) {
      if (!archiveMayContain(arc.header, z, x, y)) continue;
      try {
        const res = await arc.pmtiles.getZxy(z, x, y, signal);
        if (res?.data && res.data.byteLength > 0) {
          const buf: ArrayBuffer = res.data;
          cachePut(key, buf);
          return buf;
        }
      } catch {
        // Try next archive or fallback
      }
    }

    if (offlineOnly) return null;

    const tpl = await ensureFallbackTemplate();
    if (!tpl) return null;

    const timeoutCtrl = new AbortController();
    const timer = window.setTimeout(() => timeoutCtrl.abort(), 4500);
    const onParentAbort = () => timeoutCtrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const url = tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const resp = await fetch(url, { signal: timeoutCtrl.signal });
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      if (buf.byteLength > 0) cachePut(key, buf);
      return buf;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  })().finally(() => {
    inFlightTiles.delete(key);
  });

  inFlightTiles.set(key, task);
  return task;
}

// Pre-warm tile archives and OpenFreeMap metadata on idle so opening the map (M) feels instant
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    void ensureTileArchives();
    if (!offlineOnly) void ensureFallbackTemplate();
  }, 1200);
}

export function getTileSourceAttribution(): string {
  const hasLocal = loadedArchives.length > 0;
  if (hasLocal && offlineOnly) return '本地 PMTiles · © OpenStreetMap contributors';
  if (hasLocal) return '本地 PMTiles + OpenFreeMap · © OpenStreetMap contributors';
  if (offlineOnly) return '离线模式（未检测到本地 PMTiles）';
  return '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors';
}

let protocolRegistered = false;

export function registerWorldTileProtocol(ml: typeof maplibregl) {
  if (protocolRegistered) return;
  protocolRegistered = true;
  ml.addProtocol('ws-tiles', async (params: { url: string }, abortController: AbortController) => {
    const m = params.url.match(/^ws-tiles:\/\/(?:(base|detail)\/)?(\d+)\/(\d+)\/(\d+)/);
    if (!m) return { data: new Uint8Array(0) };
    const mode = m[1] || 'detail';
    const z = Number(m[2]);
    const x = Number(m[3]);
    const y = Number(m[4]);
    const buf =
      mode === 'base'
        ? await getBaseLowZoomTile(z, x, y, abortController.signal)
        : await getVectorTile(z, x, y, abortController.signal);
    if (!buf) {
      // Throw 404-like error so MapLibre preserves parent overzoomed tiles instead of blanking out
      throw new Error(`Tile ${mode}/${z}/${x}/${y} unavailable`);
    }
    // Slice a copy because MapLibre transfers the ArrayBuffer to its Web Worker
    return { data: new Uint8Array(buf.slice(0)) };
  });
}

/**
 * Stylized sunlit low-poly architectural maquette vector style tailored to WorldSandbox's 3D palette.
 * Dual-source architecture:
 * - `world-base` (z0..6 local world-low.pmtiles): instant global overzoomed backdrop so panning anywhere never blanks.
 * - `world` (z0..14 local city PMTiles + OpenFreeMap): high-detail streets, buildings, water, parks, and labels.
 */
export function createPastelMapStyle(offline: boolean): maplibregl.StyleSpecification {
  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#f3eee4' },
    },
    // Always-available global low-zoom fallback layers (overzoomed seamlessly at any zoom)
    {
      id: 'base-landcover',
      type: 'fill',
      source: 'world-base',
      'source-layer': 'landcover',
      filter: ['in', 'class', 'wood', 'grass', 'wetland'],
      paint: { 'fill-color': '#c7dfb0', 'fill-opacity': 0.65 },
    },
    {
      id: 'base-water',
      type: 'fill',
      source: 'world-base',
      'source-layer': 'water',
      paint: { 'fill-color': '#8ec4de' },
    },
    {
      id: 'base-boundary',
      type: 'line',
      source: 'world-base',
      'source-layer': 'boundary',
      filter: ['==', 'admin_level', 2],
      paint: {
        'line-color': '#b5ab98',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 1.4],
        'line-dasharray': [4, 2.5],
      },
    },
    {
      id: 'base-road',
      type: 'line',
      source: 'world-base',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
      paint: {
        'line-color': '#e8d7b8',
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 1.4],
      },
    },
    // High-detail global + regional vector layers
    {
      id: 'landuse-residential',
      type: 'fill',
      source: 'world',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'residential', 'suburb', 'neighbourhood', 'commercial'],
      paint: { 'fill-color': '#ede6d8', 'fill-opacity': 0.72 },
    },
    {
      id: 'landcover-wood',
      type: 'fill',
      source: 'world',
      'source-layer': 'landcover',
      filter: ['in', 'class', 'wood', 'grass', 'wetland'],
      paint: { 'fill-color': '#c3ddaa', 'fill-opacity': 0.85 },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'world',
      'source-layer': 'park',
      paint: { 'fill-color': '#b1d392', 'fill-opacity': 0.9 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'world',
      'source-layer': 'water',
      paint: { 'fill-color': '#8ec4de' },
    },
    {
      id: 'water-outline',
      type: 'line',
      source: 'world',
      'source-layer': 'water',
      paint: {
        'line-color': '#74aecb',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.4, 15, 1.5],
      },
    },
    {
      id: 'waterway',
      type: 'line',
      source: 'world',
      'source-layer': 'waterway',
      paint: {
        'line-color': '#86bed9',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.9, 15, 3.4],
      },
    },
    {
      id: 'boundary-country',
      type: 'line',
      source: 'world',
      'source-layer': 'boundary',
      filter: ['==', 'admin_level', 2],
      paint: {
        'line-color': '#b5ab98',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 1.5],
        'line-dasharray': [4, 2.5],
      },
    },
    {
      id: 'building-shadow',
      type: 'fill',
      source: 'world',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-color': '#b8c3cf',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.0, 15, 0.36],
        'fill-translate': [2.2, 2.4],
      },
    },
    {
      id: 'building',
      type: 'fill',
      source: 'world',
      'source-layer': 'building',
      minzoom: 13,
      paint: {
        'fill-color': '#e2d7c5',
        'fill-outline-color': '#cbbca6',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.3, 14.5, 0.92],
      },
    },
    {
      id: 'road-minor-casing',
      type: 'line',
      source: 'world',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', 'class', 'minor', 'service', 'track', 'path'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#d7cebe',
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.3, 16, 6.2],
      },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'world',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', 'class', 'minor', 'service', 'track', 'path'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#fdfbf6',
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.75, 16, 4.5],
      },
    },
    {
      id: 'road-major-casing',
      type: 'line',
      source: 'world',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'primary', 'secondary', 'tertiary', 'trunk', 'motorway'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#d4be98',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.9, 12, 3.4, 16, 10.4],
      },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'world',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'primary', 'secondary', 'tertiary', 'trunk', 'motorway'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'class'], ['motorway', 'trunk'], '#f1cb7d', '#fffdf8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.45, 12, 2.2, 16, 7.8],
      },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'world',
      'source-layer': 'transportation',
      minzoom: 10,
      filter: ['==', 'class', 'rail'],
      paint: {
        'line-color': '#a8a298',
        'line-width': 1.25,
        'line-dasharray': [4, 3],
      },
    },
  ];

  // Add crisp road & place labels when glyphs are available
  if (!offline) {
    layers.push(
      {
        id: 'road-label',
        type: 'symbol',
        source: 'world',
        'source-layer': 'transportation_name',
        minzoom: 13.5,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:zh'], ['get', 'name'], ['get', 'name:latin']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 17, 12.5],
        },
        paint: {
          'text-color': '#5c6661',
          'text-halo-color': '#faf9f5',
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'place-city',
        type: 'symbol',
        source: 'world',
        'source-layer': 'place',
        filter: ['in', 'class', 'city', 'town', 'country', 'state'],
        layout: {
          'text-field': ['coalesce', ['get', 'name:zh'], ['get', 'name'], ['get', 'name:latin']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['match', ['get', 'class'], 'country', 13, 'city', 12.5, 10.5],
        },
        paint: {
          'text-color': '#3f504a',
          'text-halo-color': '#f7f5ef',
          'text-halo-width': 1.6,
        },
      }
    );
  }

  return {
    version: 8,
    ...(offline ? {} : { glyphs: OPENFREEMAP_GLYPHS }),
    sources: {
      'world-base': {
        type: 'vector',
        tiles: ['ws-tiles://base/{z}/{x}/{y}'],
        minzoom: 0,
        maxzoom: 6,
      },
      world: {
        type: 'vector',
        tiles: ['ws-tiles://detail/{z}/{x}/{y}'],
        minzoom: 0,
        maxzoom: 14,
      },
    },
    layers,
  };
}
