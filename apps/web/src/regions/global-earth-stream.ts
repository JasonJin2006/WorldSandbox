import { buildingRule } from './building-rules';
import { PlateauSample } from './plateau-sample';
import * as THREE from 'three';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { indexSceneTile } from '../tiles/place-layer';
import { getVectorTile,isOfflineOnly } from '../tile-source';
import {
  EARTH_CIRC_M,
  HALF_EARTH_CIRC_M,
  mercatorToWgs84,
  mercatorToXyz,
  wgs84ToMercator,
  xyzTileToLocalBbox,
} from '../tiles/tile-coord';
import type { WorldTileScheduler } from '../tiles/tile-scheduler';
import type { TileDebugBox, TileLodLevel, TileProviderDebugSource } from '../tiles/tile-types';

const ZOOM = 14;
const NUM_TILES = 2 ** ZOOM;
const MAX_CACHED_HIDDEN_TILES = 12;

export interface CutoutBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** WGS-84 (lon, lat) -> Web Mercator meters (mx, my) where +mx = East, +my = North */
export function lonLatToMercator(lon: number, lat: number): [number, number] {
  return wgs84ToMercator(lon, lat);
}

export function mercatorToLonLat(mx: number, my: number): [number, number] {
  return mercatorToWgs84(mx, my);
}

function signedArea(ring: { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i].x * ring[i + 1].y - ring[i + 1].x * ring[i].y;
  }
  return s * 0.5;
}

import { landingField,roadWidths as ROAD_WIDTH } from '../tiles/landing';
import type { GeoPoint } from '@worldsandbox/world-schema';

interface OsmBuildingDomainRecord {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  groundY: number;
  height: number;
  polygon: [number, number][];
}

interface BuiltTile {
  key: string;
  tx: number;
  ty: number;
  group: THREE.Group;
  buildings: number;
  grades: {B:number;C:number;renderOnly:number};
  colliders: Array<[number, number, number, number]>;
  domainFeatures: OsmBuildingDomainRecord[];
  estimatedBytes: number;
  visible: boolean;
  lastUsedAt: number;
}

/**
 * Infinite rolling z14 white-box earth streamer integrated with WorldTileScheduler.
 *
 * Phase 2 upgrades:
 * - Stale-async protection: discards any fetch/build whose origin changed or left wantedKeys
 * - Bounded retry: retries failed tiles even when player stands still on the same center tile
 * - LRU cache for recently unloaded tiles (instant cache hits on rapid back-and-forth)
 * - Shared materials across all whitebox tiles (zero per-tile material churn)
 * - Movement-direction priority & F3 debug telemetry / wireframe bounds
 */
export class GlobalEarthStream implements TileProviderDebugSource {
  readonly providerId = 'global-earth';
  readonly group = new THREE.Group();
  originLat = 52.37073;
  originLon = 4.88943;
  plateau?: PlateauSample;
  private sampleRequest?: AbortController;
  private originMx = 0;
  private originMy = 0;
  private cosLat = 1;

