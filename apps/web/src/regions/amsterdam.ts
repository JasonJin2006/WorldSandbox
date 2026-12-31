import { StreetField } from './street-field';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { exportBuildingGlb, parseAndValidateGlb, type ParsedGlbGeometry } from '../glb';
import { distancePointToBbox3D, projectedScreenRatio } from '../tiles/tile-coord';
import type { WorldTileScheduler } from '../tiles/tile-scheduler';
import type {
  TileBbox3D,
  TileDebugBox,
  TileLifecycleState,
  TileLodLevel,
  TileProviderDebugSource,
} from '../tiles/tile-types';
import { AmsterdamLivingLayer } from './amsterdam-living';
import type { DynamicCollider } from '../collision';
import { deckTriangles } from './ams-deck.generated';
import { buildGround, WATER } from './amsterdam-ground';
import { finishFacades } from './amsterdam-facades';
import type { Map2DContext, RegionController, RegionLandmark, RegionViewPreset } from './types';
import { domainCenter, type OsmDesignDomain } from '../design-domains';
import {
  detectSharedSeams,
  exportBuildPackageZip,
  validateDomainMesh,
  type DomainValidationReport,
  type PackageManifest,
} from '../build-package';

interface TileManifestBuilding {
  id: string;
  parts: string[];
  year?: number;
  base?: number;
  area: number;
  anchor: [number, number, number];
  lod: { '2.2': [number, number, number]; '1.2': [number, number, number] };
  wall: string;
  roof: string;
  glb: string;
  bbox: TileBbox3D;
  nearOffset: number;
  nearCount: number;
  farOffset: number;
  farCount: number;
  orig22Offset: number;
  orig22Count: number;
}

interface TileManifestEntry {
  id: string;
  gx: number;
  gz: number;
  zoom: number;
  xyz: [number, number, number];
  gridBbox: [number, number, number, number];
  renderBbox: TileBbox3D;
  geoBbox: [number, number, number, number];
  center: [number, number, number];
  radius: number;
  buildingCount: number;
  layers: string[];
  resources: {
    near: { file: string; bytes: number; verts: number; tris: number };
    far: { file: string; bytes: number; verts: number; tris: number };
    orig22: { file: string; bytes: number; verts: number; tris: number };
  };
  buildings: TileManifestBuilding[];
}

interface AmsterdamTileManifest {
  version: string;
  regionId: string;
  pack: string;
  buildingCount: number;
  tileCount: number;
  spawn: [number, number, number];
  sources: any[];
  tiles: TileManifestEntry[];
}

export interface AmsBuilding {
  id: string;
  tileId: string;
  parts: string[];
  year?: number;
  area: number;
  anchor: [number, number, number];
  bbox: TileBbox3D;
  lod: { '2.2': [number, number, number]; '1.2': [number, number, number] };
  original: { '2.2'?: Float32Array; '1.2'?: Float32Array };
  paint: string;
  brick: string;
  blenderWall: string;
  blenderRoof: string;
  nearOffset: number;
  nearCount: number;
  farOffset: number;
  farCount: number;
  orig22Offset: number;
  orig22Count: number;
  end: number; // cumulative triangle index within its owning tile mesh
}

export interface AmsDraft {
  buildingId: string;
  heightScale: number;
  roofColor: string;
  note: string;
  glbBuffer?: ArrayBuffer;
  parsedGlb?: ParsedGlbGeometry;
}

interface MergedBuildingOverride {
  revisionId: string;
  author: string;
  heightScale: number;
  roofColor: string;
  parsedGlb?: ParsedGlbGeometry;
  note: string;
}

interface Collider2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  tris: Float32Array; // packed ax,az,bx,bz,cx,cz
}

interface AmsTileState {
  meta: TileManifestEntry;
  box3: THREE.Box3;
  centerVec: THREE.Vector3;
  buildings: AmsBuilding[];
  desiredLod: TileLodLevel;
  activeLod: TileLodLevel;
  state: TileLifecycleState;
  // Loaded binary buffers (independently fetchable & evictable)
  farPos: Float32Array | null;
  nearPos: Float32Array | null;
  nearCol: Uint8Array | null;
  nearSem: Uint8Array | null;
  nearPaneUV: Float32Array | null;
  orig22Pos: Float32Array | null;
  // GPU meshes (owned strictly by this tile)
  farMesh: THREE.Mesh | null;
  nearMesh: THREE.Mesh | null;
  orig22Mesh: THREE.Mesh | null;
  // Per-tile picking triangle end indices per mesh
  farEnds: number[];
  nearEnds: number[];
  orig22Ends: number[];
  // Per-tile building colliders (built when farPos loads, or bbox fallback before)
  colliders: Collider2D[];
  collidersFromMesh: boolean;
  // LRU & memory accounting
  memoryBytes: number;
  lastUsedAt: number;
}

function pointInTri2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  const v0x = cx - ax, v0z = cz - az;
  const v1x = bx - ax, v1z = bz - az;
  const v2x = px - ax, v2z = pz - az;
  const d00 = v0x * v0x + v0z * v0z;
  const d01 = v0x * v1x + v0z * v1z;
  const d02 = v0x * v2x + v0z * v2z;
  const d11 = v1x * v1x + v1z * v1z;
  const d12 = v1x * v2x + v1z * v2z;
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (d11 * d02 - d01 * d12) * inv;
  const v = (d00 * d12 - d01 * d02) * inv;
  return u >= -0.001 && v >= -0.001 && u + v <= 1.001;
}

function hitCollider(col: Collider2D, px: number, pz: number): boolean {
  if (px < col.minX || px > col.maxX || pz < col.minZ || pz > col.maxZ) return false;
  const t = col.tris;
  if (!t.length) return true; // bbox fallback before far.bin arrives
  for (let i = 0; i < t.length; i += 6) {
    if (pointInTri2D(px, pz, t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5])) return true;
  }
  return false;
}

export class AmsterdamRegion implements RegionController, TileProviderDebugSource {
  readonly regionId = 'nl-amsterdam';
  readonly providerId = 'curated-nl-amsterdam';
  readonly group = new THREE.Group();
  readonly moveSpeed = 7.5;
  readonly characterScale = 0.65;

  readonly views: RegionViewPreset = {
    overview: { pos: [-139, 146, 173], target: [-5, 7, 10] },
    street: { pos: [-21, 1.65, 29], target: [-20.855, 1.825, 28.011] },
  };

  readonly landmarks: RegionLandmark[] = [
    { id: 'ams-canal', name: '辛格尔运河畔', subtitle: '历史运河沿岸街景', x: -64, z: 28, kind: 'landmark' },
    { id: 'ams-street', name: '中心区砖房街', subtitle: '114 栋精修低模建筑', x: -21, z: 29, kind: 'plaza' },
    { id: 'ams-courtyard', name: '历史院落建筑群', subtitle: '1696 年大型院落街块', x: 52, z: -18, kind: 'landmark' },
  ];

  buildings: AmsBuilding[] = [];
  surface: { triangles: Record<string, number[][]>; trees: [number, number][] } | null = null;

  private tiles = new Map<string, AmsTileState>();
  private buildingById = new Map<string, AmsBuilding>();
  private tileGroup = new THREE.Group();
  private material: THREE.MeshStandardMaterial;
  private waterTime = { value: 0 };
  private loaded = false;
  private scheduler: WorldTileScheduler | null = null;

  // Render controls (exposed to F3 debug mode)
  variant: 'blender' | 'orig' = 'blender';
  lodMode: 0 | 1 | 2 = 0; // 0 auto per-tile LOD, 1 lock high (2.2), 2 lock low (1.2)
  detail = true; // summary flag for debug HUD (true if any visible tile is high LOD)
  facade = true;

  // Edit & revision state
  selected: AmsBuilding | null = null;
  draft: AmsDraft | null = null;
  private mergedOverrides = new Map<string, MergedBuildingOverride>();
  private glbCache = new Map<string, ParsedGlbGeometry>();
  private buildOverlayGroup = new THREE.Group();
  private buildGridLines: THREE.LineSegments | null = null;
  private hoverOutline: THREE.LineSegments | null = null;
  private selectedOutline: THREE.LineSegments | null = null;
  private selectedPad: THREE.Mesh | null = null;
  private hoveredBuildingId: string | null = null;
  readonly street = new StreetField();
  private waterColliders: Collider2D[] = [];
  private bridgeColliders: Collider2D[] = [];
  private livingLayer: AmsterdamLivingLayer | null = null;
  private playerPos?: { x: number; z: number };
  private lastNowSec = 0;
  private frustum = new THREE.Frustum();
  private projScreenMat = new THREE.Matrix4();
  private lastCameraPos = new THREE.Vector3(-21, 1.65, 29);

  // Localized rebuild telemetry
  private rebuildStats = {
    totalRebuilds: 0,
    lastAffectedTiles: 0,
    lastAffectedTileIds: [] as string[],
    lastRebuildMs: 0,
  };

