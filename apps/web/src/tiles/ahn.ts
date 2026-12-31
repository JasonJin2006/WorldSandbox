import * as T from 'three';
import type { WorldTileScheduler } from './tile-scheduler';
import type { ElevationTileProvider } from './tile-types';
import meta from '../../public/regions/nl-amsterdam/ahn/manifest.json';

// A single LOD for the whole 256 m patch: adjacent grids always share edge nodes.
export class AhnElevation implements ElevationTileProvider {
  readonly id = 'ahn-ams';
  readonly providerId = this.id;
  readonly overlay = new T.Group();
  private grids = new Map<string, Int16Array>();
  private stride = 0;
  private material = new T.MeshBasicMaterial({ color: 0x48ebcf, wireframe: true, depthTest: false, transparent: true, opacity: .38 });
  constructor(private scheduler: WorldTileScheduler) { scheduler.registerProvider(this); }

  getDebugBoxes() { return []; }

  getProviderSummary() {
    const visible = this.overlay.visible ? this.overlay.children.length : 0;
    let memoryBytes = this.stats().bytes;
    for (const child of this.overlay.children) {
      const g = (child as T.Mesh).geometry;
      memoryBytes += g.getAttribute('position').array.byteLength + (g.index?.array.byteLength ?? 0);
    }
    let fetching = 0;
    for (const name of Object.keys(meta.tiles)) {
      if (this.scheduler.isPending(`${this.id}:${name}`)) fetching++;
    }
    return { visible, cached:this.grids.size-visible, fetching, memoryBytes,
      lodCounts: this.stride === 1 ? {high:visible} : {low:visible} };
  }

  private clearMeshes() {
    for (const mesh of this.overlay.children) (mesh as T.Mesh).geometry.dispose();
    this.overlay.clear();
  }

  update(active: boolean, distance: number, debug: boolean) {
    this.overlay.visible = debug && active;
    const stride = !active ? 0 : distance > (this.stride === 4 ? 170 : 210) ? 4 : 1;
    if (stride !== this.stride) {
      this.dispose();
      this.stride = stride;
    }
    if (!this.overlay.visible && this.overlay.children.length) this.clearMeshes();
    if (this.overlay.visible && this.overlay.children.length < this.grids.size) {
      for (const [name,grid] of this.grids) {
        if (this.overlay.getObjectByName(name)) continue;
        const [,x,z] = name.split('-');
        const mesh = this.mesh(grid,Number(x),parseInt(z,10));
        mesh.name = name;
        this.overlay.add(mesh);
        break;
      }
    }
    if (!stride || this.grids.size === 4) return;
    const bytes = 2 * (256 / stride + 1) ** 2;
    for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) {
      const name = `${stride}-${x}-${z}.bin`;
      const key = `${this.id}:${name}`;
      if (this.grids.has(name) || this.scheduler.isPending(key)) continue;
      this.scheduler.enqueue({ key, providerId: this.id, estimatedBytes: bytes, priority: 5,
        execute: async signal => {
          const response = await fetch(`/regions/nl-amsterdam/ahn/${name}`, { signal });
          if (!response.ok) throw Error(`AHN ${response.status}`);
          const buffer = await response.arrayBuffer();
          if (buffer.byteLength !== bytes) throw Error('AHN size mismatch');
          return { bytes, build: () => {
            const grid = new Int16Array(buffer);
            this.grids.set(name, grid);

          }};
        },
      });
    }
  }

  private mesh(grid: Int16Array, x: number, z: number) {
    const n = 256 / this.stride + 1, step = this.stride / 2;
    const positions = new Float32Array(grid.length * 3), faces: number[] = [];
    for (let i = 0; i < grid.length; i++) {
      positions[3*i] = x*128 - 128 + i%n * step;
      positions[3*i+1] = grid[i] === meta.nodata ? 0 : grid[i]/1000;
      positions[3*i+2] = z*128 - 128 + Math.floor(i/n) * step;
      if (i%n === n-1 || i+n >= grid.length) continue;
      const a = i+1, b = i+n, c = b+1;
      if (grid[a] === meta.nodata || grid[b] === meta.nodata) continue;
      if (grid[i] !== meta.nodata) faces.push(i,b,a);
      if (grid[c] !== meta.nodata) faces.push(a,b,c);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(positions,3));
    geometry.setIndex(faces);
    return new T.Mesh(geometry,this.material);
  }

  // Absolute NAP metres. Never substitute a water level or rooftop for missing terrain.
  sampleLocal(x: number, z: number): number | null {
    if (!this.stride || !Number.isFinite(x+z) || Math.max(Math.abs(x),Math.abs(z)) > 128) return null;
    const tx = +(x >= 0), tz = +(z >= 0);
    const grid = this.grids.get(`${this.stride}-${tx}-${tz}.bin`);
    if (!grid) return null;
    const n = 256/this.stride + 1;
    const u = (x+128-tx*128)*2/this.stride, v = (z+128-tz*128)*2/this.stride;
    const col = Math.min(n-2,Math.floor(u)), row = Math.min(n-2,Math.floor(v));
    const i = row*n+col, a = u-col, b = v-row;
    const weights = a+b <= 1 ? [1-a-b,a,b,0] : [0,1-b,1-a,a+b-1];
    let y = 0;
    for (const [k,j] of [i,i+1,i+n,i+n+1].entries()) {
      if (weights[k] <= 0) continue;
      if (grid[j] === meta.nodata) return null;
      y += weights[k]*grid[j];
    }
    return y/1000;
  }

  sampleElevation(lon: number, lat: number) {
    // Invert the local 100 m RD basis transformed by PROJ at bake time.
    const [[l,p],[e,f],[s,t]] = meta.wgs84;
    const det = (e-l)*(t-p)-(s-l)*(f-p);
    return this.sampleLocal(100*((lon-l)*(t-p)-(lat-p)*(s-l))/det,
      100*((lat-p)*(e-l)-(lon-l)*(f-p))/det) ?? NaN;
  }

  stats() {
    return { stride:this.stride, count:this.grids.size,
      bytes:[...this.grids.values()].reduce((sum,g)=>sum+g.byteLength,0) };
  }

  dispose() {
    this.scheduler.invalidateProvider(this.id);
    this.clearMeshes();
    this.grids.clear();
    this.material.dispose();
    this.stride = 0;
  }
}
