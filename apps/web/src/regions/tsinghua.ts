import { selectCampusPreview, touchesBuilding } from './tsinghua-preview';
import core from './tsinghua-core.json';
import * as THREE from 'three';
import type { DynamicCollider } from '../collision';
import type { TileDebugBox, TileLodLevel, TileProviderDebugSource } from '../tiles/tile-types';
import { TsinghuaLivingLayer } from './tsinghua-living';
import { buildTsinghuaStreetscape } from './tsinghua-props';
import type { Map2DContext, RegionController, RegionLandmark, RegionViewPreset } from './types';

interface TsinghuaMeta {
  regionId: string;
  vertCount: number;
  triCount: number;
  landmarks: Array<{
    id: string;
    name: string;
    subtitle: string;
    kind: 'landmark' | 'transit' | 'plaza';
    x: number;
    z: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }>;
  buildingBoxes: Array<[number, number, number, number, number]>; // minX,maxX,minZ,maxZ,isHero
}

export class TsinghuaRegion implements RegionController, TileProviderDebugSource {
  readonly regionId = 'cn-bj-tsinghua';
  readonly providerId = 'curated-cn-bj-tsinghua';
  readonly group = new THREE.Group();
  readonly moveSpeed = 5.5;
  readonly characterScale = 1.0;

  readonly views: RegionViewPreset = {
    overview: { pos: [-110, 118, 65], target: [45, 10, -210] },
    street: { pos: [0, 2.0, 18], target: [0, 4.5, -140] },
  };

  landmarks: RegionLandmark[] = [
    { id: 'HERO_ErXiaoMen_Detailed', name: '二校门', subtitle: '清华园标志性拱门', x: 0, z: 0, kind: 'landmark' },
    { id: 'HERO_02_auditorium_Detailed', name: '大礼堂', subtitle: '历史红砖穹顶礼堂', x: -1.8, z: -300.5, kind: 'landmark' },
  ];

  private meta: TsinghuaMeta | null = null;
  private livingLayer: TsinghuaLivingLayer | null = null;
  private playerPos?: { x: number; z: number };
  private lastNowSec = 0;
  private mapPaths = new Map<number, Path2D>();
  private material: THREE.MeshStandardMaterial;
  private waterTime = { value: 0 };
  private preview?: Awaited<ReturnType<typeof selectCampusPreview>>;
  private loaded = false;

  onShadowDirty?: () => void;