  private violationGroup = new THREE.Group();
  onShadowDirty?: () => void;

  constructor(scheduler?: WorldTileScheduler) {
    if (scheduler) this.attachScheduler(scheduler);
    this.group.add(this.tileGroup);
    this.buildOverlayGroup.visible = false;
    this.buildOverlayGroup.add(this.violationGroup);
    this.group.add(this.buildOverlayGroup);

    this.material = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
    });
    this.material.onBeforeCompile = (s) => {
      s.vertexShader =
        'attribute float facade; attribute float sem; varying float f; varying float sm; varying vec3 p; varying vec3 n; varying vec2 pane;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           f = facade; sm = sem; p = position; n = normal; pane = uv;`
        );
      s.fragmentShader =
        'varying float f; varying float sm; varying vec3 p; varying vec3 n; varying vec2 pane;\n' +
        s.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             // Procedural low-poly micro-grain (subtle brick/roof/stone modulation — zero texture cost)
             float distC = length(cameraPosition - p);
             float grainFade = 1.0 - smoothstep(45.0, 180.0, distC);
             if (f < 0.5 && sm < 0.5) {
               // Subtle Dutch brick course rhythm on walls
               float rowY = p.y * 4.6;
               float stagger = floor(rowY) * 0.5;
               vec2 tn = normalize(vec2(n.z, -n.x) + 1e-5);
               float brick = fract(dot(p.xz, tn) * 1.8 + stagger);
               float mortar = smoothstep(0.0, 0.055, min(brick,1.0-brick)) *
                              smoothstep(0.0, 0.11, abs(fract(rowY + .5)-.5));
               float cellVar = fract(sin(dot(floor(vec2(dot(p.xz, tn) * 1.8 + stagger, rowY)), vec2(12.9898, 78.233))) * 43758.5453);
               float detailFade = 1. - smoothstep(.08,.38, fwidth(rowY));
               diffuseColor.rgb *= mix(1., .895 + .19 * cellVar + .16*(1.-mortar), detailFade);
               // Low-frequency sun-faded masonry variation; keep the low-poly mass readable.
               float weather = 0.5 + 0.5 * sin(p.x * 0.17 + p.z * 0.11 + p.y * 0.33);
               diffuseColor.rgb *= mix(vec3(1.0), vec3(0.965, 0.975, 0.985), weather * grainFade);
               // Gentle ground-contact AO darkening
               if (p.y < 2.4) {
                 diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(0.0, 2.8, p.y);
               }
             } else if (sm > 0.5 && sm < 1.5) {
               // Subtle clay/slate roof tile ribs
               float tile = 0.96 + 0.04 * sin(p.y * 13.0 + p.x * 1.9 + p.z * 0.6);
               diffuseColor.rgb *= mix(1.0, tile, grainFade * 0.50);
             }
             if (f > 0.5 && abs(n.y) < 0.18 && p.y > 0.35) {
               vec2 uv = vec2(dot(p.xz, normalize(vec2(n.z, -n.x))) / 2.65, p.y / 3.45);
               vec2 q = abs(fract(uv) - 0.5);
               float edge = max(q.x - 0.239, q.y - 0.302);
               vec3 glass = vec3(0.075, 0.133, 0.159) + 0.06 * fract(floor(uv.x) * 0.785 + floor(uv.y) * 0.312);
               float frame = max(step(-0.036, edge), 1.0 - step(0.014, min(q.x, q.y)));
               vec3 windows = mix(glass, vec3(0.88, 0.81, 0.69), frame);
               diffuseColor.rgb = mix(diffuseColor.rgb, windows, (1.0 - smoothstep(-0.045, 0.045, edge)) * (1.0 - smoothstep(115.0, 315.0, distC)));
               diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 2.2, p.y);
             }
             // A recessed inner sash and top-lit reveal, continuous across the pane diagonal.
             vec2 reveal = min(pane, 1.0 - pane);
             float rim = min(reveal.x, reveal.y * 1.55);
             if (sm > 3.5 && sm < 4.5 && abs(n.y) < .01) {
               vec3 reflected = reflect(normalize(p-cameraPosition), n);
               float sky = smoothstep(.18, .77, reflected.y + .14 * pane.y);
               float sheen = pow(1.0 - abs(dot(n,reflected)), 3.0);
               float lit = smoothstep(.0, .14, 1.0-pane.y);
               vec3 glass = mix(vec3(.021,.043,.058), vec3(.14,.235,.31), sky);
               glass += vec3(.026,.039,.043) * pane.y + vec3(.09,.105,.115) * sheen;
               diffuseColor.rgb = mix(diffuseColor.rgb, glass * (.65 + .35*lit), .81);
               diffuseColor.rgb *= mix(.35, 1., smoothstep(.016,.052,rim)) ;
             } else if (sm > 4.5 && sm < 5.5 && p.y < 2.6) {
               vec2 panel = abs(fract(pane*vec2(2.,2.))-.5);
               float border = max(panel.x,panel.y);
               diffuseColor.rgb *= 1.28 - .58*smoothstep(.35,.38,border) + .43*smoothstep(.41,.44,border);
               if (distance((pane-vec2(.85,.49))*vec2(1.,1.9),vec2(0.)) < .044) diffuseColor.rgb=vec3(.85,.47,.12);
             }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             // Per-semantic PBR roughness (glass reflects sky IBL, brick stays warm matte!)
             if (sm > 3.5 && sm < 4.5) roughnessFactor = 0.24;
             else if (sm > 0.5 && sm < 1.5) roughnessFactor = 0.78;
             else if (sm > 2.5 && sm < 3.5) roughnessFactor = 0.82;
             else if (sm > 4.5 && sm < 5.5) roughnessFactor = 0.67;
             else roughnessFactor = 0.92;`
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
             if (sm > 3.5 && sm < 4.5) metalnessFactor = 0.10;
             else if (sm > 6.5) metalnessFactor = 0.14;`
          );
    };
  }

  attachScheduler(scheduler: WorldTileScheduler) {
    this.scheduler = scheduler;
    scheduler.registerProvider(this);
  }

  getRebuildStats() {
    return { ...this.rebuildStats, lastAffectedTileIds: [...this.rebuildStats.lastAffectedTileIds] };
  }

  getTileCount(): number {
    return this.tiles.size;
  }

  async load() {
    if (this.loaded) return;

    // Phase 2: Load ONLY lightweight tile manifest (57.8 KB) + ground surface (196 KB).
    // Individual tile building binaries (far.bin / near.bin / orig22.bin) stream on demand!
    const [tileManifest, surface, foundations] = await Promise.all([
      fetch('/data/amsterdam-tiles/manifest.json').then((r) => {
        if (!r.ok) throw new Error('Failed to load amsterdam tile manifest');
        return r.json() as Promise<AmsterdamTileManifest>;
      }),
      fetch('/regions/nl-amsterdam/surface.json').then((r) => {
        if (!r.ok) throw new Error('Failed to load amsterdam surface.json');
        return r.json();
      }),
      fetch('/regions/nl-amsterdam/foundations.bin').then(r => {
        if (!r.ok) throw Error('Foundation mesh unavailable');
        return r.arrayBuffer();
      }),
      this.street.load(),
    ]);
    const foundation = new THREE.BufferGeometry();
    foundation.setAttribute('position', new THREE.BufferAttribute(new Float32Array(foundations),3));
    foundation.computeVertexNormals();
    this.group.add(new THREE.Mesh(foundation,new THREE.MeshLambertMaterial({color:0x89796c,side:THREE.DoubleSide})));
    this.surface = surface;
    buildGround(this.group, surface.triangles, this.waterTime, this.street);

    this.livingLayer = new AmsterdamLivingLayer(surface.trees, this.street, (x, z, r) =>
      this.isWorldStaticBlocked(x, z, r)
    );
    this.group.add(this.livingLayer.group);

    let seed = 541;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const roofPal = ['#98594c', '#526573', '#bd6849', '#956454', '#707079', '#bb7654'];
    const wallPal = ['#b97962', '#dec4a3', '#e4d5ba', '#a8705c', '#d49372', '#eee1c8', '#b57c63'];

    this.buildings = [];
    this.buildingById.clear();
    this.tiles.clear();

    for (const tm of tileManifest.tiles) {
      const tileBuildings: AmsBuilding[] = [];
      const fallbackColliders: Collider2D[] = [];
      for (const raw of tm.buildings) {
        const paint = roofPal[Math.floor(rand() * roofPal.length)];
        const brick = wallPal[Math.floor(rand() * wallPal.length)];
        const b: AmsBuilding = {
          id: raw.id,
          tileId: tm.id,
          parts: raw.parts,
          year: raw.year,
          area: raw.area,
          anchor: raw.anchor,
          bbox: raw.bbox,
          lod: raw.lod,
          original: {},
          paint,
          brick,
          blenderWall: raw.wall || brick,
          blenderRoof: raw.roof || paint,
          nearOffset: raw.nearOffset,
          nearCount: raw.nearCount,
          farOffset: raw.farOffset,
          farCount: raw.farCount,
          orig22Offset: raw.orig22Offset,
          orig22Count: raw.orig22Count,
          end: 0,
        };
        tileBuildings.push(b);
        this.buildings.push(b);
        this.buildingById.set(b.id, b);
        fallbackColliders.push({
          minX: raw.bbox[0],
          maxX: raw.bbox[3],
          minZ: raw.bbox[2],
          maxZ: raw.bbox[5],
          tris: new Float32Array(0),
        });
      }

      const [x0, y0, z0, x1, y1, z1] = tm.renderBbox;
      this.tiles.set(tm.id, {
        meta: tm,
        box3: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)),
        centerVec: new THREE.Vector3(tm.center[0], tm.center[1], tm.center[2]),
        buildings: tileBuildings,
        desiredLod: 'low',
        activeLod: 'hidden',
        state: 'unloaded',
        farPos: null,
        nearPos: null,
        nearCol: null,
        nearSem: null,
        nearPaneUV: null,
        orig22Pos: null,
        farMesh: null,
        nearMesh: null,
        orig22Mesh: null,
        farEnds: [],
        nearEnds: [],
        orig22Ends: [],
        colliders: fallbackColliders,
        collidersFromMesh: false,
        memoryBytes: 0,
        lastUsedAt: performance.now(),
      });
    }

    this.buildSurfaceColliders();
    this.loaded = true;

    // Immediately kick off coarse (far) tiles around spawn so first visible appears fast
    // without downloading all 13 near high-precision chunks upfront!
    const [sx, sy, sz] = tileManifest.spawn || [-21, 1.65, 29];
    this.preloadNearPoint(sx, sy, sz);
  }

  /** Fast-travel / boot preload: prioritize underfoot & immediate neighbor tiles. */
  preloadNearPoint(px: number, py: number, pz: number) {
    if (!this.loaded) return;
    for (const tile of this.tiles.values()) {
      const dist = distancePointToBbox3D(px, py, pz, tile.meta.renderBbox);
      const farPrio = 220 - dist;
      this.requestTileFar(tile, farPrio, dist < 35);
      // Only request near refined mesh for tiles right around the spawn point (< 58m)
      if (dist < 58) {
        this.requestTileNear(tile, 190 - dist, dist < 25);
      }
    }
  }

  private buildSurfaceColliders() {
    const packSurface = (pts?: number[][]): Collider2D[] => {
      if (!pts || !pts.length) return [];
      const out: number[] = [];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i + 2 < pts.length; i += 3) {
        const a = pts[i], b = pts[i + 1], c = pts[i + 2];
        out.push(a[0], a[2], b[0], b[2], c[0], c[2]);
        minX = Math.min(minX, a[0], b[0], c[0]);
        maxX = Math.max(maxX, a[0], b[0], c[0]);
        minZ = Math.min(minZ, a[2], b[2], c[2]);
        maxZ = Math.max(maxZ, a[2], b[2], c[2]);
      }
      return out.length ? [{ minX, maxX, minZ, maxZ, tris: new Float32Array(out) }] : [];
    };
    this.waterColliders = packSurface(this.surface?.triangles.waterdeel);
    this.bridgeColliders = packSurface(deckTriangles);
  }

  private buildTileCollidersFromFar(tile: AmsTileState) {
    if (!tile.farPos || tile.collidersFromMesh) return;
    const cols: Collider2D[] = [];
    for (const b of tile.buildings) {
      const [walls, roofs, grounds] = b.lod['1.2'];
      if (!grounds) continue;
      const arr = tile.farPos.subarray(b.farOffset * 3, (b.farOffset + b.farCount) * 3);
      const start = (walls + roofs) * 3;
      const end = start + grounds * 3;
      const out: number[] = [];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = start; i + 8 < end; i += 9) {
        const ax = arr[i], az = arr[i + 2];
        const bx = arr[i + 3], bz = arr[i + 5];
        const cx = arr[i + 6], cz = arr[i + 8];
        out.push(ax, az, bx, bz, cx, cz);
        minX = Math.min(minX, ax, bx, cx);
        maxX = Math.max(maxX, ax, bx, cx);
        minZ = Math.min(minZ, az, bz, cz);
        maxZ = Math.max(maxZ, az, bz, cz);
      }
      if (out.length) cols.push({ minX, maxX, minZ, maxZ, tris: new Float32Array(out) });
    }
    tile.colliders = cols;
    tile.collidersFromMesh = true;
  }

  querySurface(x:number,z:number,layer:'walk'|'water'='walk') {
    const deck = this.bridgeColliders.some(c=>hitCollider(c,x,z));
    const water = this.waterColliders.some(c=>hitCollider(c,x,z));
    if (layer === 'water') return water ? {kind:'water', y:WATER} : null;
    if (water && !deck) return null;
    return {kind:deck?'deck':'ground', y:this.street.height(x,z)};
  }

  private isWorldStaticBlocked(px: number, pz: number, r: number): boolean {
    if (px < -126 || px > 126 || pz < -126 || pz > 126) return false;
    const samples: [number, number][] = [
      [px, pz],
      [px + r, pz],
      [px - r, pz],
      [px, pz + r],
      [px, pz - r],
    ];
    for (const tile of this.tiles.values()) {
      const [x0, , z0, x1, , z1] = tile.meta.renderBbox;
      if (px + r < x0 || px - r > x1 || pz + r < z0 || pz - r > z1) continue;
      for (const [sx, sz] of samples) {
        for (const col of tile.colliders) {
          if (hitCollider(col, sx, sz)) return true;
        }
      }
    }
    const onBridge = this.bridgeColliders.some((col) => hitCollider(col, px, pz));
    if (!onBridge && this.waterColliders.some((col) => hitCollider(col, px, pz))) {
      return true;
    }
    return false;
  }

  private isBlocked(px: number, pz: number, r: number): boolean {
    if (this.isWorldStaticBlocked(px, pz, r)) return true;
    if (this.livingLayer?.isPropBlocked(px, pz, r)) return true;
    return false;
  }

  setPlayerPosition(x: number, z: number) {
    this.playerPos = { x, z };
  }

  getDynamicColliders(): DynamicCollider[] {
    return this.livingLayer?.getColliders() ?? [];
  }

  resolveMove(prevX: number, prevZ: number, nextX: number, nextZ: number, radius = 0.48) {
    if (!this.isBlocked(nextX, nextZ, radius)) return { x: nextX, z: nextZ };
    if (!this.isBlocked(nextX, prevZ, radius)) return { x: nextX, z: prevZ };
    if (!this.isBlocked(prevX, nextZ, radius)) return { x: prevX, z: nextZ };
    return { x: prevX, z: prevZ };
  }

  setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  /**
   * Main per-frame update.
   * When `camera` is provided (standard Phase 2 path), performs per-tile frustum/distance/screen-error
   * LOD selection with hysteresis, schedules tile streaming via WorldTileScheduler, and culls distant living props.
   */
  update(nowSec: number, cameraDistance: number, camera?: THREE.PerspectiveCamera, velocity?: THREE.Vector3) {
    this.waterTime.value = nowSec;
    if (!this.loaded || !this.group.visible) return;
    const dt = this.lastNowSec ? nowSec - this.lastNowSec : 0.016;
    this.lastNowSec = nowSec;

    if (camera) {
      this.lastCameraPos.copy(camera.position);
      this.livingLayer?.update(nowSec, dt, camera.position, this.playerPos);
      this.updateTileLods(camera, velocity);
    } else {
      this.livingLayer?.update(nowSec, dt, undefined, this.playerPos);
      // Fallback compatibility when called without camera
      const targetLod: TileLodLevel = this.lodMode === 1 ? 'high' : this.lodMode === 2 ? 'low' : cameraDistance < 280 ? 'high' : 'low';
      for (const tile of this.tiles.values()) {
        tile.desiredLod = targetLod;
        this.ensureTileLodResources(tile, 100);
        this.syncTileVisibility(tile);
      }
    }
  }

  private updateTileLods(camera: THREE.PerspectiveCamera, velocity?: THREE.Vector3) {
    const now = performance.now();
    this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMat);

    const camPos = camera.position;
    const aerialMode = camPos.y > 92;
    const speed = velocity ? velocity.length() : 0;
    const velDirX = speed > 0.2 ? velocity!.x / speed : 0;
    const velDirZ = speed > 0.2 ? velocity!.z / speed : 0;

    let anyHigh = false;

    for (const tile of this.tiles.values()) {
      const dist = distancePointToBbox3D(camPos.x, camPos.y, camPos.z, tile.meta.renderBbox);
      const inFrustum = this.frustum.intersectsBox(tile.box3);
      const screenRatio = projectedScreenRatio(tile.centerVec, tile.meta.radius, camera);

      // Per-tile LOD decision with 25m hysteresis band to prevent popping/thrashing
      let nextDesired: TileLodLevel;
      if (this.lodMode === 1) {
        nextDesired = 'high';
      } else if (this.lodMode === 2) {
        nextDesired = 'low';
      } else if (aerialMode) {
        // High bird's-eye view: use lightweight far LOD across the district to keep frame times crisp
        nextDesired = 'low';
      } else if (tile.desiredLod === 'high') {
        // Hysteresis: stay high until clearly beyond downgrade distance
        if (dist > 112 || (!inFrustum && dist > 78)) nextDesired = 'low';
        else nextDesired = 'high';
      } else {
        // Upgrade low -> high when close or prominent in frustum
        if (dist < 56 || (inFrustum && dist < 88 && screenRatio > 0.20)) nextDesired = 'high';
        else nextDesired = 'low';
      }

      tile.desiredLod = nextDesired;
      if (nextDesired === 'high') anyHigh = true;

      // Priority scoring: frustum + proximity + screen coverage + forward movement prefetch
      const toTileX = tile.centerVec.x - camPos.x;
      const toTileZ = tile.centerVec.z - camPos.z;
      const toLen = Math.hypot(toTileX, toTileZ) || 1;
      const forwardBonus = speed > 0.2 ? ((toTileX / toLen) * velDirX + (toTileZ / toLen) * velDirZ) * 24 : 0;
      const frustumBonus = inFrustum ? 80 : 0;
      const priority = 200 - dist * 1.1 + frustumBonus + screenRatio * 45 + forwardBonus;

      // Always keep coarse far mesh available as zero-hole fallback
      if (!tile.farPos) {
        this.requestTileFar(tile, priority + 40, dist < 45);
      }

      // Request high-precision chunk ONLY when this tile actually wants high LOD
      if (nextDesired === 'high') {
        if (this.variant === 'blender' && !tile.nearPos) {
          this.requestTileNear(tile, priority, dist < 30);
        } else if (this.variant === 'orig' && !tile.orig22Pos) {
          this.requestTileOrig22(tile, priority);
        }
      } else {
        // Cancel pending near fetch if tile downgraded before fetch completed
        this.scheduler?.cancelTask(`${this.providerId}:${tile.meta.id}:near`);
      }

      this.syncTileVisibility(tile, now);
    }

    this.detail = anyHigh;
    this.enforceTileMemoryBudget(now);
  }

  private ensureTileLodResources(tile: AmsTileState, priority: number) {
    if (!tile.farPos) this.requestTileFar(tile, priority + 30, false);
    if (tile.desiredLod === 'high') {
      if (this.variant === 'blender' && !tile.nearPos) this.requestTileNear(tile, priority, false);
      if (this.variant === 'orig' && !tile.orig22Pos) this.requestTileOrig22(tile, priority);
    }
  }

  private syncTileVisibility(tile: AmsTileState, now = performance.now()) {
    const wantOrig = this.variant === 'orig';
    const wantHigh = tile.desiredLod === 'high';

    let showNear = false;
    let showOrig22 = false;
    let showFar = false;

    if (wantHigh) {
      if (wantOrig && tile.orig22Mesh) {
        showOrig22 = true;
      } else if (!wantOrig && tile.nearMesh) {
        showNear = true;
      } else if (tile.farMesh) {
        // Coarse fallback while high-precision chunk is still streaming in
        showFar = true;
      }
    } else if (tile.farMesh) {
      showFar = true;
    }

    if (tile.nearMesh) tile.nearMesh.visible = showNear;
    if (tile.orig22Mesh) tile.orig22Mesh.visible = showOrig22;
    if (tile.farMesh) tile.farMesh.visible = showFar;

    if (showNear || showOrig22) {
      tile.activeLod = 'high';
      tile.state = 'visible';
      tile.lastUsedAt = now;
    } else if (showFar) {
      tile.activeLod = 'low';
      tile.state = 'visible';
      tile.lastUsedAt = now;
    } else {
      tile.activeLod = 'hidden';
    }
  }

  private requestTileFar(tile: AmsTileState, priority: number, essential: boolean) {
    if (tile.farPos) {
      this.scheduler?.recordCacheHit();
      return;
    }
    const key = `${this.providerId}:${tile.meta.id}:far`;
    const run = async (signal?: AbortSignal) => {
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.far.file}`, { signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${tile.meta.resources.far.file}`);
      const ab = await resp.arrayBuffer();
      if (signal?.aborted) return null;
      return {
        bytes: ab.byteLength,
        build: () => {
          if (tile.farPos) return;
          tile.farPos = new Float32Array(ab);
          for (const b of tile.buildings) {
            b.original['1.2'] = tile.farPos.subarray(b.farOffset * 3, (b.farOffset + b.farCount) * 3);
          }
          this.buildTileCollidersFromFar(tile);
          this.rebuildTileMeshes(tile, 'far');
          this.updateTileMemory(tile);
          this.syncTileVisibility(tile);
          this.onShadowDirty?.();
        },
      };
    };

    if (this.scheduler) {
      if (this.scheduler.enqueue({
        key,
        providerId: this.providerId,
        priority,
        essential,
        estimatedBytes: tile.meta.resources.far.bytes,
        execute: (signal) => run(signal),
      })) {
        if (tile.state === 'unloaded') tile.state = 'queued';
      }
    } else {
      void run().then((res) => res?.build());
    }
  }

  private requestTileNear(tile: AmsTileState, priority: number, essential: boolean) {
    if (tile.nearPos) {
      this.scheduler?.recordCacheHit();
      return;
    }
    const key = `${this.providerId}:${tile.meta.id}:near`;
    const run = async (signal?: AbortSignal) => {
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.near.file}`, { signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${tile.meta.resources.near.file}`);
      const ab = await resp.arrayBuffer();
      if (signal?.aborted) return null;
      return {
        bytes: ab.byteLength,
        build: () => {
          if (tile.nearPos) return;
          const verts = tile.meta.resources.near.verts;
          const posBytes = verts * 12;
          const colBytes = verts * 3;
          tile.nearPos = new Float32Array(ab, 0, verts * 3);
          tile.nearCol = new Uint8Array(ab, posBytes, colBytes);
          tile.nearSem = new Uint8Array(ab, posBytes + colBytes, verts);
          tile.nearPaneUV = finishFacades(tile.nearPos, tile.nearSem, tile.nearCol);
          this.rebuildTileMeshes(tile, 'near');
          this.updateTileMemory(tile);
          this.syncTileVisibility(tile);
          this.onShadowDirty?.();
        },
      };
    };

    if (this.scheduler) {
      this.scheduler.enqueue({
        key,
        providerId: this.providerId,
        priority,
        essential,
        estimatedBytes: tile.meta.resources.near.bytes,
        execute: (signal) => run(signal),
      });
    } else {
      void run().then((res) => res?.build());
    }
  }

  private requestTileOrig22(tile: AmsTileState, priority: number) {
    const key = `${this.providerId}:${tile.meta.id}:orig22`;
    const run = async (signal?: AbortSignal) => {
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.orig22.file}`, { signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${tile.meta.resources.orig22.file}`);
      const ab = await resp.arrayBuffer();
      if (signal?.aborted) return null;
      return {
        bytes: ab.byteLength,
        build: () => {
          if (tile.orig22Pos) return;
          tile.orig22Pos = new Float32Array(ab);
          for (const b of tile.buildings) {
            b.original['2.2'] = tile.orig22Pos.subarray(b.orig22Offset * 3, (b.orig22Offset + b.orig22Count) * 3);
          }
          this.rebuildTileMeshes(tile, 'orig22');
          this.updateTileMemory(tile);
          this.syncTileVisibility(tile);
          this.onShadowDirty?.();
        },
      };
    };

    if (this.scheduler) {
      this.scheduler.enqueue({
        key,
        providerId: this.providerId,
        priority,
        estimatedBytes: tile.meta.resources.orig22.bytes,
        execute: (signal) => run(signal),
      });
    } else {
      void run().then((res) => res?.build());
    }
  }

  /** Lazy-load original 3DBAG LoD 2.2 positions for a building's tile (used by F2 GLB validation/export). */
  async ensureBuildingOrig22(b: AmsBuilding): Promise<Float32Array> {
    if (b.original['2.2']) return b.original['2.2'];
    const tile = this.tiles.get(b.tileId);
    if (!tile) return new Float32Array(0);
    if (!tile.orig22Pos) {
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.orig22.file}`);
      if (!resp.ok) throw new Error(`Failed to load ${tile.meta.resources.orig22.file}`);
      tile.orig22Pos = new Float32Array(await resp.arrayBuffer());
      for (const tb of tile.buildings) {
        tb.original['2.2'] = tile.orig22Pos.subarray(tb.orig22Offset * 3, (tb.orig22Offset + tb.orig22Count) * 3);
      }
      this.updateTileMemory(tile);
    }
    return b.original['2.2'] || new Float32Array(0);
  }

  private updateTileMemory(tile: AmsTileState) {
    let bytes = 0;
    if (tile.farPos) bytes += tile.farPos.byteLength * 2;
    if (tile.nearPos) bytes += tile.nearPos.byteLength * 2;
    if (tile.nearCol) bytes += tile.nearCol.byteLength;
    if (tile.nearSem) bytes += tile.nearSem.byteLength;
    if (tile.nearPaneUV) bytes += tile.nearPaneUV.byteLength;
    if (tile.orig22Pos) bytes += tile.orig22Pos.byteLength * 2;
    tile.memoryBytes = bytes;
  }

  /** Evict non-visible near high-precision buffers via LRU if Amsterdam exceeds its local soft budget. */
  private enforceTileMemoryBudget(now: number) {
    const softCapBytes = 24 * 1024 * 1024;
    let total = 0;
    for (const t of this.tiles.values()) total += t.memoryBytes;
    if (total <= softCapBytes) return;

    const candidates = [...this.tiles.values()]
      .filter((t) => t.nearMesh && !t.nearMesh.visible && now - t.lastUsedAt > 8000)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

    for (const victim of candidates) {
      if (total <= softCapBytes) break;
      const freed = this.evictTileNear(victim.meta.id);
      total -= freed;
    }
  }

  /** Evict a single tile's near buffer & GPU mesh (preserving mergedOverrides so reload restores them). */
  evictTileNear(tileId: string): number {
    const tile = this.tiles.get(tileId);
    if (!tile) return 0;
    const before = tile.memoryBytes;
    if (tile.nearMesh) {
      this.tileGroup.remove(tile.nearMesh);
      tile.nearMesh.geometry.dispose();
      tile.nearMesh = null;
      tile.nearEnds = [];
    }
    tile.nearPos = null;
    tile.nearCol = null;
    tile.nearSem = null;
    tile.nearPaneUV = null;
    this.updateTileMemory(tile);
    this.syncTileVisibility(tile);
    this.scheduler?.recordDisposed(1);
    return Math.max(0, before - tile.memoryBytes);
  }

  pickBuilding(raycaster: THREE.Raycaster): AmsBuilding | null {
    if (!this.group.visible) return null;
    const meshes: { mesh: THREE.Mesh; tile: AmsTileState; ends: number[] }[] = [];
    for (const tile of this.tiles.values()) {
      if (tile.nearMesh?.visible) meshes.push({ mesh: tile.nearMesh, tile, ends: tile.nearEnds });
      else if (tile.orig22Mesh?.visible) meshes.push({ mesh: tile.orig22Mesh, tile, ends: tile.orig22Ends });
      else if (tile.farMesh?.visible) meshes.push({ mesh: tile.farMesh, tile, ends: tile.farEnds });
    }
    if (!meshes.length) return null;
    const hits = raycaster.intersectObjects(meshes.map((m) => m.mesh), false);
    const hit = hits[0];
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    const entry = meshes.find((m) => m.mesh === hit.object);
    if (!entry) return null;
    const faceIdx = hit.faceIndex;
    for (let i = 0; i < entry.tile.buildings.length; i++) {
      if (entry.ends[i] > faceIdx) return entry.tile.buildings[i];
    }
    return null;
  }

  /** Show or hide the 3D design-domain subdivision lines across all editable buildings. */
  setBuildOverlayVisible(visible: boolean) {
    if (visible && !this.buildGridLines && this.buildings.length > 0) {
      const pts: number[] = [];
      const pad = 0.3;
      for (const b of this.buildings) {
        const x0 = b.bbox[0] - pad;
        const x1 = b.bbox[3] + pad;
        const z0 = b.bbox[2] - pad;
        const z1 = b.bbox[5] + pad;
        const baseY = this.street.height((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.32;
        const topRim = baseY + 1.4;
        // Ground domain perimeter + raised perimeter so boundaries are always crisp
        pts.push(
          x0, baseY, z0, x1, baseY, z0,
          x1, baseY, z0, x1, baseY, z1,
          x1, baseY, z1, x0, baseY, z1,
          x0, baseY, z1, x0, baseY, z0,
          x0, baseY, z0, x0, topRim, z0,
          x1, baseY, z0, x1, topRim, z0,
          x1, baseY, z1, x1, topRim, z1,
          x0, baseY, z1, x0, topRim, z1
        );
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      this.buildGridLines = new THREE.LineSegments(geo, mat);
      this.buildGridLines.renderOrder = 8;
      this.buildOverlayGroup.add(this.buildGridLines);
    }
    this.buildOverlayGroup.visible = visible;
    if (!visible) {
      this.setHoveredBuilding(null);
      this.updateSelectedDomainOverlay(null);
    }
  }

  private buildBoxWireframe(b: AmsBuilding, pad: number, fullHeight: boolean): THREE.BufferGeometry {
    const x0 = b.bbox[0] - pad;
    const x1 = b.bbox[3] + pad;
    const z0 = b.bbox[2] - pad;
    const z1 = b.bbox[5] + pad;
    const y0 = this.street.height((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.28;
    const y1 = fullHeight ? Math.max(y0 + 3, b.bbox[4] + this.street.base(b.id) + 1.2) : y0 + 1.8;
    const pts: number[] = [
      // Bottom ring
      x0, y0, z0, x1, y0, z0,
      x1, y0, z0, x1, y0, z1,
      x1, y0, z1, x0, y0, z1,
      x0, y0, z1, x0, y0, z0,
      // Vertical corners
      x0, y0, z0, x0, y1, z0,
      x1, y0, z0, x1, y1, z0,
      x1, y0, z1, x1, y1, z1,
      x0, y0, z1, x0, y1, z1,
    ];
    if (fullHeight) {
      // Top ring
      pts.push(
        x0, y1, z0, x1, y1, z0,
        x1, y1, z0, x1, y1, z1,
        x1, y1, z1, x0, y1, z1,
        x0, y1, z1, x0, y1, z0
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return geo;
  }

  setHoveredBuilding(b: AmsBuilding | null) {
    const nextId = b && b.id !== this.selected?.id ? b.id : null;
    if (nextId === this.hoveredBuildingId) return;
    this.hoveredBuildingId = nextId;
    if (this.hoverOutline) {
      this.buildOverlayGroup.remove(this.hoverOutline);
      this.hoverOutline.geometry.dispose();
      this.hoverOutline = null;
    }
    if (!nextId || !b || !this.buildOverlayGroup.visible) return;
    const geo = this.buildBoxWireframe(b, 0.34, false);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.hoverOutline = new THREE.LineSegments(geo, mat);
    this.hoverOutline.renderOrder = 5;
    this.buildOverlayGroup.add(this.hoverOutline);
  }

  updateSelectedDomainOverlay(b: AmsBuilding | null) {
    this.setViolationOverlay(null, null);
    if (this.selectedOutline) {
      this.buildOverlayGroup.remove(this.selectedOutline);
      this.selectedOutline.geometry.dispose();
      this.selectedOutline = null;
    }
    if (this.selectedPad) {
      this.buildOverlayGroup.remove(this.selectedPad);
      this.selectedPad.geometry.dispose();
      this.selectedPad = null;
    }
    if (!b || !this.buildOverlayGroup.visible) return;
    const geo = this.buildBoxWireframe(b, 0.42, true);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    this.selectedOutline = new THREE.LineSegments(geo, mat);
    this.selectedOutline.renderOrder = 6;
    this.buildOverlayGroup.add(this.selectedOutline);

    const w = b.bbox[3] - b.bbox[0] + 0.84;
    const d = b.bbox[5] - b.bbox[2] + 0.84;
    const cx = (b.bbox[0] + b.bbox[3]) * 0.5;
    const cz = (b.bbox[2] + b.bbox[5]) * 0.5;
    const y0 = this.street.height(cx, cz) + 0.28;
    const y1 = Math.max(y0 + 3, b.bbox[4] + this.street.base(b.id) + 1.2);
    const h = Math.max(3, y1 - y0);
    // Translucent 3D highlight volume so the selected Design Domain clearly shifts color
    const volGeo = new THREE.BoxGeometry(w, h, d);
    const volMat = new THREE.MeshBasicMaterial({
      color: 0xe8f3ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectedPad = new THREE.Mesh(volGeo, volMat);
    this.selectedPad.position.set(cx, y0 + h * 0.5, cz);
    this.selectedPad.renderOrder = 10;
    this.buildOverlayGroup.add(this.selectedPad);
  }

  async loadRevisionGlb(b: AmsBuilding, glbFile: string, apiBase: string): Promise<ParsedGlbGeometry | undefined> {
    if (this.glbCache.has(glbFile)) return this.glbCache.get(glbFile);
    const resp = await fetch(`${apiBase}/api/uploads/${glbFile}`);
    if (!resp.ok) return undefined;
    const ab = await resp.arrayBuffer();
    const orig22 = await this.ensureBuildingOrig22(b);
    const parsed = parseAndValidateGlb(ab, {
      id: b.id,
      anchor: b.anchor,
      parts: b.parts,
      originalPositions: orig22,
    });
    this.glbCache.set(glbFile, parsed);
    return parsed;
  }

  getBuildingCurrentState(b: AmsBuilding) {
    const ov = this.mergedOverrides.get(b.id);
    if (ov) {
      return {
        heightScale: ov.heightScale,
        roofColor: ov.roofColor,
        parsedGlb: ov.parsedGlb,
        revisionId: ov.revisionId,
        author: ov.author,
        note: ov.note,
      };
    }
    return {
      heightScale: 100,
      roofColor: this.variant === 'blender' ? b.blenderRoof : b.paint,
      parsedGlb: undefined,
      revisionId: undefined,
      author: undefined,
      note: undefined,
    };
  }

  async applyRevisions(revisions: any[], apiBase: string) {
    const prev = this.mergedOverrides;
    const next = new Map<string, MergedBuildingOverride>();
    for (const r of revisions) {
      if (r.status !== 'merged' || r.payload?.kind !== 'building_glb') continue;
      const bid = String(r.payload.buildingId || '');
      if (!bid || next.has(bid)) continue;
      const b = this.buildingById.get(bid);
      if (!b) continue;

      let parsedGlb: ParsedGlbGeometry | undefined;
      if (r.payload.glbFile) {
        const key = String(r.payload.glbFile);
        if (this.glbCache.has(key)) {
          parsedGlb = this.glbCache.get(key);
        } else {
          try {
            const resp = await fetch(`${apiBase}/api/uploads/${key}`);
            if (resp.ok) {
              const ab = await resp.arrayBuffer();
              const orig22 = await this.ensureBuildingOrig22(b);
              parsedGlb = parseAndValidateGlb(ab, {
                id: b.id,
                anchor: b.anchor,
                parts: b.parts,
                originalPositions: orig22,
              });
              this.glbCache.set(key, parsedGlb);
            }
          } catch (e) {
            console.warn('Failed to load merged GLB', key, e);
          }
        }
      }

      next.set(bid, {
        revisionId: r.revisionId,
        author: r.author,
        heightScale: Number(r.payload.heightScale ?? 100),
        roofColor: String(r.payload.roofColor || b.blenderRoof),
        parsedGlb,
        note: String(r.payload.note || ''),
      });
    }

    // Diff previous vs next overrides to find ONLY affected tiles!
    const dirtyTileIds = new Set<string>();
    for (const [bid, ov] of next) {
      const old = prev.get(bid);
      if (
        !old ||
        old.revisionId !== ov.revisionId ||
        old.heightScale !== ov.heightScale ||
        old.roofColor !== ov.roofColor ||
        old.parsedGlb !== ov.parsedGlb
      ) {
        const b = this.buildingById.get(bid);
        if (b) dirtyTileIds.add(b.tileId);
      }
    }
    for (const bid of prev.keys()) {
      if (!next.has(bid)) {
        const b = this.buildingById.get(bid);
        if (b) dirtyTileIds.add(b.tileId);
      }
    }

    this.mergedOverrides = next;
    if (this.loaded && dirtyTileIds.size > 0) {
      this.rebuildTiles([...dirtyTileIds]);
    }
  }

  private buildGeometryForBuilding(
    b: AmsBuilding,
    tile: AmsTileState,
    mode: 'near' | 'far' | 'orig22',
    relative = false
  ): THREE.BufferGeometry {
    const isSel = !relative && this.selected?.id === b.id;
    const activeDraft = isSel && this.draft ? this.draft : null;
    const merged = this.mergedOverrides.get(b.id);

    const parsedGlb = activeDraft?.parsedGlb || merged?.parsedGlb;
    const heightScale = activeDraft ? activeDraft.heightScale : merged ? merged.heightScale : 100;
    const roofColor = activeDraft
      ? activeDraft.roofColor
      : merged
        ? merged.roofColor
        : this.variant === 'blender'
          ? b.blenderRoof
          : b.paint;

    const tint = new THREE.Color('#e8edf5');
    const tmpCol = new THREE.Color();

    // Case 1: Custom uploaded GLB (used for near/orig22/export)
    if (parsedGlb && (mode !== 'far' || relative)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(parsedGlb.positions), 3));
      g.computeVertexNormals();
      const cnt = g.attributes.position.count;
      const colors = new Float32Array(cnt * 3);
      const flags = new Float32Array(cnt);
      const sems = new Float32Array(cnt);
      const wallCol = new THREE.Color(b.blenderWall);
      const roofCol = new THREE.Color(roofColor);
      for (let i = 0; i < cnt; i++) {
        const ny = g.attributes.normal.getY(i);
        let r: number, gr: number, bl: number;
        if (parsedGlb.colors && parsedGlb.colors[i * 3] >= 0) {
          r = parsedGlb.colors[i * 3];
          gr = parsedGlb.colors[i * 3 + 1];
          bl = parsedGlb.colors[i * 3 + 2];
        } else {
          const c = ny > 0.35 ? roofCol : wallCol;
          r = c.r;
          gr = c.g;
          bl = c.b;
        }
        if (isSel) {
          r = 0.58 * r + 0.42 * tint.r;
          gr = 0.58 * gr + 0.42 * tint.g;
          bl = 0.58 * bl + 0.42 * tint.b;
        }
        colors[i * 3] = r;
        colors[i * 3 + 1] = gr;
        colors[i * 3 + 2] = bl;
        flags[i] = 0;
        sems[i] = ny > 0.35 ? 1 : 0;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setAttribute('facade', new THREE.BufferAttribute(flags, 1));
      g.setAttribute('sem', new THREE.BufferAttribute(sems, 1));
      if (heightScale !== 100) g.scale(1, heightScale / 100, 1);
      if (relative) g.translate(-b.anchor[0], 0, -b.anchor[2]);
      return g;
    }

    // Case 2: Blender-refined near geometry from this tile's near chunk
    const customRoofChanged = roofColor !== b.blenderRoof && roofColor !== b.paint;
    if (mode === 'near' && tile.nearPos && tile.nearCol && tile.nearSem && tile.nearPaneUV && b.nearCount > 0) {
      const off = b.nearOffset;
      const cnt = b.nearCount;
      const posArr = new Float32Array(tile.nearPos.subarray(off * 3, (off + cnt) * 3));
      const colSrc = tile.nearCol;
      const semSrc = tile.nearSem;
      const customRoof = new THREE.Color(roofColor);
      const colors = new Float32Array(cnt * 3);
      const flags = new Float32Array(cnt);
      const sems = new Float32Array(cnt);
      for (let i = 0; i < cnt; i++) {
        const sem = semSrc[off + i];
        if (sem === 2) posArr[i * 3 + 1] = -0.04;
        let r: number, gr: number, bl: number;
        if (customRoofChanged && sem === 1) {
          r = customRoof.r;
          gr = customRoof.g;
          bl = customRoof.b;
        } else {
          tmpCol.setRGB(
            colSrc[(off + i) * 3] / 255,
            colSrc[(off + i) * 3 + 1] / 255,
            colSrc[(off + i) * 3 + 2] / 255,
            THREE.SRGBColorSpace
          );
          r = tmpCol.r;
          gr = tmpCol.g;
          bl = tmpCol.b;
        }
        if (isSel) {
          r = 0.58 * r + 0.42 * tint.r;
          gr = 0.58 * gr + 0.42 * tint.g;
          bl = 0.58 * bl + 0.42 * tint.b;
        }
        colors[i * 3] = r;
        colors[i * 3 + 1] = gr;
        colors[i * 3 + 2] = bl;
        flags[i] = 0;
        sems[i] = sem;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      if (!relative) {
        g.setAttribute('uv', new THREE.BufferAttribute(tile.nearPaneUV.subarray(off * 2, (off + cnt) * 2), 2));
      }
      g.computeVertexNormals();
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setAttribute('facade', new THREE.BufferAttribute(flags, 1));
      g.setAttribute('sem', new THREE.BufferAttribute(sems, 1));
      if (heightScale !== 100) g.scale(1, heightScale / 100, 1);
      if (relative) g.translate(-b.anchor[0], 0, -b.anchor[2]);
      return g;
    }

    // Case 3: Original 3DBAG LoD 2.2 (orig22) or LoD 1.2 (far)
    const lvl: '2.2' | '1.2' = mode === 'orig22' ? '2.2' : '1.2';
    const rawSlice = lvl === '2.2' ? b.original['2.2'] : b.original['1.2'];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(rawSlice || []), 3));
    g.computeVertexNormals();
    const cnt = g.attributes.position.count;
    const colors = new Float32Array(cnt * 3);
    const flags = new Float32Array(cnt);
    const sems = new Float32Array(cnt);
    const [walls, roofs] = b.lod[lvl];
    const wallCol = new THREE.Color(this.variant === 'blender' ? b.blenderWall : b.brick);
    const roofCol = new THREE.Color(roofColor);
    for (let i = 0; i < cnt; i++) {
      const isRoof = i >= walls && i < walls + roofs;
      const c = isRoof ? roofCol : wallCol;
      let r = c.r;
      let gr = c.g;
      let bl = c.b;
      if (isSel) {
        r = 0.58 * r + 0.42 * tint.r;
        gr = 0.58 * gr + 0.42 * tint.g;
        bl = 0.58 * bl + 0.42 * tint.b;
      }
      colors[i * 3] = r;
      colors[i * 3 + 1] = gr;
      colors[i * 3 + 2] = bl;
      flags[i] = !relative && this.facade && lvl === '2.2' && i < walls ? 1 : 0;
      sems[i] = isRoof ? 1 : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('facade', new THREE.BufferAttribute(flags, 1));
    g.setAttribute('sem', new THREE.BufferAttribute(sems, 1));
    if (heightScale !== 100) g.scale(1, heightScale / 100, 1);
    if (relative) g.translate(-b.anchor[0], 0, -b.anchor[2]);
    return g;
  }

  private rebuildTileMeshes(tile: AmsTileState, which: 'near' | 'far' | 'orig22' | 'all') {
    const buildLayer = (layer: 'near' | 'far' | 'orig22') => {
      if (layer === 'near' && !tile.nearPos) return;
      if (layer === 'far' && !tile.farPos) return;
      if (layer === 'orig22' && !tile.orig22Pos) return;

      const ends: number[] = [];
      let end = 0;
      const parts = tile.buildings.map((b) => {
        const g = this.buildGeometryForBuilding(b, tile, layer, false);
        g.translate(0, this.street.base(b.id), 0);
        if (!g.hasAttribute('uv')) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        }
        end += g.attributes.position.count / 3;
        ends.push(end);
        b.end = end;
        return g;
      });
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const mesh = new THREE.Mesh(merged, this.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;

      if (layer === 'near') {
        if (tile.nearMesh) {
          this.tileGroup.remove(tile.nearMesh);
          tile.nearMesh.geometry.dispose();
        }
        tile.nearMesh = mesh;
        tile.nearEnds = ends;
      } else if (layer === 'far') {
        if (tile.farMesh) {
          this.tileGroup.remove(tile.farMesh);
          tile.farMesh.geometry.dispose();
        }
        tile.farMesh = mesh;
        tile.farEnds = ends;
      } else {
        if (tile.orig22Mesh) {
          this.tileGroup.remove(tile.orig22Mesh);
          tile.orig22Mesh.geometry.dispose();
        }
        tile.orig22Mesh = mesh;
        tile.orig22Ends = ends;
      }
      this.tileGroup.add(mesh);
    };

    if (which === 'all') {
      buildLayer('far');
      buildLayer('near');
      buildLayer('orig22');
    } else {
      buildLayer(which);
    }
  }

  /** Localized rebuild of ONLY the specified tile IDs (1 tile on single-building edit/merge/revert). */
  rebuildTiles(tileIds: string[]) {
    if (!this.loaded || !tileIds.length) return;
    const t0 = performance.now();
    const rebuilt: string[] = [];
    for (const tid of tileIds) {
      const tile = this.tiles.get(tid);
      if (!tile) continue;
      this.rebuildTileMeshes(tile, 'all');
      this.syncTileVisibility(tile);
      rebuilt.push(tid);
    }
    const elapsed = performance.now() - t0;
    this.rebuildStats = {
      totalRebuilds: this.rebuildStats.totalRebuilds + 1,
      lastAffectedTiles: rebuilt.length,
      lastAffectedTileIds: rebuilt,
      lastRebuildMs: +elapsed.toFixed(2),
    };
    this.scheduler?.recordLocalizedRebuild(rebuilt.length, elapsed);
    this.onShadowDirty?.();
  }

  /** Localized rebuild for a single building (rebuilds ONLY its owning tile). */
  rebuildBuilding(buildingId: string) {
    const b = this.buildingById.get(buildingId);
    if (!b) return;
    this.rebuildTiles([b.tileId]);
  }

  /**
   * General rebuild entry point:
   * - If a target buildingId is supplied, rebuilds ONLY that building's tile.
   * - Otherwise rebuilds all loaded tiles (e.g. F3 global variant/facade toggle).
   */
  rebuild(targetBuildingId?: string) {
    if (!this.loaded) return;
    if (targetBuildingId) {
      this.rebuildBuilding(targetBuildingId);
      return;
    }
    this.rebuildTiles([...this.tiles.keys()]);
  }

  async exportSelectedGlb(includeRefined = true) {
    if (!this.selected) return;
    const tile = this.tiles.get(this.selected.tileId);
    if (!tile) return;
    if (includeRefined && !tile.nearPos) {
      // Fetch near chunk synchronously before export if not loaded yet
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.near.file}`);
      if (resp.ok) {
        const ab = await resp.arrayBuffer();
        const verts = tile.meta.resources.near.verts;
        tile.nearPos = new Float32Array(ab, 0, verts * 3);
        tile.nearCol = new Uint8Array(ab, verts * 12, verts * 3);
        tile.nearSem = new Uint8Array(ab, verts * 15, verts);
        tile.nearPaneUV = finishFacades(tile.nearPos, tile.nearSem, tile.nearCol);
      }
    } else if (!includeRefined) {
      await this.ensureBuildingOrig22(this.selected);
    }
    const g = this.buildGeometryForBuilding(this.selected, tile, includeRefined ? 'near' : 'orig22', true);
    await exportBuildingGlb(this.selected, g);
    g.dispose();
  }

  getBuildingAsOsmDomain(b: AmsBuilding): OsmDesignDomain {
    const baseY = this.street.base(b.id);
    const shortId = b.id.split('.').at(-1)?.slice(-6) || b.id;
    return {
      id: b.id,
      regionId: this.regionId,
      label: `3DBAG 建筑 #${shortId}`,
      source: '3DBAG / BAG Cadastral Footprint',
      minX: b.bbox[0],
      maxX: b.bbox[3],
      minZ: b.bbox[2],
      maxZ: b.bbox[5],
      groundY: baseY,
      height: Math.max(3, b.bbox[4] - Math.min(0, b.bbox[1])),
    };
  }

  getAllAsOsmDomains(): OsmDesignDomain[] {
    return this.buildings.map((b) => this.getBuildingAsOsmDomain(b));
  }

  async exportSelectedPackageZip(baseRevisionId: string | null) {
    if (!this.selected) return { seamCount: 0, neighborCount: 0 };
    const tile = this.tiles.get(this.selected.tileId);
    if (!tile) return { seamCount: 0, neighborCount: 0 };
    if (!tile.nearPos) {
      const resp = await fetch(`/data/amsterdam-tiles/${tile.meta.resources.near.file}`);
      if (resp.ok) {
        const ab = await resp.arrayBuffer();
        const verts = tile.meta.resources.near.verts;
        tile.nearPos = new Float32Array(ab, 0, verts * 3);
        tile.nearCol = new Uint8Array(ab, verts * 12, verts * 3);
        tile.nearSem = new Uint8Array(ab, verts * 15, verts);
        tile.nearPaneUV = finishFacades(tile.nearPos, tile.nearSem, tile.nearCol);
      }
    }
    const g = this.buildGeometryForBuilding(this.selected, tile, 'near', true);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = this.selected.id;
    mesh.userData = { id: this.selected.id, domainId: this.selected.id, regionId: this.regionId };
    const targetDomain = this.getBuildingAsOsmDomain(this.selected);
    const siblings = this.getAllAsOsmDomains();
    try {
      return await exportBuildPackageZip({
        domain: targetDomain,
        siblings,
        modelObject: mesh,
        baseRevisionId,
      });
    } finally {
      g.dispose();
      mat.dispose();
    }
  }

  validateImportedGlb(
    b: AmsBuilding,
    parsed: ParsedGlbGeometry,
    byteLength: number,
    manifest: PackageManifest | null,
    currentBaseRevisionId: string | null
  ): DomainValidationReport {
    const domain = this.getBuildingAsOsmDomain(b);
    const siblings = this.getAllAsOsmDomains();
    const seams = detectSharedSeams(domain, siblings);
    const [cx, cz] = domainCenter(domain);
    const localPositions = new Float32Array(parsed.positions.length);
    for (let i = 0; i < parsed.positions.length; i += 3) {
      localPositions[i] = parsed.positions[i] - cx;
      localPositions[i + 1] = parsed.positions[i + 1];
      localPositions[i + 2] = parsed.positions[i + 2] - cz;
    }
    return validateDomainMesh({
      domain,
      seams,
      positions: localPositions,
      byteLength,
      manifest,
      currentBaseRevisionId,
    });
  }

  setViolationOverlay(b: AmsBuilding | null, report: DomainValidationReport | null) {
    while (this.violationGroup.children.length) {
      const obj = this.violationGroup.children[0];
      this.violationGroup.remove(obj);
      obj.traverse((child: any) => {
        child.geometry?.dispose?.();
        child.material?.dispose?.();
      });
    }
    if (!b || !report || report.ok) return;
    const domain = this.getBuildingAsOsmDomain(b);
    const [cx, cz] = domainCenter(domain);
    const yBase = domain.groundY;

    if (report.outOfBoundsPoints.length > 0) {
      const pts = new Float32Array(report.outOfBoundsPoints.length * 3);
      for (let i = 0; i < report.outOfBoundsPoints.length; i++) {
        const [x, y, z] = report.outOfBoundsPoints[i];
        pts[i * 3] = cx + x;
        pts[i * 3 + 1] = yBase + y;
        pts[i * 3 + 2] = cz + z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const mat = new THREE.PointsMaterial({
        color: 0xff5c5c,
        size: 0.72,
        sizeAttenuation: true,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const cloud = new THREE.Points(geo, mat);
      cloud.renderOrder = 14;
      this.violationGroup.add(cloud);
    }

    if (report.seamGapSegments.length > 0) {
      const segs = new Float32Array(report.seamGapSegments.length * 6);
      for (let i = 0; i < report.seamGapSegments.length; i++) {
        const [a, e] = report.seamGapSegments[i];
        segs[i * 6] = cx + a[0];
        segs[i * 6 + 1] = yBase + a[1];
        segs[i * 6 + 2] = cz + a[2];
        segs[i * 6 + 3] = cx + e[0];
        segs[i * 6 + 4] = yBase + e[1];
        segs[i * 6 + 5] = cz + e[2];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xff5c5c,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.renderOrder = 14;
      this.violationGroup.add(lines);
    }
  }

  // ---------- TileProviderDebugSource ----------
  getDebugBoxes(): TileDebugBox[] {
    if (!this.loaded || !this.group.visible) return [];
    const boxes: TileDebugBox[] = [];
    for (const tile of this.tiles.values()) {
      const fetching =
        this.scheduler?.isPending(`${this.providerId}:${tile.meta.id}:near`) ||
        this.scheduler?.isPending(`${this.providerId}:${tile.meta.id}:far`) ||
        false;
      boxes.push({
        id: tile.meta.id,
        regionId: this.regionId,
        lod: tile.activeLod,
        state: fetching ? 'fetching' : tile.state,
        bbox: tile.meta.renderBbox,
      });
    }
    return boxes;
  }

  getProviderSummary() {
    let visible = 0;
    let cached = 0;
    let fetching = 0;
    let memoryBytes = 0;
    const lodCounts: Partial<Record<TileLodLevel, number>> = { high: 0, low: 0, hidden: 0 };
    for (const tile of this.tiles.values()) {
      memoryBytes += tile.memoryBytes;
      if (tile.activeLod !== 'hidden') {
        visible++;
        lodCounts[tile.activeLod] = (lodCounts[tile.activeLod] ?? 0) + 1;
      } else if (tile.farPos || tile.nearPos) {
        cached++;
        lodCounts.hidden = (lodCounts.hidden ?? 0) + 1;
      }
      if (
        this.scheduler?.isPending(`${this.providerId}:${tile.meta.id}:near`) ||
        this.scheduler?.isPending(`${this.providerId}:${tile.meta.id}:far`)
      ) {
        fetching++;
      }
    }
    return { visible, cached, fetching, memoryBytes, lodCounts };
  }

  // ---------- 2D World Map Overlay ----------
  private footprints = new Map<string, Path2D>();
  private surfacePaths: { path: Path2D; fill: string; stroke?: string; lw: number }[] | null = null;

  drawMap2D({ ctx, scale, toX, toY, revisions, showLayerPR }: Map2DContext) {
    if (this.surface) {
      if (!this.surfacePaths) {
        const layers: { keys: string[]; fill: string; stroke?: string; lw: number }[] = [
          { keys: ['waterdeel'], fill: '#a1d7e2', lw: 0.8 },
          { keys: ['begroeidterreindeel', 'ondersteunendwegdeel'], fill: '#b7dab0', lw: 0.8 },
          { keys: ['overbruggingsdeel', 'voetpad', 'inrit', 'parkeervlak'], fill: '#faf9f6', lw: 0.8 },
          { keys: ['rijbaan lokale weg', 'OV-baan'], fill: '#fff', stroke: '#fff', lw: 0.8 },
          { keys: ['fietspad'], fill: '#f5dfb7', lw: 0.8 },
        ];
        this.surfacePaths = layers.map(({ keys, fill, stroke, lw }) => {
          const path = new Path2D();
          for (const k of keys) {
            const pts = this.surface!.triangles[k];
            if (!pts) continue;
            for (let i = 0; i < pts.length; i += 3) {
              const a = pts[i], b = pts[i + 1], c = pts[i + 2];
              if (!a || !b || !c) continue;
              path.moveTo(a[0], a[2]);
              path.lineTo(b[0], b[2]);
              path.lineTo(c[0], c[2]);
              path.closePath();
            }
          }
          return { path, fill, stroke, lw };
        });
      }
      ctx.save();
      ctx.translate(toX(0), toY(0));
      ctx.scale(scale, scale);
      for (const layer of this.surfacePaths) {
        ctx.fillStyle = layer.fill;
        ctx.fill(layer.path);
        if (layer.stroke) {
          ctx.strokeStyle = layer.stroke;
          ctx.lineWidth = layer.lw / scale;
          ctx.stroke(layer.path);
        }
      }
      ctx.restore();
    }

    // Draw building footprints using LoD 1.2 ground triangles when available, or bbox fallback
    ctx.save();
    ctx.translate(toX(0), toY(0));
    ctx.scale(scale, scale);
    ctx.lineWidth = 0.9 / scale;
    ctx.lineJoin = 'round';
    for (const b of this.buildings) {
      let path = this.footprints.get(b.id);
      if (!path) {
        const pos = b.original['1.2'];
        if (pos && pos.length) {
          const [walls, roofs, grounds] = b.lod['1.2'];
          const start = (walls + roofs) * 3;
          const edges = new Map<string, [number, number]>();
          for (let k = start; k < start + grounds * 3; k += 9) {
            for (let j = 0; j < 3; j++) {
              const i = k + j * 3, next = k + ((j + 1) % 3) * 3;
              const key = [i, next].map((n) => `${pos[n]},${pos[n + 2]}`).sort().join(':');
              if (!edges.delete(key)) edges.set(key, [i, next]);
            }
          }
          path = new Path2D();
          const remaining = [...edges.values()];
          while (remaining.length) {
            const [a, endIdx] = remaining.pop()!;
            path.moveTo(pos[a], pos[a + 2]);
            let end = endIdx;
            while (true) {
              path.lineTo(pos[end], pos[end + 2]);
              const next = remaining.findIndex((pair) => pair.some((n) => pos[n] === pos[end] && pos[n + 2] === pos[end + 2]));
              if (next < 0) break;
              const [u, v] = remaining.splice(next, 1)[0];
              end = pos[u] === pos[end] && pos[u + 2] === pos[end + 2] ? v : u;
            }
            path.closePath();
          }
          this.footprints.set(b.id, path);
        } else {
          // Bbox fallback while far chunk streams
          path = new Path2D();
          path.rect(b.bbox[0], b.bbox[2], b.bbox[3] - b.bbox[0], b.bbox[5] - b.bbox[2]);
        }
      }
      const revised = showLayerPR && this.mergedOverrides.has(b.id);
      ctx.fillStyle = revised ? '#ffe2a0' : '#e1ddd5';
      ctx.strokeStyle = revised ? '#bd7023' : '#c5c2ba';
      ctx.fill(path, 'evenodd');
      ctx.stroke(path);
    }
    ctx.restore();

    for (const [x, z] of this.surface?.trees ?? []) {
      ctx.fillStyle = '#a5cf98';
      ctx.beginPath();
      ctx.arc(toX(x), toY(z), Math.min(7, scale * 1.24), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '600 12px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const [name, x, z, angle] of [['Singel', -81, -22, -1.446], ['Spuistraat', -11, -39, -1.424], ['Singel', -94, 83, -1.446]] as const) {
      ctx.save();
      ctx.translate(toX(x), toY(z));
      ctx.rotate(angle);
      ctx.lineWidth = 3;
      ctx.strokeStyle = name === 'Singel' ? '#bce4eb' : '#fff';
      ctx.fillStyle = name === 'Singel' ? '#337586' : '#6a6962';
      ctx.strokeText(name, 0, 4);
      ctx.fillText(name, 0, 4);
      ctx.restore();
    }

    if (showLayerPR) {
      for (const r of revisions) {
        if (r.status !== 'merged' || r.payload?.kind !== 'building_glb') continue;
        const b = this.buildingById.get(r.payload.buildingId);
        if (!b) continue;
        const rx = toX(b.anchor[0]);
        const ry = toY(b.anchor[2]);
        ctx.fillStyle = '#f59f00';
        ctx.beginPath();
        ctx.arc(rx, ry, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    }
  }

  worldFromMapClick(normX: number, normY: number) {
    return {
      x: (normX - 0.5) * 240,
      z: (normY - 0.5) * 240,
    };
  }
}