  // Cache local surface samples so remote players do not raycast a whole tile each frame.
  private heights=new Map<string,number>();
  private groundRay=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,2);
  groundHeight(x:number,z:number){
    const key=Math.round(x*2)+':'+Math.round(z*2);
    const cached=this.heights.get(key);if(cached!==undefined)return cached;
    const ray=this.groundRay;ray.ray.origin.set(x,1,z);
    let y=0;
    for(const t of this.tiles.values())if(t.visible){
      for(const o of t.group.children){
        if(!(o instanceof THREE.Mesh)||o.material===this.matBuilding)continue;
        const g=o.geometry;if(!g.boundingBox)g.computeBoundingBox();
        const b=g.boundingBox;if(x<b.min.x||x>b.max.x||z<b.min.z||z>b.max.z)continue;
        const hit=ray.intersectObject(o,false)[0];if(hit)y=Math.max(y,hit.point.y);
      }
    }
    if(this.heights.size>=2048)this.heights.clear();
    this.heights.set(key,y);return y;
  }
  private tiles = new Map<string, BuiltTile>();
  private wantedKeys = new Set<string>();
  private cutout: CutoutBox | null = null;
  private lastCenterKey = '';
  private lastRetryCheckAt = 0;
  private scheduler: WorldTileScheduler | null = null;

  // Shared materials (never disposed per tile) — tiered polygonOffset eliminates far-view ground Z-fighting
  private readonly matGrass = new THREE.MeshLambertMaterial({
    color: '#c4d7a4',
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 3,
  });
  private readonly matPark = new THREE.MeshLambertMaterial({
    color: '#c7daa7',
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  private readonly matWater = new THREE.MeshLambertMaterial({
    color: '#6ca9c2',
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  private readonly matRoad = new THREE.MeshLambertMaterial({
    color: '#d5d2cc',
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  private readonly matBuilding = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

  onTilesChanged?: () => void;

  constructor(scheduler?: WorldTileScheduler) {
    if (scheduler) {
      this.attachScheduler(scheduler);
    }
    this.setOrigin(52.37073, 4.88943, null);
  }

  // Remove only the background sheets inside a fully surfaced district.
  // Four outward normals + intersection clip the interior even for long crossing roads.
  maskGround(floor: THREE.Material, bounds?: CutoutBox) {
    const planes = bounds ? [
      new THREE.Plane(new THREE.Vector3(1,0,0), -bounds.maxX),
      new THREE.Plane(new THREE.Vector3(-1,0,0), bounds.minX),
      new THREE.Plane(new THREE.Vector3(0,0,1), -bounds.maxZ),
      new THREE.Plane(new THREE.Vector3(0,0,-1), bounds.minZ),
    ] : null;
    for (const mat of [floor, this.matRoad, this.matPark, this.matGrass, this.matWater]) {
      mat.clippingPlanes = planes;
      mat.clipIntersection = true;
      mat.needsUpdate = true;
    }
  }

  attachScheduler(scheduler: WorldTileScheduler) {
    this.scheduler = scheduler;
    scheduler.registerProvider(this);
  }

  setOrigin(lat: number, lon: number, cutout: CutoutBox | null) {
    this.sampleRequest?.abort();
    this.plateau?.dispose();
    this.plateau = undefined;
    if (lat===35.6595 && lon===139.7016 && ['localhost','127.0.0.1'].includes(location.hostname)
        && new URLSearchParams(location.search).has('plateau')) {
      const {signal}=this.sampleRequest=new AbortController();
      PlateauSample.load(signal).then(sample=>{
        if(signal.aborted) return sample.dispose();
        this.plateau=sample;
        this.group.add(sample.group);
        this.scheduler?.invalidateProvider(this.providerId);
        this.clearAllTiles();
        this.lastCenterKey='';
        this.onTilesChanged?.();
      }).catch(e=>{ if(!signal.aborted) console.warn('PLATEAU fallback',e); });
    }
    this.originLat = lat;
    this.originLon = lon;
    const [mx, my] = lonLatToMercator(lon, lat);
    this.originMx = mx;
    this.originMy = my;
    this.cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    this.cutout = cutout;
    this.lastCenterKey = '';
    this.wantedKeys.clear();
    this.scheduler?.invalidateProvider(this.providerId);
    this.clearAllTiles();
  }

  /** Convert local Three.js (x=East, z=South) meters to (lon, lat). */
  localToLonLat(lx: number, lz: number): [number, number] {
    const mx = this.originMx + lx / this.cosLat;
    const my = this.originMy - lz / this.cosLat;
    return mercatorToLonLat(mx, my);
  }

  /** Convert WGS-84 (lon, lat) to local Three.js (x=East, z=South) meters around current floating origin. */
  lonLatToLocal(lon: number, lat: number): [number, number] {
    const [mx, my] = lonLatToMercator(lon, lat);
    let dmx = mx - this.originMx;
    if (dmx > HALF_EARTH_CIRC_M) dmx -= EARTH_CIRC_M;
    if (dmx < -HALF_EARTH_CIRC_M) dmx += EARTH_CIRC_M;
    const lx = dmx * this.cosLat;
    const lz = -(my - this.originMy) * this.cosLat;
    return [lx, lz];
  }

  /** Warm vector tile cache for a fast-travel destination before origin switch. */
  preloadGeo(lat: number, lon: number) {
    const [mx, my] = lonLatToMercator(lon, lat);
    const [cx, cy] = mercatorToXyz(mx, my, ZOOM);
    void getVectorTile(ZOOM, cx, cy).catch(() => {});
  }

  // Prepare a real mesh off-scene. Do not change the current origin before server confirmation.
  async prepareLanding(dest:GeoPoint){
    const [mx,my]=lonLatToMercator(dest.lon,dest.lat),[tx,ty]=mercatorToXyz(mx,my,ZOOM);
    const offline=isOfflineOnly(),buf=await getVectorTile(ZOOM,tx,ty);
    if(!buf||offline!==isOfflineOnly())throw Error('目的地街区瓦片不可用，已留在原地');
    const field=landingField(new VectorTile(new PbfReader(buf)),tx,ty);
    const heading=field.heading(dest);
    if(heading===null)throw Error('当前地图无法确认下车点，请换一站');
    const key=ZOOM+'/'+tx+'/'+ty;
    // Mesh creation is synchronous; the temporary origin cannot be observed by a render frame.
    const saved=[this.originMx,this.originMy,this.cosLat],cut=this.cutout,plateau=this.plateau;
    let built:BuiltTile;
    try{
      this.originMx=mx;this.originMy=my;this.cosLat=Math.cos(dest.lat*Math.PI/180);
      this.cutout=null;this.plateau=undefined;
      built=this.buildTileMesh(buf,tx,ty,key,offline);
    }finally{
      [this.originMx,this.originMy,this.cosLat]=saved;this.cutout=cut;this.plateau=plateau;
    }
    const ray=new THREE.Raycaster(new THREE.Vector3(0,2.5,0),new THREE.Vector3(0,-1,0),0,3);
    const ground=ray.intersectObjects(built.group.children).find(h=>(h.object as THREE.Mesh).material===this.matRoad);
    if(!ground||built.colliders.some(([l,r,t,b])=>l<.8&&r>-.8&&t<.8&&b>-.8)){
      this.disposeTileGeometries(built.group);throw Error('下车点缺少地面或被遮挡，请换一站');
    }
    let attached=false;
    return {
      heading,
      attach:()=>{
        if(attached||this.originMx!==mx||this.originMy!==my)return;
        attached=true;this.tiles.set(key,built);this.group.add(built.group);this.onTilesChanged?.();
      },
      discard:()=>{if(!attached)this.disposeTileGeometries(built.group);},
    };
  }

  private clearAllTiles() {
    this.heights.clear();
    let disposed = 0;
    for (const t of this.tiles.values()) {
      this.disposeTileGeometries(t.group);
      this.group.remove(t.group);
      disposed++;
    }
    this.tiles.clear();
    if (disposed) this.scheduler?.recordDisposed(disposed);
  }

  private disposeTileGeometries(g: THREE.Group) {
    g.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry?.dispose();
      }
    });
  }

  private evictLruIfNeeded() {
    const hidden: BuiltTile[] = [];
    for (const t of this.tiles.values()) {
      if (!t.visible) hidden.push(t);
    }
    if (hidden.length <= MAX_CACHED_HIDDEN_TILES) return;
    hidden.sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    const toDrop = hidden.length - MAX_CACHED_HIDDEN_TILES;
    for (let i = 0; i < toDrop; i++) {
      const victim = hidden[i];
      this.disposeTileGeometries(victim.group);
      this.group.remove(victim.group);
      this.tiles.delete(victim.key);
      this.scheduler?.recordDisposed(1);
    }
  }

  /**
   * Ensure the rolling ring of z14 tiles around local position (px, pz) is loaded/visible,
   * cache recently exited tiles via LRU, cancel out-of-range fetches, and retry failed tiles
   * even when the center tile has not changed.
   */
  updateAround(px: number, pz: number, radius = 1, velX = 0, velZ = 0) {
    const mx = this.originMx + px / this.cosLat;
    const my = this.originMy - pz / this.cosLat;
    const [cx, cy] = mercatorToXyz(mx, my, ZOOM);
    const centerKey = `${cx}/${cy}/${radius}`;
    const now = performance.now();

    // Check if center changed OR if we have missing wanted tiles that may be eligible for retry
    const hasMissingWanted = this.hasMissingWantedTiles();
    if (centerKey === this.lastCenterKey) {
      if (!hasMissingWanted || now - this.lastRetryCheckAt < 500) return;
      this.lastRetryCheckAt = now;
    } else {
      this.lastCenterKey = centerKey;
      this.lastRetryCheckAt = now;
    }

    const nextWanted = new Set<string>();
    const coords: [number, number, string][] = [];
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const tx = (((cx + dx) % NUM_TILES) + NUM_TILES) % NUM_TILES;
        const ty = Math.max(0, Math.min(NUM_TILES - 1, cy + dy));
        const key = `${ZOOM}/${tx}/${ty}`;
        nextWanted.add(key);
        coords.push([tx, ty, key]);
      }
    }

    // Cancel any previously wanted tasks that exited range
    for (const prevKey of this.wantedKeys) {
      if (!nextWanted.has(prevKey)) {
        this.scheduler?.cancelTask(`${this.providerId}:${prevKey}`);
      }
    }
    this.wantedKeys = nextWanted;

    // Show cached tiles in range; hide tiles outside range (keep in LRU pool)
    let visibilityChanged = false;
    for (const [key, tile] of this.tiles) {
      const shouldShow = nextWanted.has(key);
      if (tile.visible !== shouldShow) {
        tile.visible = shouldShow;
        tile.group.visible = shouldShow;
        if (shouldShow) {
          tile.lastUsedAt = now;
          this.scheduler?.recordCacheHit();
        }
        visibilityChanged = true;
      } else if (shouldShow) {
        tile.lastUsedAt = now;
      }
    }
    this.evictLruIfNeeded();
    if (visibilityChanged){this.heights.clear();this.onTilesChanged?.();}

    const speed = Math.hypot(velX, velZ);
    const dirX = speed > 0.2 ? velX / speed : 0;
    const dirZ = speed > 0.2 ? velZ / speed : 0;

    for (const [tx, ty, key] of coords) {
      if (this.tiles.has(key)) continue;
      const distTiles = Math.hypot(tx - cx, ty - cy);
      // Forward movement bonus: tile in direction of travel gets higher priority
      const forwardDot = distTiles > 0.01 ? ((tx - cx) * dirX + (ty - cy) * dirZ) / distTiles : 1;
      const priority = 100 - distTiles * 22 + forwardDot * 12 + (distTiles === 0 ? 40 : 0);
      this.scheduleTile(tx, ty, key, priority, distTiles === 0);
    }
  }

  private hasMissingWantedTiles(): boolean {
    for (const key of this.wantedKeys) {
      if (!this.tiles.has(key)) return true;
    }
    return false;
  }

  private scheduleTile(tx: number, ty: number, key: string, priority: number, essential: boolean) {
    const taskKey = `${this.providerId}:${key}`;
    const snapOriginMx = this.originMx;
    const snapOriginMy = this.originMy;

    const runFetch = async (signal?: AbortSignal) => {
      const offline=isOfflineOnly();
      const buf = await getVectorTile(ZOOM, tx, ty);
      if (signal?.aborted) return null;
      if (!buf) return null;
      if (snapOriginMx !== this.originMx || snapOriginMy !== this.originMy) return null;
      if (!this.wantedKeys.has(key) || this.tiles.has(key)) return null;

      return {
        bytes: buf.byteLength,
        build: () => {
          // Final stale guard right before GPU buffer creation
          if (snapOriginMx !== this.originMx || snapOriginMy !== this.originMy) return;
          if (!this.wantedKeys.has(key) || this.tiles.has(key)) return;
          const built = this.buildTileMesh(buf, tx, ty, key,offline);
          this.heights.clear();
          this.tiles.set(key, built);
          this.group.add(built.group);
          this.onTilesChanged?.();
        },
      };
    };

    if (this.scheduler) {
      this.scheduler.enqueue({
        key: taskKey,
        providerId: this.providerId,
        priority,
        essential,
        estimatedBytes: 180 * 1024,
        execute: (signal) => runFetch(signal),
      });
    } else {
      void runFetch().then((res) => res?.build());
    }
  }

  private tilePixelToLocal(tx: number, ty: number, px: number, py: number, extent: number): [number, number] {
    const tileMercSize = EARTH_CIRC_M / NUM_TILES;
    const tileMinMx = -HALF_EARTH_CIRC_M + tx * tileMercSize;
    const tileMaxMy = HALF_EARTH_CIRC_M - ty * tileMercSize;
    let dMx = tileMinMx + (px / extent) * tileMercSize - this.originMx;
    if (dMx > HALF_EARTH_CIRC_M) dMx -= EARTH_CIRC_M;
    if (dMx < -HALF_EARTH_CIRC_M) dMx += EARTH_CIRC_M;
    const dMy = tileMaxMy - (py / extent) * tileMercSize - this.originMy;
    return [dMx * this.cosLat, -dMy * this.cosLat];
  }

  private inCutout(x: number, z: number): boolean {
    const c = this.cutout;
    if (!c) return false;
    return x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ;
  }

  private triangulateRings(
    rings: { x: number; y: number }[][],
    tx: number,
    ty: number,
    extent: number,
    yVal: number
  ): number[] {
    const verts: number[] = [];
    if (!rings.length) return verts;
    const strip = (r: { x: number; y: number }[]) =>
      r.length > 1 && r[0].x === r[r.length - 1].x && r[0].y === r[r.length - 1].y ? r.slice(0, -1) : r;
    const outerRaw = strip(rings[0]);
    if (outerRaw.length < 3) return verts;
    const outer = outerRaw.map((p) => {
      const [lx, lz] = this.tilePixelToLocal(tx, ty, p.x, p.y, extent);
      return new THREE.Vector2(lx, lz);
    });
    const holes: THREE.Vector2[][] = [];
    for (let h = 1; h < rings.length; h++) {
      const hr = strip(rings[h]);
      if (hr.length >= 3) {
        holes.push(
          hr.map((p) => {
            const [lx, lz] = this.tilePixelToLocal(tx, ty, p.x, p.y, extent);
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
      // skip degenerate polygon
    }
    return verts;
  }

  private buildTileMesh(buf: ArrayBuffer, tx: number, ty: number, key: string,offline:boolean): BuiltTile {
    const vt = new VectorTile(new PbfReader(buf));
    indexSceneTile(vt,tx,ty,offline);
    const g = new THREE.Group();
    let totalBytes = 0;

    // Base ground patch slightly below refined district y=0 so curated ground sits cleanly on top
    const yOff = this.cutout ? -0.26 : 0.0;

    const addFlat = (
      layer: any,
      yVal: number,
      mat: THREE.MeshLambertMaterial,
      filter?: (p: any) => boolean
    ) => {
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
          pos.push(...this.triangulateRings(grp, tx, ty, extent, yVal + yOff));
        }
      }
      if (!pos.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      totalBytes += pos.length * 4;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      g.add(mesh);
    };

    addFlat(vt.layers.landcover, 0.04, this.matGrass, (p) => p.class === 'grass' || p.class === 'wood');
    addFlat(vt.layers.park, 0.09, this.matPark);
    addFlat(vt.layers.water, 0.14, this.matWater);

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
          for (let i = 1; i < line.length; i++) {
            const [x1, z1] = this.tilePixelToLocal(tx, ty, line[i - 1].x, line[i - 1].y, extent);
            const [x2, z2] = this.tilePixelToLocal(tx, ty, line[i].x, line[i].y, extent);
            const len = Math.hypot(x2 - x1, z2 - z1);
            if (len < 0.4) continue;
            const nx = (-(z2 - z1) / len) * hw;
            const nz = ((x2 - x1) / len) * hw;
            const ry = 0.21 + yOff;
            pos.push(
              x1 + nx, ry, z1 + nz, x1 - nx, ry, z1 - nz, x2 + nx, ry, z2 + nz,
              x2 + nx, ry, z2 + nz, x1 - nx, ry, z1 - nz, x2 - nx, ry, z2 - nz
            );
          }
        }
      }
      if (pos.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.computeVertexNormals();
        totalBytes += pos.length * 4 * 2;
        const mesh = new THREE.Mesh(geo, this.matRoad);
        mesh.receiveShadow = true;
        g.add(mesh);
      }
    }

    // Matte clay-white buildings (skipping any building inside the curated refined cutout patch!)
    let buildings = 0;
    const grades={B:0,C:0,renderOnly:0};
    const colliders: Array<[number, number, number, number]> = [];
    const domainFeatures: OsmBuildingDomainRecord[] = [];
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

        const extent = feat.extent || 4096;
        const rings = feat.loadGeometry();
        const groups: any[] = [];
        for (const ring of rings) {
          if (ring.length < 4) continue;
          if (signedArea(ring) > 0 || !groups.length) groups.push([ring]);
          else groups[groups.length - 1].push(ring);
        }
        for (const grp of groups) {
          const outer = grp[0];
          let cx = 0;
          let cz = 0;
          let bMinX = Infinity;
          let bMaxX = -Infinity;
          let bMinZ = Infinity;
          let bMaxZ = -Infinity;
          const polyRing: [number, number][] = [];
          for (let i = 0; i < outer.length - 1; i++) {
            const [lx, lz] = this.tilePixelToLocal(tx, ty, outer[i].x, outer[i].y, extent);
            polyRing.push([lx, lz]);
            cx += lx;
            cz += lz;
            if (lx < bMinX) bMinX = lx;
            if (lx > bMaxX) bMaxX = lx;
            if (lz < bMinZ) bMinZ = lz;
            if (lz > bMaxZ) bMaxZ = lz;
          }
          const n = Math.max(1, outer.length - 1);
          if (this.inCutout(cx / n, cz / n) || this.plateau?.covers(cx/n,cz/n)) continue;
          if (minH < 2.2 && bMaxX > bMinX && bMaxZ > bMinZ) {
            colliders.push([bMinX, bMaxX, bMinZ, bMaxZ]);
          }

          // Prefer the upstream ID. Geometry fallback is scoped to this tile, not a persistent identity.
          const identity=feat.id!=null ? `mvt:${feat.id}` : `${key}:${outer.map((p:{x:number;y:number})=>`${p.x},${p.y}`).join(';')}`;
          const [lon,lat]=this.localToLonLat(cx/n,cz/n);
          const tokyo=lat>35.5 && lat<35.85 && lon>139.5 && lon<139.95;
          const rule=buildingRule(identity,props,tokyo?'tokyo':'default',minH);
          const h=rule.height+(this.plateau?.street.height(cx/n,cz/n) ?? 0);
          if (polyRing.length >= 3 && bMaxX - bMinX >= 1.5 && bMaxZ - bMinZ >= 1.5) {
            const shortId = feat.id != null ? String(feat.id) : `${tx}_${ty}_${buildings + 1}`;
            domainFeatures.push({
              id: `osm::${identity}`,
              label: `OSM 建筑域 #${shortId.slice(-6)}`,
              minX: bMinX,
              maxX: bMaxX,
              minZ: bMinZ,
              maxZ: bMaxZ,
              groundY: this.plateau?.street.height(cx / n, cz / n) ?? 0,
              height: Math.max(3, h - minH),
              polygon: polyRing,
            });
          }
          const shade=.89+(rule.seed%11)*.008;
          const tint=tokyo ? new THREE.Color(rule.color) : null;
          const wR=tint?.r ?? shade*.955, wG=tint?.g ?? shade*.955, wB=tint?.b ?? shade*.965;
          if(rule.grade==='B') grades.B++;
          else if(rule.grade==='C') grades.C++;
          else grades.renderOnly++;
          for (const ring of grp) {
            for (let i = 0; i < ring.length - 1; i++) {
              const [x0, z0] = this.tilePixelToLocal(tx, ty, ring[i].x, ring[i].y, extent);
              const [x1, z1] = this.tilePixelToLocal(tx, ty, ring[i + 1].x, ring[i + 1].y, extent);
              if (Math.hypot(x1 - x0, z1 - z0) < 0.25) continue;
              pos.push(
                x0, minH + yOff, z0, x1, minH + yOff, z1, x1, h + yOff, z1,
                x0, minH + yOff, z0, x1, h + yOff, z1, x0, h + yOff, z0
              );
              const ao = 0.84;
              col.push(
                wR * ao, wG * ao, wB * ao, wR * ao, wG * ao, wB * ao, wR, wG, wB,
                wR * ao, wG * ao, wB * ao, wR, wG, wB, wR, wG, wB
              );
            }
          }
          const roofVerts = this.triangulateRings(grp, tx, ty, extent, h + yOff);
          for (let i = 0; i < roofVerts.length; i += 3) {
            pos.push(roofVerts[i], roofVerts[i + 1], roofVerts[i + 2]);
            col.push(shade * 0.99, shade * 0.985, shade * 0.975);
          }
          buildings++;
        }
      }
      if (pos.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.computeVertexNormals();
        totalBytes += pos.length * 4 * 2;
        const mesh = new THREE.Mesh(geo, this.matBuilding);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      }
    }

    return {
      key,
      tx,
      ty,
      group: g,
      buildings, grades,
      colliders,
      domainFeatures,
      estimatedBytes: totalBytes,
      visible: true,
      lastUsedAt: performance.now(),
    };
  }

  getDesignDomains(regionId = 'global-whitebox') {
    const out: Array<OsmBuildingDomainRecord & { regionId: string; source: string }> = [];
    for (const tile of this.tiles.values()) {
      if (!tile.visible) continue;
      for (const f of tile.domainFeatures) {
        out.push({ ...f, regionId, source: 'OpenStreetMap 建筑轮廓' });
      }
    }
    return out;
  }

  isBlocked(px: number, pz: number, r = 0.72): boolean {
    for (const tile of this.tiles.values()) {
      if (!tile.visible) continue;
      for (const [x0, x1, z0, z1] of tile.colliders) {
        if (px + r > x0 && px - r < x1 && pz + r > z0 && pz - r < z1) return true;
      }
    }
    return false;
  }

  resolveMove(prevX: number, prevZ: number, nextX: number, nextZ: number, radius = 0.72) {
    if (!this.isBlocked(nextX, nextZ, radius)) return { x: nextX, z: nextZ };
    if (!this.isBlocked(nextX, prevZ, radius)) return { x: nextX, z: prevZ };
    if (!this.isBlocked(prevX, nextZ, radius)) return { x: prevX, z: nextZ };
    return { x: prevX, z: prevZ };
  }

  getBuildingGrades() {
    const total={B:0,C:0,renderOnly:0};
    for(const tile of this.tiles.values()) if(tile.visible){
      total.B+=tile.grades.B; total.C+=tile.grades.C; total.renderOnly+=tile.grades.renderOnly;
    }
    return total;
  }

  getActiveTileCount(): number {
    let count = 0;
    for (const t of this.tiles.values()) {
      if (t.visible) count++;
    }
    return count;
  }

  getDebugBoxes(): TileDebugBox[] {
    if (!this.group.visible) return [];
    const out: TileDebugBox[] = [];
    for (const t of this.tiles.values()) {
      if (!t.visible) continue;
      out.push({
        id: `earth_${t.key}`,
        regionId: 'global-whitebox',
        lod: 'whitebox',
        state: 'visible',
        bbox: xyzTileToLocalBbox(ZOOM, t.tx, t.ty, this.originMx, this.originMy, this.cosLat, 24),
      });
    }
    return out;
  }

  getProviderSummary() {
    let visible = 0;
    let cached = 0;
    let memoryBytes = this.plateau?.geometryBytes ?? 0;
    for (const t of this.tiles.values()) {
      memoryBytes += t.estimatedBytes;
      if (t.visible) visible++;
      else cached++;
    }
    let fetching = 0;
    if (this.scheduler) {
      for (const key of this.wantedKeys) {
        if (!this.tiles.has(key) && this.scheduler.isPending(`${this.providerId}:${key}`)) {
          fetching++;
        }
      }
    }
    const lodCounts: Partial<Record<TileLodLevel, number>> = { whitebox: visible };
    return { visible, cached, fetching, memoryBytes, lodCounts };
  }
}
