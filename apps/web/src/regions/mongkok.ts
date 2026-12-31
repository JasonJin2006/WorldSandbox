import { buildFrontages, frontageMaterial } from './mongkok-frontage';
import { MongKokStreet, type Paving } from './mongkok-street';
import * as THREE from 'three';
import type { WorldTileScheduler } from '../tiles/tile-scheduler';
import type { DynamicCollider } from '../collision';
import type { TileDebugBox, TileProviderDebugSource } from '../tiles/tile-types';
import { CornerMart, martId, cutMart, martBlocked, martHeight } from './mongkok-mart';
import { MongKokMarket } from './mongkok-market';
import { MongKokLivingLayer } from './mongkok-living';
import { buildMongKokStreetscape, type BuildingBox, type HkRoad, type HkStation } from './mongkok-props';
import type { Map2DContext, RegionController, RegionLandmark, RegionViewPreset } from './types';

type Resource = {file:string;bytes:number};
type HkTile = {
  key:string; bounds:[number,number,number,number,number,number]; ranges:[string,number,number][];
  near:Resource; far:Resource;
  mesh?:THREE.Mesh; detail?:THREE.Mesh; level?:'near'|'far'; bytes?:number;
  wanted?:'near'|'far';
};

interface MongKokOsm {
  roads: HkRoad[];
  stations: HkStation[];
}

interface MongKokMeta {
  regionId: string;
  pipeline: string;
  buildingCount: number;
  vertCount: number;
  triCount: number;
  buildingBoxes: BuildingBox[];
}

const ROAD_WIDTH: Record<string, number> = {
  primary: 13.5,
  secondary: 11.0,
  tertiary: 8.5,
  residential: 6.2,
  unclassified: 5.5,
  service: 4.5,
  pedestrian: 6.5,
  footway: 2.2,
};

const TONE_COLORS: Record<string, { wall: string; roof: string }> = {
  terracotta: { wall: '#f2dfd0', roof: '#d96c5b' },
  sandstone: { wall: '#f6ebd5', roof: '#d49a5a' },
  slate: { wall: '#d8e3eb', roof: '#52708a' },
};

export function buildBlockGroup(p: any, ghost = false): THREE.Group {
  const g = new THREE.Group();
  const c = TONE_COLORS[p.colorTone] || TONE_COLORS.terracotta;
  const wallMat = new THREE.MeshStandardMaterial({
    color: c.wall,
    roughness: 0.88,
    flatShading: true,
    transparent: ghost,
    opacity: ghost ? 0.58 : 1,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: ghost ? '#38d9a9' : c.roof,
    roughness: 0.82,
    flatShading: true,
    transparent: ghost,
    opacity: ghost ? 0.65 : 1,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(p.width, p.height, p.depth), wallMat);
  body.position.y = p.height / 2;
  body.castShadow = !ghost;
  body.receiveShadow = !ghost;
  g.add(body);

  if (p.roofStyle === 'flat') {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(p.width + 0.8, 1.2, p.depth + 0.8), roofMat);
    cap.position.y = p.height + 0.6;
    g.add(cap);
  } else {
    const r = Math.max(p.width, p.depth) * (p.roofStyle === 'gabled' ? 0.62 : 0.72);
    const h = Math.min(12, p.height * 0.35 + 3);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    if (p.roofStyle === 'gabled') roof.scale.set(p.width / r, 1, p.depth / r);
    roof.position.y = p.height + h / 2;
    g.add(roof);
  }
  g.position.set(p.x, 0, p.z);
  return g;
}

export class MongKokRegion implements RegionController, TileProviderDebugSource {
  readonly regionId = 'cn-hk-mongkok';
  readonly providerId = 'curated-cn-hk-mongkok';
  readonly group = new THREE.Group();
  readonly moveSpeed = 5.5;
  readonly characterScale = 1.0;

  readonly views: RegionViewPreset = {
    overview: { pos: [285, 195, 335], target: [25, 26, -15] },
    street: { pos: [122, 2.2, -38], target: [165, 11, -3] },
  };

  landmarks: RegionLandmark[] = [
    { id: 'mk-laichikok', name: '荔枝角道街景', subtitle: '唐楼骑楼与招牌长街', x: 122, z: -38, kind: 'plaza' },
    { id: 'mk-boundary', name: '界限街林荫道', subtitle: '太子与深水埗交界主干道', x: -50, z: -88, kind: 'landmark' },
  ];

