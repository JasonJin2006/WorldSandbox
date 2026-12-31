import * as THREE from 'three';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Map2DContext, RegionController, RegionLandmark, RegionViewPreset } from './types';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;

import { GLOBAL_PRESETS } from './global-presets';
export { GLOBAL_PRESETS, type GlobalCityPreset } from './global-presets';
const ROAD_WIDTH: Record<string, number> = {
  motorway: 16,
  trunk: 13,
  primary: 11,
  secondary: 9,
  tertiary: 7.5,
  minor: 5.5,
  service: 4.0,
  path: 2.2,
};

function lonLatToTile(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latR = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(latR)) / Math.PI) / 2) * n);
  return { x, y };
}

function tileMetersSize(lat: number, z: number): number {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

function signedArea(ring: { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i].x * ring[i + 1].y - ring[i + 1].x * ring[i].y;
  }
  return s * 0.5;
}

function toLocal(px: number, py: number, extent: number, tileSizeM: number): [number, number] {
  return [(px / extent - 0.5) * tileSizeM, (py / extent - 0.5) * tileSizeM];
}

function triangulateFlatRings(
  rings: { x: number; y: number }[][],
  extent: number,
  tileSizeM: number,
  yVal: number
): number[] {
  const verts: number[] = [];
  if (!rings.length) return verts;
  const stripClose = (r: { x: number; y: number }[]) =>
    r.length > 1 && r[0].x === r[r.length - 1].x && r[0].y === r[r.length - 1].y ? r.slice(0, -1) : r;
  const outerRaw = stripClose(rings[0]);
  if (outerRaw.length < 3) return verts;
  const outer = outerRaw.map((p) => {
    const [lx, lz] = toLocal(p.x, p.y, extent, tileSizeM);
    return new THREE.Vector2(lx, lz);
  });
  const holes: THREE.Vector2[][] = [];
  for (let h = 1; h < rings.length; h++) {
    const hr = stripClose(rings[h]);
    if (hr.length >= 3) {
      holes.push(
        hr.map((p) => {
          const [lx, lz] = toLocal(p.x, p.y, extent, tileSizeM);
          return new THREE.Vector2(lx, lz);
        })
      );
    }
  }
  try {
    const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
    const allPts = [...outer, ...holes.flat()];
    for (const [a, b, c] of tris) {
      const pa = allPts[a];
      const pb = allPts[b];
      const pc = allPts[c];
      verts.push(pa.x, yVal, pa.y, pb.x, yVal, pb.y, pc.x, yVal, pc.y);
    }
  } catch {
    // skip invalid polygons
  }
  return verts;
}

export class GlobalWhiteboxRegion implements RegionController {
  readonly regionId = 'global-whitebox';
  readonly group = new THREE.Group();
  readonly moveSpeed = 28;
  readonly characterScale = 1.6;

  views: RegionViewPreset = {
    overview: { pos: [420, 320, 520], target: [0, 24, 0] },
    street: { pos: [0, 12, 80], target: [0, 8, -20] },
  };