  constructor() {
    this.material = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    // PBR per-semantic roughness + subtle masonry/meadow micro-grain + animated water shimmer
    this.material.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.waterTime;
      s.vertexShader =
        'attribute float sem; varying float sm; varying vec3 p; varying vec3 n;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           sm = sem; p = position; n = normal;`
        );
      s.fragmentShader =
        'uniform float uTime; varying float sm; varying vec3 p; varying vec3 n;\n' +
        s.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             float distC = length(cameraPosition - p);
             float grainFade = 1.0 - smoothstep(60.0, 260.0, distC);
             if (sm < 0.5) {
               // Subtle brick/plaster masonry breakup + ground contact AO
               float brickVar = fract(sin(dot(floor(p.xz * 0.8 + p.y * 1.4), vec2(12.9898, 78.233))) * 43758.5453);
               diffuseColor.rgb *= mix(1.0, 0.96 + 0.07 * brickVar, grainFade * 0.55);
               if (p.y < 2.4) diffuseColor.rgb *= 0.84 + 0.16 * smoothstep(0.0, 2.4, p.y);
             } else if (sm > 4.5 && sm < 5.5) {
               // Animated pond/river water shimmer
               float w1 = sin(p.x * 0.35 + uTime * 1.1) * cos(p.z * 0.28 - uTime * 0.8);
               diffuseColor.rgb += vec3(0.05, 0.08, 0.10) * w1;
             } else if (sm > 5.5 && sm < 6.5) {
               // Soft organic sunlit meadow variation
               float meadow = sin(p.x * 0.06) * cos(p.z * 0.05);
               diffuseColor.rgb *= 0.96 + 0.06 * meadow;
             } else if (sm > 3.5 && sm < 4.5) {
               vec3 vdir = normalize(cameraPosition - p);
               float fres = pow(1.0 - clamp(abs(dot(normalize(n), vdir)), 0.0, 1.0), 2.2);
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.76, 0.92), 0.22 + 0.38 * fres);
             }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             if (sm > 3.5 && sm < 4.5) roughnessFactor = 0.12;
             else if (sm > 4.5 && sm < 5.5) roughnessFactor = 0.10;
             else if (sm > 0.5 && sm < 1.5) roughnessFactor = 0.68;
             else if (sm > 2.5 && sm < 3.5) roughnessFactor = 0.74;
             else if (sm > 5.5 && sm < 6.5) roughnessFactor = 0.96;
             else roughnessFactor = 0.88;`
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
             if (sm > 3.5 && sm < 4.5) metalnessFactor = 0.28;
             else if (sm > 4.5 && sm < 5.5) metalnessFactor = 0.22;
             else if (sm > 6.5) metalnessFactor = 0.18;`
          );
    };
  }

  private async fetchAsset(name: string, mode: 'json' | 'f32' | 'u8' = 'json') {
    const r = await fetch(`/regions/cn-bj-tsinghua/${name}`);
    if (!r.ok) throw new Error(`Failed to load cn-bj-tsinghua/${name}`);
    if (mode === 'f32') return new Float32Array(await r.arrayBuffer());
    if (mode === 'u8') return new Uint8Array(await r.arrayBuffer());
    return r.json();
  }

  async load() {
    if (this.loaded) return;
    const [meta, pos, col, sem] = await Promise.all([
      this.fetchAsset('tsinghua_meta.json') as Promise<TsinghuaMeta>,
      this.fetchAsset('tsinghua_pos.bin', 'f32') as Promise<Float32Array>,
      this.fetchAsset('tsinghua_col.bin', 'u8') as Promise<Uint8Array>,
      this.fetchAsset('tsinghua_sem.bin', 'u8') as Promise<Uint8Array>,
    ]);

    // Offline selection on our own mesh. Never apply stale vertex ranges after a rebuild.
    if (crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', pos.buffer as ArrayBuffer);
      const key = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      if (key === core.positionSHA256) {
        this.preview = await selectCampusPreview(key);
        // Inset the old procedural neighbour, not the reference history museum.
        for (const [start,end] of this.preview?.adjust ?? []) {
          for (let i=start*9;i<end*9;i+=3) pos[i]=327.7+(pos[i]-327.7)*(365-327.7)/(368-327.7);
        }
        for (const [start, end] of core.brickRuns) {
          for (let i = start * 3; i < end * 3; i += 3) {
            if (col[i] !== 188 && col[i] !== 183) continue;
            col[i] = 166;
            col[i + 1] = 94;
            col[i + 2] = 78;
          }
        }
      }
    }
    this.meta = meta;
    this.landmarks = meta.landmarks.map((l) => ({
      id: l.id,
      name: l.name,
      subtitle: l.subtitle,
      x: l.x,
      z: l.z,
      kind: l.kind,
    }));

    // Base warm sage-stone campus ground slab sized to campus footprint so surrounding Beijing white-box shows cleanly
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2760, 2660),
      new THREE.MeshLambertMaterial({
        color: '#c4c8b4',
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 4,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(368, this.preview ? -0.005 : -0.42, -268);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Split into 2 draw calls: flat surface (receiveShadow only — eliminates 100% of self-shadow stripes!)
    // and vertical buildings/landmarks (castShadow + receiveShadow)
    const surfPos: number[] = [];
    const surfCol: number[] = [];
    const surfSem: number[] = [];
    const bldPos: number[] = [];
    const bldCol: number[] = [];
    const bldSem: number[] = [];
    const tmpCol = new THREE.Color();

    for (let i = 0; i < meta.vertCount; i += 3) {
      if (this.preview?.skip[i / 3]) continue;
      const y0 = pos[i * 3 + 1], y1 = pos[(i + 1) * 3 + 1], y2 = pos[(i + 2) * 3 + 1];
      const s0 = sem[i];
      const isFlatSurface = y0 < 0.25 && y1 < 0.25 && y2 < 0.25 && (s0 === 2 || s0 === 5 || s0 === 6);
      const tPos = isFlatSurface ? surfPos : bldPos;
      const tCol = isFlatSurface ? surfCol : bldCol;
      const tSem = isFlatSurface ? surfSem : bldSem;
      const nyOff = isFlatSurface ? (s0 === 5 ? (this.preview ? .005 : -0.24) : s0 === 6 ? (this.preview ? .015 : -0.10) : 0.06) : 0;

      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        tPos.push(pos[vi * 3], isFlatSurface ? nyOff : pos[vi * 3 + 1], pos[vi * 3 + 2]);
        tmpCol.setRGB(col[vi * 3] / 255, col[vi * 3 + 1] / 255, col[vi * 3 + 2] / 255, THREE.SRGBColorSpace);
        tCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
        tSem.push(sem[vi]);
      }
    }

    if (this.preview) {
      this.group.add(this.preview.group);
      const road = this.preview.roads;
      tmpCol.setRGB(173/255,171/255,168/255,THREE.SRGBColorSpace);
      for (let i=0;i<road.length;i+=2) {
        surfPos.push(road[i],.06,road[i+1]);
        surfCol.push(tmpCol.r,tmpCol.g,tmpCol.b);
        surfSem.push(2);
      }
    }
    // Reuse the surveyed surface mesh rather than drawing a park-shaped rectangle.
    for (const code of [2,5,6]) this.mapPaths.set(code, new Path2D());
    for (let i=0;i<surfPos.length;i+=9) {
      const path = this.mapPaths.get(surfSem[i/3])!;
      path.moveTo(surfPos[i],surfPos[i+2]);
      path.lineTo(surfPos[i+3],surfPos[i+5]);
      path.lineTo(surfPos[i+6],surfPos[i+8]);
      path.closePath();
    }

    const buildMesh = (pArr: number[], cArr: number[], sArr: number[], cast: boolean) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3));
      g.computeVertexNormals();
      g.setAttribute('color', new THREE.Float32BufferAttribute(cArr, 3));
      g.setAttribute('sem', new THREE.Float32BufferAttribute(sArr, 1));
      const m = new THREE.Mesh(g, this.material);
      m.castShadow = cast;
      m.receiveShadow = true;
      return m;
    };

    if (surfPos.length) this.group.add(buildMesh(surfPos, surfCol, surfSem, false));
    if (bldPos.length) this.group.add(buildMesh(bldPos, bldCol, bldSem, true));

    // Amsterdam-grade Tsinghua campus streetscape (日晷, 校河石桥, 双球路灯, 成排单车, 银杏/苍松/垂柳/法桐)
    this.group.add(buildTsinghuaStreetscape(meta.buildingBoxes));

    // Living Tsinghua campus (校园小白车, 骑行学生, 步行学生, 完整动态碰撞与礼让)
    this.livingLayer = new TsinghuaLivingLayer();
    this.group.add(this.livingLayer.group);

    this.loaded = true;
    this.onShadowDirty?.();
  }

  setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  setPlayerPosition(x: number, z: number) {
    this.playerPos = { x, z };
  }

  getDynamicColliders(): DynamicCollider[] {
    return this.livingLayer?.getColliders() ?? [];
  }

  update(nowSec: number) {
    this.waterTime.value = nowSec;
    if (!this.loaded || !this.group.visible) return;
    const dt = this.lastNowSec > 0 ? Math.min(0.1, Math.max(0, nowSec - this.lastNowSec)) : 0.016;
    this.lastNowSec = nowSec;
    this.livingLayer?.update(dt, nowSec, this.playerPos);
  }

  async applyRevisions() {
    // Read-only showcase region in v1 (GLB edit focus stays on Amsterdam Pand pack)
  }

  private isBlocked(px: number, pz: number, r: number): boolean {
    if (!this.meta) return false;
    // Outside campus footprint: allow free walking into surrounding infinite white-box Beijing
    if (px < -1020 || px > 1760 || pz < -1610 || pz > 1080) return false;
    // Gate piers measured on the local mesh. Keep all three archways open;
    // ordinary building padding would close both narrow side passages.
    const x = Math.abs(px), z = Math.abs(pz);
    if (z < 1.34 + r && x > 1.5 - r && x < 3.47 + r) return true;
    if (z < 0.74 + r && x > 4.7 - r && x < 5.8 + r) return true;
    const pad = r + 0.35;
    if (this.preview && touchesBuilding(px,pz,r,this.preview.colliders)) return true;
    for (let i=0;i<this.meta.buildingBoxes.length;i++) {
      if (this.preview?.removed.has(i)) continue;
      const [x0,right,z0,z1] = this.meta.buildingBoxes[i];
      const x1 = this.preview && i === 268 ? 365 : right;
      if (px + pad > x0 && px - pad < x1 && pz + pad > z0 && pz - pad < z1) return true;
    }
    return false;
  }

  resolveMove(prevX: number, prevZ: number, nextX: number, nextZ: number, radius = 0.78) {
    if (!this.isBlocked(nextX, nextZ, radius)) return { x: nextX, z: nextZ };
    if (!this.isBlocked(nextX, prevZ, radius)) return { x: nextX, z: prevZ };
    if (!this.isBlocked(prevX, nextZ, radius)) return { x: prevX, z: nextZ };
    return { x: prevX, z: prevZ };
  }

  drawMap2D({ctx,scale,toX,toY}: Map2DContext) {
    ctx.save();
    ctx.translate(toX(0),toY(0));
    ctx.scale(scale,scale);
    for (const [code, fill] of [[6,'#c9e4bd'],[5,'#a1d7e2'],[2,'#ffffff']] as const) {
      const path = this.mapPaths.get(code);
      if (!path) continue;
      ctx.fillStyle=fill;
      ctx.fill(path);
    }
    ctx.lineWidth=.9/scale;
    for (const [x0,x1,z0,z1,hero] of this.meta?.buildingBoxes ?? []) {
      ctx.fillStyle=hero?'#f0d3ab':'#e3dfd6';
      ctx.strokeStyle=hero?'#cf9e68':'#c9c5bc';
      ctx.fillRect(x0,z0,x1-x0,z1-z0);
      ctx.strokeRect(x0,z0,x1-x0,z1-z0);
    }
    ctx.restore();
  }

  worldFromMapClick(normX: number, normY: number) {
    return {
      x: -220 + normX * 1320,
      z: -680 + normY * 820,
    };
  }

  getDebugBoxes(): TileDebugBox[] {
    if (!this.loaded || !this.group.visible) return [];
    return [
      {
        id: 'thu_patch_0_0',
        regionId: this.regionId,
        lod: 'high',
        state: 'visible',
        bbox: [-1012, 0, -1598, 1748, 55, 1062],
      },
    ];
  }

  getDesignDomains() {
    const boxes = this.meta?.buildingBoxes ?? [];
    const lms = this.meta?.landmarks ?? [];
    return boxes.map(([minX, maxX, minZ, maxZ, isHero], i) => {
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const match = lms.find((lm) => cx >= lm.minX - 6 && cx <= lm.maxX + 6 && cz >= lm.minZ - 6 && cz <= lm.maxZ + 6);
      return {
        id: match ? `cn-bj-tsinghua::${match.id}` : `cn-bj-tsinghua::osm_b_${i + 1}`,
        regionId: this.regionId,
        label: match ? match.name : `清华建筑域 #${String(i + 1).padStart(3, '0')}`,
        source: 'OSM / 清华校园建筑轮廓',
        minX,
        maxX,
        minZ,
        maxZ,
        groundY: 0,
        height: isHero ? 18 : 12,
      };
    });
  }

  getProviderSummary() {
    const vis = this.loaded && this.group.visible ? 1 : 0;
    const cached = this.loaded && !this.group.visible ? 1 : 0;
    const lodCounts: Partial<Record<TileLodLevel, number>> = vis ? { high: 1 } : cached ? { hidden: 1 } : {};
    return {
      visible: vis,
      cached,
      fetching: 0,
      memoryBytes: this.loaded && this.meta ? this.meta.vertCount * 16 : 0,
      lodCounts,
    };
  }
}
