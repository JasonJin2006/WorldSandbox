import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../../apps/web/public/regions/cn-hk-mongkok-osm.json');

// Exact sheet 11-NW-14C origin from tileset.json (center of our baked GLB is shifted slightly,
// so we fetch the tileset.json bounding box and project relative to the exact same local center!)
const TILESET_PATH = path.join(__dirname, '.cache', '11-NW-14C', 'tileset.json');
const tileset = JSON.parse(await fs.readFile(TILESET_PATH, 'utf8'));
const [originLon, originLat] = tileset.asset.extras.origin;

// From bake-hk-mongkok.mjs raw bounds BEFORE centering:
// X in tileset local meters roughly spans [-454, +400] around our GLB's center
// We will compute exact center offset from the cached tileset root boundingVolume!
const box = tileset.root.boundingVolume.box;
const cxOffset = box[0]; // -27.23
const cyOffset = box[1]; // +7.94

const DEG2RAD = Math.PI / 180;
const EARTH_A = 6378137.0;
const EARTH_E2 = 0.00669437999014;
const lat0 = originLat * DEG2RAD;
const sinLat = Math.sin(lat0);
const den = Math.sqrt(1 - EARTH_E2 * sinLat * sinLat);
const mx = (DEG2RAD * EARTH_A * Math.cos(lat0)) / den;
const my = (DEG2RAD * EARTH_A * (1 - EARTH_E2)) / (den * den * den);

// Map WGS-84 (lon, lat) -> our baked cn-hk-mongkok.glb local (x east, z south)
function toLocal(lon, lat) {
  const xEast = (lon - originLon) * mx - cxOffset;
  const yNorth = (lat - originLat) * my - cyOffset;
  return [Number(xEast.toFixed(2)), Number((-yNorth).toFixed(2))];
}

// Bounding box covering sheet 11-NW-14C (roughly 950m x 750m centered on Mong Kok)
const south = 22.3208;
const west = 114.1585;
const north = 22.3292;
const east = 114.1695;

const query = `
[out:json][timeout:25];
(
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|service|pedestrian|footway)$"](${south},${west},${north},${east});
  node["railway"="station"](${south},${west},${north},${east});
  node["railway"="subway_entrance"](${south},${west},${north},${east});
  node["name"~"朗豪坊|旺角|太子|奥海城|Olympian|Mong Kok|Prince Edward|Langham"](${south},${west},${north},${east});
);
out body;
>;
out skel qt;
`.trim();

console.log('Fetching Mong Kok OSM roads & MTR stations via Overpass...');
const tmpQuery = path.join(__dirname, '.cache', 'mongkok_overpass.ql');
const tmpResp = path.join(__dirname, '.cache', 'mongkok_overpass.json');
await fs.writeFile(tmpQuery, query, 'utf8');

await execFileAsync('curl.exe', [
  '-sSL', '--fail', '--max-time', '35',
  '-A', 'WorldSandboxBuilder/0.1 (local dev)',
  '-X', 'POST',
  '--data-urlencode', `data@${tmpQuery}`,
  '-o', tmpResp,
  'https://overpass-api.de/api/interpreter',
]);

const data = JSON.parse(await fs.readFile(tmpResp, 'utf8'));
const nodes = new Map();
for (const el of data.elements) {
  if (el.type === 'node') nodes.set(el.id, el);
}

const roads = [];
for (const el of data.elements) {
  if (el.type !== 'way' || !el.tags?.highway || !el.nodes) continue;
  const pts = [];
  for (const nid of el.nodes) {
    const n = nodes.get(nid);
    if (n) pts.push(toLocal(n.lon, n.lat));
  }
  if (pts.length >= 2) {
    roads.push({
      type: el.tags.highway,
      name: el.tags['name:zh'] || el.tags.name || '',
      pts,
    });
  }
}

// Curate clean fast-travel stations / landmarks from real OSM positions inside our district
const rawStations = [];
for (const el of data.elements) {
  if (el.type !== 'node' || !el.tags) continue;
  if (el.tags.railway === 'station' || el.tags.railway === 'subway_entrance') {
    const [x, z] = toLocal(el.lon, el.lat);
    if (Math.abs(x) <= 440 && Math.abs(z) <= 320) {
      rawStations.push({
        id: `mtr-${el.id}`,
        name: el.tags['name:zh'] || el.tags.name || (el.tags.ref ? `出口 ${el.tags.ref}` : '港铁站口'),
        kind: el.tags.railway === 'station' ? 'station' : 'entrance',
        x,
        z,
      });
    }
  }
}

// Deduplicate/limit entrances so the map stays clean & readable
const stations = [];
const seenKey = new Set();
for (const s of rawStations) {
  const k = `${Math.round(s.x / 60)},${Math.round(s.z / 60)}`;
  if (s.kind === 'station' || !seenKey.has(k)) {
    seenKey.add(k);
    stations.push(s);
  }
  if (stations.length >= 8) break;
}

// Ensure at least 4 well-spaced fast-travel stops exist even if entrances cluster
if (stations.length < 4) {
  const fallback = [
    { id: 'mk-west', name: '旺角西 · 朗豪坊', kind: 'station', x: -40, z: 30 },
    { id: 'mk-east', name: '旺角东站侧', kind: 'station', x: 240, z: -20 },
    { id: 'mk-north', name: '太子方向 · 弥敦道北', kind: 'station', x: -160, z: -180 },
    { id: 'mk-south', name: '油麻地方向 · 南广场', kind: 'station', x: 40, z: 210 },
  ];
  for (const f of fallback) {
    if (stations.length >= 5) break;
    if (!stations.some((s) => Math.hypot(s.x - f.x, s.z - f.z) < 90)) stations.push(f);
  }
}

const out = {
  attribution: '© OpenStreetMap contributors, ODbL 1.0',
  regionId: 'cn-hk-mongkok',
  roads,
  stations,
};

await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
await fs.writeFile(OUT_FILE, JSON.stringify(out), 'utf8');
const kb = ((await fs.stat(OUT_FILE)).size / 1024).toFixed(1);
console.log(`DONE! Wrote ${OUT_FILE} (${kb} KB | ${roads.length} roads | ${stations.length} MTR fast-travel points)`);
console.log('Stations:', stations.map((s) => `${s.name} (${s.x}, ${s.z})`).join(' | '));