  landmarks: RegionLandmark[] = GLOBAL_PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    subtitle: `${p.country} · 实时白模`,
    x: 0,
    z: 0,
    kind: 'landmark',
  }));

  currentName = GLOBAL_PRESETS[0].name;
  currentLat = GLOBAL_PRESETS[0].lat;
  currentLon = GLOBAL_PRESETS[0].lon;
  currentMeta = 'OpenFreeMap z14 未竟白模骨架';

  onShadowDirty?: () => void;

  private tileTemplate: string | null = null;
  private rawCache = new Map<string, ArrayBuffer>();
  private tileGroup = new THREE.Group();
  private loadedKey = '';
  private lastTileSizeM = 1800;

  // Lightweight 2D snapshot for map preview
  private mapRoads: [number, number][][] = [];
  private mapWaters: { x: number; z: number }[][] = [];
  private mapParks: { x: number; z: number }[][] = [];
  private mapFootprints: { x: number; z: number }[][] = [];

  constructor() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000),
      new THREE.MeshLambertMaterial({ color: '#e9e6de' })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.35;
    ground.receiveShadow = true;
    this.group.add(ground, this.tileGroup);
  }

  private async ensureTemplate(): Promise<string> {
    if (this.tileTemplate) return this.tileTemplate;
    const r = await fetch(TILEJSON_URL);
    if (!r.ok) throw new Error('OpenFreeMap TileJSON HTTP ' + r.status);
    const meta = await r.json();
    this.tileTemplate = meta.tiles[0];
    return this.tileTemplate!;
  }

  async setTarget(name: string, lat: number, lon: number) {
    this.currentName = name;
    this.currentLat = lat;
    this.currentLon = lon;
    await this.loadTarget();
  }

  async load() {
    await this.loadTarget();
  }

  private clearTileGroup() {
    while (this.tileGroup.children.length) {
      const child = this.tileGroup.children.pop() as THREE.Mesh;
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material?.dispose();
    }
  }

  private async loadTarget() {
    const { x, y } = lonLatToTile(this.currentLon, this.currentLat, ZOOM);
    const key = `${ZOOM}/${x}/${y}`;
    if (key === this.loadedKey && this.tileGroup.children.length > 0) return;

    const tpl = await this.ensureTemplate();
    let buf = this.rawCache.get(key);
    let fetchMs = 0;
    if (!buf) {
      const url = tpl.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
      const t0 = performance.now();
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`全球瓦片 ${key} HTTP ${resp.status}`);
      buf = await resp.arrayBuffer();
      this.rawCache.set(key, buf);
      fetchMs = Math.round(performance.now() - t0);
    }

    const tDec = performance.now();
    const vt = new VectorTile(new PbfReader(buf));
    const tileSizeM = tileMetersSize(this.currentLat, ZOOM);
    this.lastTileSizeM = tileSizeM;

    this.clearTileGroup();
    this.mapRoads = [];
    this.mapWaters = [];
    this.mapParks = [];
    this.mapFootprints = [];

    const addFlat = (layer: any, yVal: number, color: string, store?: { x: number; z: number }[][], filter?: (p: any) => boolean) => {
      if (!layer) return;
      const pos: number[] = [];
      for (let fi = 0; fi < layer.length; fi++) {
        const feat = layer.feature(fi);
        if (feat.type !== 3) continue;
        if (filter && !filter(feat.properties || {})) continue;
        const rings = feat.loadGeometry();
        const extent = feat.extent || 4096;
        const groups: any[] = [];
        for (const ring of rings) {
          if (ring.length < 4) continue;
          if (signedArea(ring) > 0 || !groups.length) groups.push([ring]);
          else groups[groups.length - 1].push(ring);
        }
        for (const grp of groups) {
          pos.push(...triangulateFlatRings(grp, extent, tileSizeM, yVal));
          if (store && grp[0].length <= 60) {
            store.push(
              grp[0].map((p: any) => {
                const [lx, lz] = toLocal(p.x, p.y, extent, tileSizeM);
                return { x: lx, z: lz };
              })
            );
          }
        }
      }
      if (!pos.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      m.receiveShadow = true;
      this.tileGroup.add(m);
    };

    addFlat(vt.layers.park, 0.05, '#c8daa8', this.mapParks);
    addFlat(vt.layers.landcover, 0.04, '#c5d8a5', this.mapParks, (p) => p.class === 'grass' || p.class === 'wood');
    addFlat(vt.layers.water, 0.09, '#76b4cf', this.mapWaters);

    // Roads
    if (vt.layers.transportation) {
      const layer = vt.layers.transportation;
      const pos: number[] = [];
      for (let fi = 0; fi < layer.length; fi++) {
        const feat = layer.feature(fi);
        if (feat.type !== 2) continue;
        const cls = String(feat.properties?.class || 'minor');
        const hw = (ROAD_WIDTH[cls] || 4.0) * 0.5;
        const extent = feat.extent || 4096;
        for (const line of feat.loadGeometry()) {
          if (cls === 'primary' || cls === 'secondary' || cls === 'trunk' || cls === 'motorway') {
            this.mapRoads.push(line.map((p: any) => toLocal(p.x, p.y, extent, tileSizeM)));
          }
          for (let i = 1; i < line.length; i++) {
            const [x1, z1] = toLocal(line[i - 1].x, line[i - 1].y, extent, tileSizeM);
            const [x2, z2] = toLocal(line[i].x, line[i].y, extent, tileSizeM);
            const len = Math.hypot(x2 - x1, z2 - z1);
            if (len < 0.4) continue;
            const nx = (-(z2 - z1) / len) * hw;
            const nz = ((x2 - x1) / len) * hw;
            pos.push(
              x1 + nx, 0.14, z1 + nz, x1 - nx, 0.14, z1 - nz, x2 + nx, 0.14, z2 + nz,
              x2 + nx, 0.14, z2 + nz, x1 - nx, 0.14, z1 - nz, x2 - nx, 0.14, z2 - nz
            );
          }
        }
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#d5d2cc', side: THREE.DoubleSide }));
        m.receiveShadow = true;
        this.tileGroup.add(m);
      }
    }

    // Matte clay-white buildings
    let bCount = 0;
    if (vt.layers.building) {
      const layer = vt.layers.building;
      const pos: number[] = [];
      const col: number[] = [];
      for (let fi = 0; fi < layer.length; fi++) {
        const feat = layer.feature(fi);
        if (feat.type !== 3) continue;
        const props = feat.properties || {};
        if (props.hide_3d) continue;
        const minH = Number(props.render_min_height) || 0;
        let h = Number(props.render_height) || 0;
        if (h <= minH) h = minH + 9 + (fi % 4) * 3.5;
        const extent = feat.extent || 4096;
        const rings = feat.loadGeometry();
        const groups: any[] = [];
        for (const ring of rings) {
          if (ring.length < 4) continue;
          if (signedArea(ring) > 0 || !groups.length) groups.push([ring]);
          else groups[groups.length - 1].push(ring);
        }
        const shade = 0.89 + ((fi * 37) % 11) * 0.008;
        const wR = shade * 0.955;
        const wG = shade * 0.955;
        const wB = shade * 0.965;
        for (const grp of groups) {
          if (bCount < 1600) {
            this.mapFootprints.push(
              grp[0].map((p: any) => {
                const [lx, lz] = toLocal(p.x, p.y, extent, tileSizeM);
                return { x: lx, z: lz };
              })
            );
          }
          for (const ring of grp) {
            for (let i = 0; i < ring.length - 1; i++) {
              const [x0, z0] = toLocal(ring[i].x, ring[i].y, extent, tileSizeM);
              const [x1, z1] = toLocal(ring[i + 1].x, ring[i + 1].y, extent, tileSizeM);
              if (Math.hypot(x1 - x0, z1 - z0) < 0.25) continue;
              pos.push(x0, minH, z0, x1, minH, z1, x1, h, z1, x0, minH, z0, x1, h, z1, x0, h, z0);
              const ao = 0.84;
              col.push(
                wR * ao, wG * ao, wB * ao, wR * ao, wG * ao, wB * ao, wR, wG, wB,
                wR * ao, wG * ao, wB * ao, wR, wG, wB, wR, wG, wB
              );
            }
          }
          const roofVerts = triangulateFlatRings(grp, extent, tileSizeM, h);
          for (let i = 0; i < roofVerts.length; i += 3) {
            pos.push(roofVerts[i], roofVerts[i + 1], roofVerts[i + 2]);
            col.push(shade * 0.99, shade * 0.985, shade * 0.975);
          }
          bCount++;
        }
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        m.castShadow = true;
        m.receiveShadow = true;
        this.tileGroup.add(m);
      }
    }

    const decMs = Math.round(performance.now() - tDec);
    this.loadedKey = key;
    this.views = {
      overview: { pos: [tileSizeM * 0.28, tileSizeM * 0.22, tileSizeM * 0.34], target: [0, 24, 0] },
      street: { pos: [0, 12, 60], target: [0, 8, -40] },
    };
    this.currentMeta = `${bCount.toLocaleString()} 栋素白模 · ${Math.round(tileSizeM)}m 城区 · ${fetchMs ? fetchMs + 'ms' : '缓存'} / ${decMs}ms`;
    this.onShadowDirty?.();
  }

  setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  update(_nowSec: number, _cameraDistance: number) {
    // static whitebox district
  }

  async applyRevisions() {
    // future: overlay community-refined buildings onto global tiles
  }

  resolveMove(_prevX: number, _prevZ: number, nextX: number, nextZ: number) {
    // Infinite earth: no artificial box boundary!
    return { x: nextX, z: nextZ };
  }

  drawMap2D({ ctx, scale, toX, toY }: Map2DContext) {
    const fillPolys = (polys: { x: number; z: number }[][], fill: string) => {
      ctx.fillStyle = fill;
      for (const poly of polys) {
        if (poly.length < 3) continue;
        ctx.beginPath();
        poly.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
        ctx.closePath();
        ctx.fill();
      }
    };
    fillPolys(this.mapParks, '#cbe0aa');
    fillPolys(this.mapWaters, '#87c5e3');

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2.4, scale * 8);
    ctx.beginPath();
    for (const line of this.mapRoads) {
      line.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(toX(x), toY(z)) : ctx.lineTo(toX(x), toY(z))));
    }
    ctx.stroke();

    fillPolys(this.mapFootprints, '#e2dbd0');

  }

  worldFromMapClick(normX: number, normY: number) {
    return {
      x: (normX - 0.5) * this.lastTileSizeM,
      z: (normY - 0.5) * this.lastTileSizeM,
    };
  }
}