  groundPlane: THREE.Mesh;
  private mergedGroup = new THREE.Group();
  private ghostMesh: THREE.Group | null = null;
  private osmData: MongKokOsm | null = null;
  private meta: MongKokMeta | null = null;
  street?: MongKokStreet;
  private tiles:HkTile[]=[];
  private readonly lampMaterial = new THREE.MeshBasicMaterial({color:0xffdfa1});
  setEvening(night:number) {
    this.lampMaterial.visible = night>.35;
    if(this.signage){
      if(!this.signage.emissiveMap){
        this.signage.emissiveMap=this.signage.map;
        this.signage.needsUpdate=true;
      }
      this.signage.emissive.setHex(0xffecd2);
      this.signage.emissiveIntensity=Math.max(0,night-.18)*.72;
    }
  }
  private signage?:THREE.MeshLambertMaterial;
  private pendingLoad?:Promise<void>;
  private mart?:CornerMart;
  floorHeight(x:number,z:number){return martHeight(x,z)??this.street?.height(x,z)??0;}
  private market?: MongKokMarket;
  physicsFixtures(){return this.market?.physicsFixtures()??[];}
  streetStats(){return {...this.market?.stats,...this.livingLayer?.counts()};}
  private livingLayer: MongKokLivingLayer | null = null;
  private playerPos?: { x: number; z: number };
  private loaded = false;
  private buildingBytes = 0;
  private lastNowSec = 0;
  private material: THREE.MeshStandardMaterial;

  onShadowDirty?: () => void;

  constructor(private scheduler: WorldTileScheduler) {
    this.groundPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(890, 670),
      new THREE.MeshLambertMaterial({
        color: '#c2bdb0',
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 4,
      }),
    );
    this.groundPlane.rotation.x = -Math.PI / 2;
    this.groundPlane.position.y = -0.02;
    this.groundPlane.receiveShadow = true;
    this.group.add(this.groundPlane);
    this.group.add(this.mergedGroup);

