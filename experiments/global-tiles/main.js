import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;

const PRESETS = [
  { id: 'shanghai', name: '上海 陆家嘴', lat: 31.2397, lon: 121.4997 },
  { id: 'tokyo', name: '东京 涩谷', lat: 35.6595, lon: 139.7016 },
  { id: 'paris', name: '巴黎 埃菲尔', lat: 48.8584, lon: 2.2945 },
  { id: 'nyc', name: '纽约 曼哈顿', lat: 40.758, lon: -73.9855 },
  { id: 'tsinghua', name: '北京 清华园', lat: 40.002, lon: 116.326 },
  { id: 'london', name: '伦敦 泰晤士', lat: 51.5033, lon: -0.1195 },
  { id: 'amsterdam', name: '阿姆斯特丹', lat: 52.37073, lon: 4.88943 },
  { id: 'mongkok', name: '香港 旺角', lat: 22.3253, lon: 114.1634 },
];

const $ = (id) => document.getElementById(id);

// ---------- Three.js Scene (Daylight Unfinished Clay White Aesthetic) ----------
const canvas = $('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#c8e0f0');
scene.fog = new THREE.FogExp2('#d5e6f2', 0.00072);

const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 1, 6000);
camera.position.set(420, 320, 520);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 40;
controls.maxDistance = 2400;

const sun = new THREE.DirectionalLight('#fff0d6', 2.05);
sun.position.set(-480, 620, 360);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, far: 2400 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 1.2;
scene.add(sun, new THREE.HemisphereLight('#d9eeff', '#cfd5de', 1.35));

const groundPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(8000, 8000),
  new THREE.MeshLambertMaterial({ color: '#e9e6de' })
);
groundPlane.rotation.x = -Math.PI / 2;
groundPlane.position.y = -0.3;
groundPlane.receiveShadow = true;
scene.add(groundPlane);

const tileGroup = new THREE.Group();
scene.add(tileGroup);

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- Web Mercator Tile Math ----------
function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latR = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(latR)) / Math.PI) / 2) * n);
  return { x, y };
}

function tileMetersSize(lat, z) {
  const earthCircumference = 40075016.686;
  return (earthCircumference * Math.cos((lat * Math.PI) / 180)) / (2 ** z);
}

function tilePixelToLocal(px, py, extent, tileSizeMeters, offsetX, offsetZ) {
  return [
    (px / extent - 0.5) * tileSizeMeters + offsetX,
    (py / extent - 0.5) * tileSizeMeters + offsetZ,
  ];
}

// ---------- OpenFreeMap Fetching & Caching ----------
let tileTemplate = null;
const rawCache = new Map(); // "z/x/y" -> ArrayBuffer

async function ensureTileTemplate() {
  if (tileTemplate) return tileTemplate;
  const r = await fetch(TILEJSON_URL);
  if (!r.ok) throw new Error('OpenFreeMap TileJSON failed: ' + r.status);
  const meta = await r.json();
  tileTemplate = meta.tiles[0];
  return tileTemplate;
}