    // Unified Amsterdam / Tsinghua PBR per-semantic material with HK ceramic mosaic micro-grain,
    // Fresnel architectural glass, crisp HK signboards, and seamless upper-tower window rhythm
    this.material = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
    });
    this.material.onBeforeCompile = (s) => {
      s.vertexShader =
        'attribute float sem; varying float sm; varying vec3 p; varying vec3 n;\n' +
        s.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
          vColor.rgb = mix(vColor.rgb / 12.92, pow((vColor.rgb + 0.055)/1.055,vec3(2.4)),step(vec3(0.04045),vColor.rgb));`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           sm = sem; p = position; n = normal;`
        );
      s.fragmentShader =
        'varying float sm; varying vec3 p; varying vec3 n;\n' +
        s.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             float distC = length(cameraPosition - p);
             float grainFade = 1.0 - smoothstep(55.0, 220.0, distC);
             if (sm < 0.5) {
               // Subtle HK ceramic mosaic tile / concrete panel breakup
               vec2 tn = normalize(vec2(n.z, -n.x) + 1e-5);
               float uCoord = dot(p.xz, tn);
               float tileCell = fract(sin(dot(floor(vec2(uCoord * 1.4, p.y * 1.8)), vec2(12.9898, 78.233))) * 43758.5453);
               diffuseColor.rgb *= mix(1.0, 0.95 + 0.09 * tileCell, grainFade * 0.60);
               // Subtle vertical weathering streaks
               float weather = 0.5 + 0.5 * sin(uCoord * 0.45 + p.y * 0.14);
               diffuseColor.rgb *= mix(vec3(1.0), vec3(0.955, 0.965, 0.975), weather * grainFade * 0.5);
               // Ground-contact AO
               if (p.y < 2.6) {
                 diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 2.6, p.y);
               }
               // Seamless procedural window bands on upper skyscraper floors above physical 3D window cap (y > 31.5m)
               if (abs(n.y) < 0.22 && p.y > 31.5 && distC < 650.0) {
                 vec2 wuv = vec2(uCoord / 3.1, p.y / 3.15);
                 vec2 q = abs(fract(wuv) - 0.5);
                 float edge = max(q.x - 0.27, q.y - 0.26);
                 vec3 glass = vec3(0.14, 0.24, 0.32) + 0.05 * fract(floor(wuv.x) * 0.73 + floor(wuv.y) * 0.41);
                 float frame = step(-0.04, edge);
                 vec3 winCol = mix(glass, vec3(0.86, 0.83, 0.78), frame);
                 float mask = (1.0 - smoothstep(-0.03, 0.03, edge)) * (1.0 - smoothstep(260.0, 650.0, distC));
                 diffuseColor.rgb = mix(diffuseColor.rgb, winCol, mask * 0.82);
               }
             } else if (sm > 3.5 && sm < 4.5) {
               // Glossy sky-reflecting Fresnel architectural glass
               vec3 vdir = normalize(cameraPosition - p);
               float fres = pow(1.0 - clamp(abs(dot(normalize(n), vdir)), 0.0, 1.0), 2.2);
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.76, 0.90), 0.18 + 0.42 * fres);
             } else if (sm > 5.5 && sm < 6.5) {
               // Crisp Hong Kong signboard pop (slightly luminous in warm sun)
               diffuseColor.rgb = min(vec3(1.0), diffuseColor.rgb * 1.12);
             }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             if (sm > 3.5 && sm < 4.5) roughnessFactor = 0.12;
             else if (sm > 5.5 && sm < 6.5) roughnessFactor = 0.42;
             else if (sm > 6.5) roughnessFactor = 0.52;
             else if (sm > 0.5 && sm < 1.5) roughnessFactor = 0.80;
             else if (sm > 2.5 && sm < 3.5) roughnessFactor = 0.78;
             else roughnessFactor = 0.88;`
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
             if (sm > 3.5 && sm < 4.5) metalnessFactor = 0.26;
             else if (sm > 6.5) metalnessFactor = 0.28;
             else if (sm > 5.5 && sm < 6.5) metalnessFactor = 0.08;`
          );
    };
  }

  private async fetchAsset(name: string, mode: 'json' | 'f32' | 'u8' = 'json') {
    const r = await fetch(`/regions/cn-hk-mongkok/${name}`);
    if (!r.ok) throw new Error(`Failed to load cn-hk-mongkok/${name}`);
    if (mode === 'f32') return new Float32Array(await r.arrayBuffer());
    if (mode === 'u8') return new Uint8Array(await r.arrayBuffer());
    return r.json();
  }

  private evict(tile:HkTile){
    for(const mesh of [tile.mesh,tile.detail]) if(mesh){
      mesh.removeFromParent(); mesh.geometry.dispose();
    }
    if(tile.mesh) this.scheduler.recordDisposed(1);
    tile.mesh=tile.detail=undefined;
    tile.level=undefined; tile.bytes=0;
  }

  private buildTile(tile:HkTile,lod:'near'|'far',buffer:ArrayBuffer){
    const size=buffer.byteLength/16;
    let pos:Float32Array=new Float32Array(buffer,0,size*3);
    let col:Uint8Array=new Uint8Array(buffer,size*12,size*3);
    let sem:Uint8Array=new Uint8Array(buffer,size*15,size);
    // Keep baked sRGB and semantic codes in their original bytes. Linearize before interpolation.
    // Only the runtime copy is modified: Blender shop panels are 60 mm proud, the plinth 110 mm.
    // Push tall storefront panels 65 mm out along their outward normal to clear the granite.
    const va=new THREE.Vector3(), vb=new THREE.Vector3(), vc=new THREE.Vector3();
    for(let i=0;i<sem.length;i+=3){
      if(sem[i]!==5 && sem[i]!==4) continue;
      const j=i*3;
      va.fromArray(pos,j); vb.fromArray(pos,j+3); vc.fromArray(pos,j+6);
      if(Math.min(va.y,vb.y,vc.y)>1.5 || Math.max(va.y,vb.y,vc.y)-Math.min(va.y,vb.y,vc.y)<1.7) continue;
      const x=(va.x+vb.x+vc.x)/3, z=(va.z+vb.z+vc.z)/3;
      const normal=vb.sub(va).cross(vc.sub(va)).normalize();
      const offset=this.street!.blocked(x+.2*normal.x,z+.2*normal.z,0) ? -.065 : .065;
      for(let k=j;k<j+9;k+=3){pos[k]+=normal.x*offset;pos[k+2]+=normal.z*offset;}
    }

    const index=tile.ranges.findIndex(r=>r[0]===martId);
    const field=lod==='near'?2:1;
    const first=tile.ranges[index-1]?.[field]??0;
    const end=tile.ranges[index]?.[field]??0;
    const cut=index>=0?cutMart(pos,col,sem,first,end):null;
    if(cut)({pos,col,sem}=cut);
    const frontages=lod==='near' ? buildFrontages(pos,sem,this.signage??=frontageMaterial()) : null;
    const bldGeo = new THREE.BufferGeometry();
    bldGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    bldGeo.computeVertexNormals();
    bldGeo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    bldGeo.setAttribute('sem', new THREE.BufferAttribute(sem, 1));
    const bldMesh = new THREE.Mesh(bldGeo, this.material);
    if(cut)bldMesh.userData.cut={first,end,delta:cut.delta};
    bldMesh.castShadow = true;
    bldMesh.receiveShadow = true;
    this.evict(tile);
    tile.mesh=bldMesh;
    tile.level=lod;
    tile.bytes=pos.byteLength*2+col.byteLength+sem.byteLength+(frontages?.bytes??0);
    if(frontages){tile.detail=frontages.mesh;this.group.add(frontages.mesh);}
    this.group.add(bldMesh);
    this.onShadowDirty?.();
  }

  private stream(camera:THREE.PerspectiveCamera){
    const p=camera.position;
    for(const tile of this.tiles){
      const [a,,b,c,,d]=tile.bounds;
      const distance=Math.hypot(Math.max(a-p.x,0,p.x-c),Math.max(b-p.z,0,p.z-d),p.y);
      const lod=distance<(tile.level==='near'?155:120)?'near':'far';
      tile.wanted=lod;
      const key=`${this.providerId}:${tile.key}:${lod}`;
      if(tile.level===lod || this.scheduler.isPending(key))continue;
      const resource=tile[lod];
      this.scheduler.enqueue({key,providerId:this.providerId,priority:320-distance,estimatedBytes:resource.bytes,
        execute:async signal=>{
          if(tile.wanted!==lod)return null;
          const r=await fetch('/regions/cn-hk-mongkok/tiles/'+resource.file,{signal});
          if(!r.ok) throw Error('HK tile '+r.status);
          const data=await r.arrayBuffer();
          if(data.byteLength!==resource.bytes)throw Error('Incomplete HK tile');
          return {bytes:data.byteLength,build:()=>{
            if(tile.wanted===lod && this.group.visible)this.buildTile(tile,lod,data);
          }};
        }});
    }
  }

  async load(){
    if(this.loaded)return;
    this.pendingLoad??=this.loadBase().finally(()=>{this.pendingLoad=undefined;});
    return this.pendingLoad;
  }

  private async loadBase() {
    const [meta,osm,skirt,tiles,paving,streetPos]=await Promise.all([
      this.fetchAsset('mongkok_meta.json') as Promise<MongKokMeta>,
      fetch('/regions/cn-hk-mongkok-osm.json').then(r=>r.json() as Promise<MongKokOsm>),
      this.fetchAsset('mongkok_foundations.bin','f32') as Promise<Float32Array>,
      this.fetchAsset('tiles/index.json') as Promise<HkTile[]>,
      this.fetchAsset('paving.json') as Promise<Paving>,
      this.fetchAsset('paving.bin','f32') as Promise<Float32Array>,
    ]);
    this.meta=meta;
    this.osmData=osm;
    if(paving.roads.length!==osm.roads.length || new Set(tiles.flatMap(t=>t.ranges.map(r=>r[0]))).size!==meta.buildingCount) throw Error('Mismatched HK package');
    for(const tile of tiles){
      const [,far,near]=tile.ranges[tile.ranges.length-1];
      if(far*48!==tile.far.bytes || near*48!==tile.near.bytes)throw Error('Invalid HK ranges');
    }
    this.tiles=tiles;
    this.street=new MongKokStreet(paving,streetPos);
    osm.roads.forEach((r,i)=>Object.assign(r,paving.roads[i]));
    // Preserve the refined pack. Only street-level wall bottoms get a skirt.
    const footing = new THREE.BufferGeometry();
    footing.setAttribute('position', new THREE.BufferAttribute(skirt, 3));
    footing.computeVertexNormals();
    const plinth = new THREE.Mesh(footing, new THREE.MeshLambertMaterial({color: 0x817871, side: THREE.DoubleSide}));
    plinth.receiveShadow = true;
    this.group.add(plinth);
    this.buildingBytes=skirt.byteLength*2;

    for (const station of osm.stations) [station.x,station.z]=paving.spots[station.id];
    const roads=osm.roads.filter(r=>r.ground);
    this.group.add(this.street.group);
    this.mart=new CornerMart();this.group.add(this.mart.group);
    this.group.add(buildMongKokStreetscape(roads, osm.stations, this.street, this.lampMaterial));
    this.market = new MongKokMarket(this.street, roads);
    this.livingLayer = new MongKokLivingLayer(roads, this.street, (x,z)=>!!this.market?.blocked(x,z));
    this.group.add(this.livingLayer.group);
    this.group.add(this.market.group);

    this.landmarks = [
      { id: 'mk-laichikok', name: '荔枝角道街景', subtitle: '唐楼骑楼与招牌长街', x: 122, z: -38, kind: 'plaza' },
      { id: 'mk-boundary', name: '界限街林荫道', subtitle: '太子与深水埗交界主干道', x: -50, z: -88, kind: 'landmark' },
      ...osm.stations.map((st) => ({
        id: st.id,
        name: st.name.split(' · ').at(-1)!,
        subtitle: `${st.name.split(' · ')[0]}，港铁快旅`,
        x: st.x,
        z: st.z,
        kind: 'transit' as const,
      })),
    ];

    for(const landmark of this.landmarks) [landmark.x,landmark.z]=paving.spots[landmark.id];

    this.loaded = true;
    this.onShadowDirty?.();
  }

  setVisible(visible:boolean){
    this.group.visible=visible;
    if(!visible && this.loaded){
      this.scheduler.invalidateProvider(this.providerId);
      for(const tile of this.tiles){
        this.evict(tile);
        for(const lod of ['near','far'])this.scheduler.resetRetry(`${this.providerId}:${tile.key}:${lod}`);
      }
      this.signage?.map?.dispose();this.signage?.dispose();this.signage=undefined;
    }
  }

  pickBuilding(ray:THREE.Raycaster){
    let distance=Infinity,id:string|null=null;
    for(const t of this.tiles){
      if(!t.mesh)continue;
      const hit=ray.intersectObject(t.mesh,false)[0];
      if(hit?.faceIndex==null || hit.distance>=distance)continue;
      const cut=t.mesh.userData.cut;
      const face=cut&&hit.faceIndex>=cut.end+cut.delta?hit.faceIndex-cut.delta:
        cut&&hit.faceIndex>=cut.first?cut.first:hit.faceIndex;
      distance=hit.distance;
      id=t.ranges.find(r=>face<r[t.level==='near'?2:1])?.[0]??null;
    }
    return id;
  }

  hitsBuilding(x:number,z:number){
    return martBlocked(x,z)??!!(this.street?.blocked(x,z) || this.market?.blocked(x,z));
  }

  setPlayerPosition(x: number, z: number) {
    this.playerPos = { x, z };
  }

  getDynamicColliders(): DynamicCollider[] {
    return [...(this.livingLayer?.getColliders()??[]),...(this.market?.getColliders()??[])];
  }

  resolveMove(prevX: number, prevZ: number, nextX: number, nextZ: number) {
    if (!this.hitsBuilding(nextX, nextZ)) return { x: nextX, z: nextZ };
    if (!this.hitsBuilding(nextX, prevZ)) return { x: nextX, z: prevZ };
    if (!this.hitsBuilding(prevX, nextZ)) return { x: prevX, z: nextZ };
    return { x: prevX, z: prevZ };
  }

  update(nowSec: number, _distance:number, camera?:THREE.PerspectiveCamera) {
    if (!this.group.visible) return;
    if(camera)this.stream(camera);
    const dt = this.lastNowSec > 0 ? Math.min(0.1, Math.max(0, nowSec - this.lastNowSec)) : 0.016;
    this.lastNowSec = nowSec;
    this.livingLayer?.update(dt, nowSec, this.playerPos);
    if(camera)this.mart?.update(dt,camera.position,this.playerPos);
    if(camera)this.market?.update(nowSec,dt,camera.position,this.playerPos);
  }

  setBlockGhost(payload: any | null) {
    if (this.ghostMesh) {
      this.group.remove(this.ghostMesh);
      this.ghostMesh = null;
    }
    if (payload) {
      this.ghostMesh = buildBlockGroup(payload, true);
      this.group.add(this.ghostMesh);
    }
  }

  async applyRevisions(revisions: any[]) {
    this.mergedGroup.clear();
    for (const r of revisions) {
      if (r.status === 'merged' && (r.payload?.kind === 'block' || r.payload?.width)) {
        this.mergedGroup.add(buildBlockGroup(r.payload, false));
      }
    }
  }

  drawMap2D({ ctx, scale, toX, toY, revisions, showLayerPR }: Map2DContext) {
    const roads = this.osmData?.roads ?? [];
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const outline of [true, false]) {
      for (const road of roads) {
        const width = road.width ?? ROAD_WIDTH[road.type] ?? 4;
        ctx.lineWidth = Math.max(1.6, width * scale) + (outline ? 1.6 : 0);
        ctx.strokeStyle = outline ? '#d9d5cc' : width >= 11 ? '#ffdf92' : '#fff';
        ctx.beginPath();
        road.pts.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(toX(x), toY(z)) : ctx.lineTo(toX(x), toY(z))));
        ctx.stroke();
      }
    }
    const used = new Set<string>();
    const labels: [number, number][] = [];
    ctx.font = '12px "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    for (const road of roads) {
      if (!road.name || used.has(road.name) || !road.pts.length) continue;
      const [x, z] = road.pts[0], [endX, endZ] = road.pts[road.pts.length - 1];
      const px = toX((x + endX) / 2), py = toY((z + endZ) / 2);
      if (Math.hypot(endX - x, endZ - z) * scale < ctx.measureText(road.name).width + 24 || labels.some(([a, b]) => Math.hypot(a - px, b - py) < 95)) continue;
      ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan((endZ - z) / (endX - x)));
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#666658';
      ctx.strokeText(road.name, 0, 4); ctx.fillText(road.name, 0, 4); ctx.restore();
      labels.push([px, py]); used.add(road.name);
    }

    if (showLayerPR) {
      for (const r of revisions) {
        if (r.status !== 'merged' || typeof r.payload?.x !== 'number') continue;
        ctx.fillStyle = '#f59f00';
        ctx.beginPath();
        ctx.arc(toX(r.payload.x), toY(r.payload.z), 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  worldFromMapClick(normX: number, normY: number) {
    return {
      x: (normX - 0.5) * 920,
      z: (normY - 0.5) * 680,
    };
  }

  getDebugBoxes(): TileDebugBox[] {
    if(!this.group.visible)return [];
    return this.tiles.filter(t=>t.mesh).map(t=>({id:'mk_'+t.key,regionId:this.regionId,
      lod:t.level==='near'?'high':'low',state:'visible',bbox:t.bounds}));
  }

  getDesignDomains() {
    const boxes = this.meta?.buildingBoxes ?? [];
    return boxes.map(([minX, maxX, minZ, maxZ, height], i) => {
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      return {
        id: `cn-hk-mongkok::osm_b_${i + 1}`,
        regionId: this.regionId,
        label: `旺角建筑域 #${String(i + 1).padStart(3, '0')}`,
        source: 'OSM / 香港建筑轮廓',
        minX,
        maxX,
        minZ,
        maxZ,
        groundY: this.street?.height(cx, cz) ?? 0,
        height: Math.max(4, height),
      };
    });
  }

  getProviderSummary(){
    const high=this.tiles.filter(t=>t.level==='near').length;
    const low=this.tiles.filter(t=>t.level==='far').length;
    const fetching=this.tiles.filter(t=>this.scheduler.isPending(`${this.providerId}:${t.key}:${t.wanted}`)).length;
    const memoryBytes=this.buildingBytes+(this.street?.bytes??0)+this.tiles.reduce((n,t)=>n+(t.bytes??0),0)
      +(this.signage?Math.ceil(1024*1024*4*4/3):0);
    return {visible:high+low,cached:0,fetching,memoryBytes,lodCounts:{high,low}};
  }
}