async function fetchTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (rawCache.has(key)) {
    return { buf: rawCache.get(key), cached: true, fetchMs: 0 };
  }
  const tpl = await ensureTileTemplate();
  const url = tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const t0 = performance.now();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Tile ${key} HTTP ${r.status}`);
  const buf = await r.arrayBuffer();
  rawCache.set(key, buf);
  return { buf, cached: false, fetchMs: Math.round(performance.now() - t0) };
}

// ---------- Fast Extrusion into Minimal Draw Calls ----------
const ROAD_WIDTH = {
  motorway: 16,
  trunk: 13,
  primary: 11,
  secondary: 9,
  tertiary: 7.5,
  minor: 5.5,
  service: 4.0,
  path: 2.2,
};

function signedArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i].x * ring[i + 1].y - ring[i + 1].x * ring[i].y;
  }
  return s * 0.5;
}

function buildFlatRingsFromFeature(rings, extent, tileSizeM, yVal) {
  const verts = [];
  if (!rings.length) return verts;
  const toPt = (p) => tilePixelToLocal(p.x, p.y, extent, tileSizeM, 0, 0);

  // Use Three.js triangulateShape for outer ring (first) + holes
  const outerRaw = rings[0].slice(0, rings[0].length > 1 && rings[0][0].x === rings[0].at(-1).x && rings[0][0].y === rings[0].at(-1).y ? -1 : undefined);
  if (outerRaw.length < 3) return verts;
  const outer = outerRaw.map((p) => {
    const [lx, lz] = toPt(p);
    return new THREE.Vector2(lx, lz);
  });
  const holes = [];
  for (let h = 1; h < rings.length; h++) {
    const hr = rings[h].slice(0, rings[h].length > 1 && rings[h][0].x === rings[h].at(-1).x && rings[h][0].y === rings[h].at(-1).y ? -1 : undefined);
    if (hr.length >= 3) {
      holes.push(
        hr.map((p) => {
          const [lx, lz] = toPt(p);
          return new THREE.Vector2(lx, lz);
        })
      );
    }
  }
  try {
    const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
    const allPts = [...outer, ...holes.flat()];
    for (const [a, b, c] of tris) {
      const pa = allPts[a], pb = allPts[b], pc = allPts[c];
      verts.push(pa.x, yVal, pa.y, pb.x, yVal, pb.y, pc.x, yVal, pc.y);
    }
  } catch {
    // skip invalid polygon
  }
  return verts;
}

function buildExtrudedBuildings(layer, tileSizeM) {
  const pos = [];
  const col = [];
  let buildingCount = 0;

  for (let fi = 0; fi < layer.length; fi++) {
    const feat = layer.feature(fi);
    if (feat.type !== 3) continue; // Polygon only
    const props = feat.properties || {};
    if (props.hide_3d) continue;

    const minH = Number(props.render_min_height) || 0;
    let h = Number(props.render_height) || 0;
    if (h <= minH) h = minH + 9 + (fi % 4) * 3.5; // realistic default if height missing

    const rings = feat.loadGeometry();
    const extent = feat.extent || 4096;
    if (!rings || !rings.length) continue;

    // Subtle matte clay-white palette variation (matches our "未竟" exhibition poster!)
    const shade = 0.89 + ((fi * 37) % 11) * 0.008;
    const roofR = shade * 0.99;
    const roofG = shade * 0.985;
    const roofB = shade * 0.975;
    const wallR = shade * 0.955;
    const wallG = shade * 0.955;
    const wallB = shade * 0.965;

    // Split into simple outer+hole groups (MVT multi-polygons: outer has positive area)
    const groups = [];
    for (const ring of rings) {
      if (ring.length < 4) continue;
      if (signedArea(ring) > 0 || !groups.length) groups.push([ring]);
      else groups[groups.length - 1].push(ring);
    }

    for (const grp of groups) {
      // Side walls
      for (const ring of grp) {
        for (let i = 0; i < ring.length - 1; i++) {
          const [x0, z0] = tilePixelToLocal(ring[i].x, ring[i].y, extent, tileSizeM, 0, 0);
          const [x1, z1] = tilePixelToLocal(ring[i + 1].x, ring[i + 1].y, extent, tileSizeM, 0, 0);
          if (Math.hypot(x1 - x0, z1 - z0) < 0.25) continue;
          // 2 triangles for wall quad
          pos.push(
            x0, minH, z0, x1, minH, z1, x1, h, z1,
            x0, minH, z0, x1, h, z1, x0, h, z0
          );
          // Slight ground-contact AO darkening on bottom vertices
          const ao = 0.84;
          col.push(
            wallR * ao, wallG * ao, wallB * ao,
            wallR * ao, wallG * ao, wallB * ao,
            wallR, wallG, wallB,
            wallR * ao, wallG * ao, wallB * ao,
            wallR, wallG, wallB,
            wallR, wallG, wallB
          );
        }
      }
      // Roof cap
      const roofVerts = buildFlatRingsFromFeature(grp, extent, tileSizeM, h);
      for (let i = 0; i < roofVerts.length; i += 3) {
        pos.push(roofVerts[i], roofVerts[i + 1], roofVerts[i + 2]);
        col.push(roofR, roofG, roofB);
      }
      buildingCount++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, buildingCount, tris: pos.length / 9 };
}

function buildFlatLayer(layer, tileSizeM, yVal, color, filterFn) {
  const pos = [];
  for (let fi = 0; fi < layer.length; fi++) {
    const feat = layer.feature(fi);
    if (feat.type !== 3) continue;
    if (filterFn && !filterFn(feat.properties || {})) continue;
    const rings = feat.loadGeometry();
    const extent = feat.extent || 4096;
    const groups = [];
    for (const ring of rings) {
      if (ring.length < 4) continue;
      if (signedArea(ring) > 0 || !groups.length) groups.push([ring]);
      else groups[groups.length - 1].push(ring);
    }
    for (const grp of groups) {
      pos.push(...buildFlatRingsFromFeature(grp, extent, tileSizeM, yVal));
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

function buildRoads(layer, tileSizeM) {
  const pos = [];
  for (let fi = 0; fi < layer.length; fi++) {
    const feat = layer.feature(fi);
    if (feat.type !== 2) continue; // LineString only
    const cls = feat.properties?.class || 'minor';
    const hw = (ROAD_WIDTH[cls] || 4.0) * 0.5;
    const extent = feat.extent || 4096;
    const lines = feat.loadGeometry();
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const [x1, z1] = tilePixelToLocal(line[i - 1].x, line[i - 1].y, extent, tileSizeM, 0, 0);
        const [x2, z2] = tilePixelToLocal(line[i].x, line[i].y, extent, tileSizeM, 0, 0);
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 0.4) continue;
        const nx = (-(z2 - z1) / len) * hw;
        const nz = ((x2 - x1) / len) * hw;
        pos.push(
          x1 + nx, 0.14, z1 + nz,
          x1 - nx, 0.14, z1 - nz,
          x2 + nx, 0.14, z2 + nz,
          x2 + nx, 0.14, z2 + nz,
          x1 - nx, 0.14, z1 - nz,
          x2 - nx, 0.14, z2 - nz
        );
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#d5d2cc', side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

function clearTileGroup() {
  while (tileGroup.children.length) {
    const child = tileGroup.children.pop();
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }
}

let activeId = 'shanghai';
let lastMetrics = null;

async function flyTo(name, lat, lon, id = '') {
  activeId = id;
  updatePresetButtons();
  $('cityTitle').textContent = name;
  $('citySub').textContent = `${lat.toFixed(4)}°, ${lon.toFixed(4)}° · OpenFreeMap z${ZOOM} 白模流式加载`;
  $('loading').hidden = false;
  $('loadingText').textContent = `正在拉取「${name}」矢量瓦片…`;
  $('statsBadge').textContent = '拉取中…';

  try {
    const { x, y } = lonLatToTile(lon, lat, ZOOM);
    const { buf, cached, fetchMs } = await fetchTile(ZOOM, x, y);
    const tDecode = performance.now();
    const vt = new VectorTile(new Pbf(buf));
    const tileSizeM = tileMetersSize(lat, ZOOM);

    clearTileGroup();
    if (vt.layers.park) {
      const park = buildFlatLayer(vt.layers.park, tileSizeM, 0.05, '#c8daa8');
      if (park) tileGroup.add(park);
    }
    if (vt.layers.landcover) {
      const green = buildFlatLayer(
        vt.layers.landcover,
        tileSizeM,
        0.04,
        '#c5d8a5',
        (p) => p.class === 'grass' || p.class === 'wood'
      );
      if (green) tileGroup.add(green);
    }
    if (vt.layers.water) {
      const water = buildFlatLayer(vt.layers.water, tileSizeM, 0.09, '#76b4cf');
      if (water) tileGroup.add(water);
    }
    if (vt.layers.transportation) {
      const roads = buildRoads(vt.layers.transportation, tileSizeM);
      if (roads) tileGroup.add(roads);
    }
    let bStats = { buildingCount: 0, tris: 0 };
    if (vt.layers.building) {
      const res = buildExtrudedBuildings(vt.layers.building, tileSizeM);
      tileGroup.add(res.mesh);
      bStats = res;
    }
    const decodeMs = Math.round(performance.now() - tDecode);

    // Aim camera cleanly at the district
    controls.target.set(0, 24, 0);
    camera.position.set(tileSizeM * 0.28, tileSizeM * 0.22, tileSizeM * 0.34);
    controls.update();

    lastMetrics = {
      name,
      tile: `${ZOOM}/${x}/${y}`,
      kb: Math.round(buf.byteLength / 1024),
      cached,
      fetchMs,
      decodeMs,
      tileSizeM: Math.round(tileSizeM),
      buildings: bStats.buildingCount,
      tris: bStats.tris,
      calls: renderer.info.render.calls,
    };
    $('statsBadge').textContent = cached ? '缓存 0 ms' : `${fetchMs} ms`;
    $('metrics').textContent =
      `瓦片 ${lastMetrics.tile} (${lastMetrics.tileSizeM}m × ${lastMetrics.tileSizeM}m)\n` +
      `体积 ${lastMetrics.kb} KB · 网络 ${fetchMs} ms · 挤出 ${decodeMs} ms\n` +
      `建筑 ${bStats.buildingCount.toLocaleString()} 栋 · ${bStats.tris.toLocaleString()} 三角面`;
  } catch (err) {
    $('statsBadge').textContent = '失败';
    $('metrics').textContent = `加载失败：${err.message}`;
  } finally {
    $('loading').hidden = true;
  }
}

// ---------- UI Wiring ----------
const presetsEl = $('presets');
function updatePresetButtons() {
  presetsEl.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.id === activeId);
  });
}
for (const p of PRESETS) {
  const btn = document.createElement('button');
  btn.textContent = p.name;
  btn.dataset.id = p.id;
  btn.onclick = () => flyTo(p.name, p.lat, p.lon, p.id);
  presetsEl.appendChild(btn);
}

$('coordForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('coordInput').value.trim();
  const m = raw.match(/(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)/);
  if (!m) {
    $('metrics').textContent = '请输入格式如：31.2397, 121.4997';
    return;
  }
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  flyTo(`自定义坐标`, lat, lon, '');
});

window.__globalTiles = {
  flyTo,
  getMetrics: () => ({ ...lastMetrics, calls: renderer.info.render.calls }),
};

// ---------- Loop & Boot ----------
let last = performance.now();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  const now = performance.now();
  if (now - last > 800 && lastMetrics) {
    $('metrics').textContent =
      `瓦片 ${lastMetrics.tile} (${lastMetrics.tileSizeM}m × ${lastMetrics.tileSizeM}m)\n` +
      `体积 ${lastMetrics.kb} KB · 网络 ${lastMetrics.fetchMs} ms · 挤出 ${lastMetrics.decodeMs} ms\n` +
      `建筑 ${lastMetrics.buildings.toLocaleString()} 栋 · ${lastMetrics.tris.toLocaleString()} 面 · ${renderer.info.render.calls} 绘制`;
    last = now;
  }
});

flyTo(PRESETS[0].name, PRESETS[0].lat, PRESETS[0].lon, PRESETS[0].id);
