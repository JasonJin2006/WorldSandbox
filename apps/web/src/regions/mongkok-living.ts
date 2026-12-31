import {pedestrian,reacting,respond} from '../pedestrian-response';
import type { MongKokStreet } from './mongkok-street';
import * as THREE from 'three';
import { resolveCircleVsObb, type DynamicCollider, type VehicleCollider } from '../collision';
import { Shapes } from './ams-shapes';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from '../human-rig';
import type { HkRoad } from './mongkok-props';

interface RoadTrack {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  len: number;
  dirX: number;
  dirZ: number;
  nx: number; // right perpendicular
  nz: number;
  halfW: number;
  oneWay:boolean;
}

interface DynamicVehicle {
  mesh: THREE.Object3D;
  track: RoadTrack;
  dist: number;
  dir: 1 | -1;
  speed: number;
  curSpeed: number;
  laneOff: number;
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  halfL: number;
  height: number;
}

interface DynamicWalker {
  group: THREE.Group;
  human?: RealisticHuman;
  track: RoadTrack;
  dist: number;
  dir: 1 | -1;
  speed: number;
  sideOff: number;
  dodgeOff: number;
  x: number;
  z: number;
  radius: number;
  stuckTime: number;
  phase: number;
}

function createHkDoubleDeckerBus(livery: 'kmb_red' | 'kmb_gold'): THREE.Mesh {
  const s = new Shapes();
  const body = livery === 'kmb_red' ? '#b8282b' : '#cbb082';
  const roof = livery === 'kmb_red' ? '#e8e2d5' : '#8c332d';
  const stripe = livery === 'kmb_red' ? '#e8dfd0' : '#a82f2b';
  // Lower & upper deck body (approx 2.5m W x 4.35m H x 10.6m L)
  s.box(body, 0, 1.45, 0, 2.48, 1.85, 10.4);
  s.box(stripe, 0, 2.38, 0, 2.52, 0.22, 10.45);
  s.box(body, 0, 3.32, 0, 2.46, 1.65, 10.35);
  s.box(roof, 0, 4.22, 0, 2.44, 0.18, 10.2);
  // Roof AC pod
  s.box('#d8d4cc', 0, 4.42, -0.6, 1.85, 0.28, 5.2);
  // Continuous tinted window bands (lower & upper)
  s.box('#2c4354', 0, 1.68, 0.2, 2.51, 0.92, 9.4);
  s.box('#2c4354', 0, 3.45, 0.1, 2.50, 0.98, 9.7);
  // Front windshields & illuminated amber LED route display
  s.box('#283c4c', 0, 1.65, 5.21, 2.26, 1.05, 0.06);
  s.box('#283c4c', 0, 3.45, 5.19, 2.26, 1.05, 0.06);
  s.box('#f2a93b', 0, 2.66, 5.22, 1.35, 0.24, 0.06);
  // Headlights & taillights
  for (const sx of [-0.88, 0.88]) {
    s.box('#fff2c2', sx, 0.78, 5.22, 0.34, 0.20, 0.06);
    s.box('#d9382e', sx, 0.82, -5.22, 0.32, 0.22, 0.06);
  }
  // 3-axle wheels
  for (const wz of [3.2, -1.8, -3.2]) {
    for (const wx of [-1.22, 1.22]) {
      s.box('#1e2226', wx, 0.48, wz, 0.28, 0.92, 0.92);
    }
  }
  return s.mesh(true);
}

function createHkRedTaxi(): THREE.Mesh {
  const s = new Shapes();
  // Classic Hong Kong red urban taxi (Toyota Crown Comfort silhouette, silver roof)
  s.box('#b52329', 0, 0.62, 0, 1.74, 0.68, 4.45);
  s.box('#d6dadf', 0, 1.24, -0.15, 1.56, 0.58, 2.35);
  s.box('#2e4557', 0, 1.22, -0.15, 1.60, 0.42, 2.08);
  s.box('#2e4557', 0, 1.22, 1.02, 1.44, 0.42, 0.08);
  // Illuminated white TAXI roof sign
  s.box('#f7f2e4', 0, 1.62, 0.12, 0.56, 0.18, 0.22);
  // Bumpers & lights
  s.box('#2d3136', 0, 0.38, 2.25, 1.76, 0.18, 0.12);
  s.box('#2d3136', 0, 0.38, -2.25, 1.76, 0.18, 0.12);
  for (const sx of [-0.62, 0.62]) {
    s.box('#fff2c2', sx, 0.68, 2.24, 0.28, 0.16, 0.05);
    s.box('#e03b31', sx, 0.68, -2.24, 0.28, 0.16, 0.05);
  }
  for (const wz of [1.35, -1.35]) {
    for (const wx of [-0.84, 0.84]) {
      s.box('#1e2226', wx, 0.30, wz, 0.22, 0.58, 0.58);
    }
  }
  return s.mesh(true);
}

function createHkMinibus(green: boolean): THREE.Mesh {
  const s = new Shapes();
  const roof = green ? '#246b47' : '#b82e2b';
  // Classic HK cream public light bus with green or red roof
  s.box('#efe5cf', 0, 1.08, 0, 2.02, 1.45, 6.4);
  s.box(roof, 0, 2.02, 0, 2.04, 0.52, 6.35);
  s.box('#2c4354', 0, 1.48, 0.1, 2.06, 0.62, 5.6);
  s.box('#283c4c', 0, 1.48, 3.21, 1.84, 0.68, 0.06);
  for (const wz of [1.9, -1.9]) {
    for (const wx of [-0.98, 0.98]) {
      s.box('#1e2226', wx, 0.38, wz, 0.24, 0.72, 0.72);
    }
  }
  return s.mesh(true);
}

export class MongKokLivingLayer {
  readonly group = new THREE.Group();
  private vehicles: DynamicVehicle[] = [];
  private walkers: DynamicWalker[] = [];
  private seed = 202608;

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private walkerBlocked(x:number,z:number,r:number){
    return this.street.blocked(x,z,r)||this.fixture(x,z);
  }

  constructor(roads: HkRoad[], private street: MongKokStreet, private fixture:(x:number,z:number)=>boolean=()=>false) {
    const tracks: RoadTrack[] = [];
    for (const r of roads) {
      if (!['primary','secondary','tertiary','residential','unclassified'].includes(r.type) || r.width<5) continue;
      const halfW = r.width/2;
      for (let i = 1; i < r.pts.length; i++) {
        const [x1, z1] = r.pts[i - 1];
        const [x2, z2] = r.pts[i];
        if (Math.abs(x1) > 360 || Math.abs(z1) > 260 || Math.abs(x2) > 360 || Math.abs(z2) > 260) continue;
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 25) continue;
        const dirX = (x2 - x1) / len;
        const dirZ = (z2 - z1) / len;
        if (halfW<1.5) continue;
        const steps=Math.ceil(len/2);
        let clear=true;
        for(let j=1;j<steps;j++){
          const x=x1+dirX*j*len/steps, z=z1+dirZ*j*len/steps;
          if(street.blocked(x,z,1.35) || Math.abs(street.height(x,z)-.025)>.01){clear=false;break;}
        }
        if(!clear)continue;
        tracks.push({ oneWay:r.oneway==='yes', x1, z1, x2, z2, len, dirX, dirZ, nx: -dirZ, nz: dirX, halfW });
      }
    }
    tracks.sort((a, b) => b.len - a.len);
    // Allocate traffic across blocks before filling a second segment in one block.
    const occupied=new Set<string>();
    const activeTracks=tracks.filter(t=>{
      const key=Math.floor((t.x1+t.x2)/110)+':'+Math.floor((t.z1+t.z2)/110);
      if(occupied.has(key))return false;
      occupied.add(key);return true;
    }).slice(0,42);
    if (activeTracks.length === 0) return;

    // 1. Spawn iconic Hong Kong Double-Decker Buses, Red Taxis & Minibuses
    const specs: Array<{ kind: 'bus_red' | 'bus_gold' | 'taxi' | 'mini_g' | 'mini_r'; speed: number }> = [
      { kind: 'bus_red', speed: 7.2 },
      { kind: 'bus_gold', speed: 6.8 },
      { kind: 'bus_red', speed: 7.5 },
      { kind: 'bus_gold', speed: 6.4 },
      { kind: 'taxi', speed: 10.5 },
      { kind: 'taxi', speed: 9.8 },
      { kind: 'taxi', speed: 11.0 },
      { kind: 'taxi', speed: 9.2 },
      { kind: 'taxi', speed: 10.2 },
      { kind: 'taxi', speed: 9.6 },
      { kind: 'taxi', speed: 10.8 },
      { kind: 'mini_g', speed: 8.6 },
      { kind: 'mini_r', speed: 8.9 },
      { kind: 'mini_g', speed: 8.2 },
    ];

    const fleet=new Map<string,THREE.Mesh>();
    activeTracks.forEach((track,i)=>{
      const sp=track.len<40||track.halfW<3.1 ? specs[4+i%7] : specs[i%specs.length];
      let mesh: THREE.Mesh;
      let halfW = 0.92;
      let halfL = 2.3;
      let height = 1.65;
      if (sp.kind === 'bus_red') {
        mesh = createHkDoubleDeckerBus('kmb_red');
        halfW = 1.3;
        halfL = 5.3;
        height = 4.4;
      } else if (sp.kind === 'bus_gold') {
        mesh = createHkDoubleDeckerBus('kmb_gold');
        halfW = 1.3;
        halfL = 5.3;
        height = 4.4;
      } else if (sp.kind === 'taxi') {
        mesh = createHkRedTaxi();
        halfW = 0.92;
        halfL = 2.32;
        height = 1.55;
      } else {
        mesh = createHkMinibus(sp.kind === 'mini_g');
        halfW = 1.05;
        halfL = 3.25;
        height = 2.45;
      }

      const dir: 1 | -1 = track.oneWay || i % 2 === 0 ? 1 : -1;
      // Hong Kong drives on the LEFT!
      const laneOff = -dir * Math.min(2.6,track.halfW-1.45,track.halfW*.42);
      const initDist = 6 + this.rand() * Math.max(4, track.len - 12);
      const initX = track.x1 + track.dirX * initDist + track.nx * laneOff;
      const initZ = track.z1 + track.dirZ * initDist + track.nz * laneOff;
      const initYaw = Math.atan2(track.dirX * dir, track.dirZ * dir);
      const template=fleet.get(sp.kind);
      if(template){mesh.geometry.dispose();mesh=template.clone();}
      else fleet.set(sp.kind,mesh);
      this.group.add(mesh);
      this.vehicles.push({
        mesh,
        track,
        dist: initDist,
        dir,
        speed: sp.speed,
        curSpeed: sp.speed,
        laneOff,
        x: initX,
        z: initZ,
        yaw: initYaw,
        halfW,
        halfL,
        height,
      });
    });

    // 2. Spawn strolling pedestrians along sidewalks using realistic human rigs
    const coats = ['#b85c43', '#3b658f', '#4b7a62', '#a8834d', '#545d6c', '#8c4b52', '#5b6c7a'];
    const walkerCount = Math.min(20, activeTracks.length * 2);
    for (let i = 0; i < walkerCount; i++) {
      const track = activeTracks[i % Math.min(8, activeTracks.length)];
      const side = i % 2 === 0 ? 1 : -1;
      const sideOff = side * (track.halfW + 1.35);
      const midX = (track.x1 + track.x2) * 0.5 + track.nx * sideOff;
      const midZ = (track.z1 + track.z2) * 0.5 + track.nz * sideOff;
      if (this.walkerBlocked(midX,midZ,.35)) continue;
      if (Array.from({length:Math.ceil(track.len)},(_,j)=>j).some(d=>this.walkerBlocked(track.x1+track.dirX*d+track.nx*sideOff,track.z1+track.dirZ*d+track.nz*sideOff,.35))) continue;

      const g = new THREE.Group();
      this.group.add(g);
      const phase = this.rand() * Math.PI * 2;
      const initDist = 4 + this.rand() * Math.max(4, track.len - 8);
      const walker: DynamicWalker = {
        group: g,
        track,
        dist: initDist,
        dir: this.rand() > 0.5 ? 1 : -1,
        speed: 1.15 + this.rand() * 0.55,
        sideOff,
        dodgeOff: 0,
        x: track.x1 + track.dirX * initDist + track.nx * sideOff,
        z: track.z1 + track.dirZ * initDist + track.nz * sideOff,
        radius: 0.36,
        stuckTime: 0,
        phase,
      };
      this.walkers.push(walker);

      const variant = ALL_HUMAN_VARIANTS[i % ALL_HUMAN_VARIANTS.length];
      void createRealisticHuman(variant, i % 3 === 0 ? coats[i % coats.length] : undefined, phase).then((h) => {
        walker.human = h;
        g.add(h.group);
      });
    }
  }

  update(dt: number, _nowSec: number, playerPos?: { x: number; z: number }) {
    const step = Math.min(dt, 0.08);

    // 1. Update vehicles with vehicle-vs-vehicle, vehicle-vs-player, and vehicle-vs-NPC braking
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const curX = v.track.x1 + v.track.dirX * v.dist + v.track.nx * v.laneOff;
      const curZ = v.track.z1 + v.track.dirZ * v.dist + v.track.nz * v.laneOff;
      const fwdX = v.track.dirX * v.dir;
      const fwdZ = v.track.dirZ * v.dir;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      let targetSpeed = v.speed;

      // Vehicle-vs-vehicle braking (same-lane following + crossing intersection yield)
      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        if (
          other.track === v.track &&
          other.dir === v.dir &&
          Math.abs(other.laneOff - v.laneOff) < v.halfW + other.halfW + 0.55
        ) {
          const span = Math.max(1, v.track.len - 8);
          const rawGap = ((other.dist - v.dist) * v.dir + span) % span;
          const gap = rawGap - other.halfL - v.halfL;
          if (gap < 10.5) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 1.8) * 1.15));
          }
          continue;
        }

        const dx = other.x - curX;
        const dz = other.z - curZ;
        if (Math.abs(dx) > 22 || Math.abs(dz) > 22) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        const oFwdX = other.track.dirX * other.dir;
        const oFwdZ = other.track.dirZ * other.dir;
        const dirDot = oFwdX * fwdX + oFwdZ * fwdZ;
        const cDot = Math.abs(dirDot);
        const sDot = Math.abs(oFwdX * rightX + oFwdZ * rightZ);
        const oExtFwd = other.halfL * cDot + other.halfW * sDot;
        const oExtLat = other.halfL * sDot + other.halfW * cDot;

        if (ahead > -v.halfL * 0.2 && ahead < v.halfL + oExtFwd + 4.2 && lat < v.halfW + oExtLat + 0.55) {
          const gap = ahead - v.halfL - oExtFwd;
          if (dirDot > 0.4) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 1.6) * 1.2));
          } else if (gap < 3.4 && (i > j || gap > 0.6)) {
            targetSpeed = 0;
          }
        }
      }

      // Vehicle-vs-player braking
      if (playerPos) {
        const dx = playerPos.x - curX;
        const dz = playerPos.z - curZ;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (ahead > -v.halfL * 0.3 && ahead < v.halfL + 3.8 && lat < v.halfW + 0.95) {
          targetSpeed = 0;
        }
      }

      // Vehicle-vs-NPC braking
      for (const w of this.walkers) {
        const dx = w.x - curX;
        const dz = w.z - curZ;
        if (Math.abs(dx) > v.halfL + 4.5 || Math.abs(dz) > v.halfL + 4.5) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (ahead > -v.halfL * 0.25 && ahead < v.halfL + 3.2 && lat < v.halfW + w.radius + 0.45) {
          targetSpeed = 0;
          break;
        }
      }

      // Smooth braking / acceleration
      const rate = targetSpeed < v.curSpeed ? 14 : 4.5;
      v.curSpeed += (targetSpeed - v.curSpeed) * (1 - Math.exp(-rate * step));

      v.dist += v.dir * v.curSpeed * step;
      if (v.dist > v.track.len - 4) {
        v.dist = 4;
      } else if (v.dist < 4) {
        v.dist = v.track.len - 4;
      }
      const x = v.track.x1 + v.track.dirX * v.dist + v.track.nx * v.laneOff;
      const z = v.track.z1 + v.track.dirZ * v.dist + v.track.nz * v.laneOff;
      v.x = x;
      v.z = z;
      v.yaw = Math.atan2(fwdX, fwdZ);
      v.mesh.position.set(x, this.street.height(x, z), z);
      v.mesh.rotation.y = v.yaw;
    }

    // 2. Update NPC walkers with proactive NPC/player/vehicle avoidance + static obstacle checks
    const walkerMoveSpeed = new Float32Array(this.walkers.length);
    const walkerBlocked = new Uint8Array(this.walkers.length);

    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if(reacting(w.group)){walkerBlocked[i]=1;continue;}
      const fwdX = w.track.dirX * w.dir;
      const fwdZ = w.track.dirZ * w.dir;
      let blocked = false;
      let yieldFactor = 1.0;
      let targetDodge = 0;

      // Avoid player
      if (playerPos) {
        const dx = playerPos.x - w.x;
        const dz = playerPos.z - w.z;
        const d = Math.hypot(dx, dz);
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = dx * w.track.nx + dz * w.track.nz;
        if (ahead > -0.15 && ahead < 2.2 && Math.abs(lat) < 1.05) {
          const dodgeDir = lat >= 0 ? -1 : 1;
          targetDodge += dodgeDir * 0.78 * ((2.2 - Math.max(0, ahead)) / 2.2);
        }
        if (d < 1.25 && ahead > -0.15) blocked = true;
      }

      // Avoid other NPC walkers (keep-right convention for head-on passes)
      for (let j = 0; j < this.walkers.length; j++) {
        if (i === j) continue;
        const other = this.walkers[j];
        const dx = other.x - w.x;
        const dz = other.z - w.z;
        if (Math.abs(dx) > 3.0 || Math.abs(dz) > 3.0) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = dx * w.track.nx + dz * w.track.nz;
        if (ahead > -0.25 && ahead < 2.6 && Math.abs(lat) < 0.95) {
          const prox = (2.6 - Math.max(0, ahead)) / 2.6;
          const dodgeDir = Math.abs(lat) < 0.18 ? w.dir : lat > 0 ? -1 : 1;
          targetDodge += dodgeDir * 0.75 * prox;
          if (ahead > 0.02 && ahead < 0.8 && Math.abs(lat) < 0.56) {
            yieldFactor = Math.min(yieldFactor, 0.2);
          }
        }
      }

      // Yield to nearby vehicles
      for (const v of this.vehicles) {
        const dx = v.x - w.x;
        const dz = v.z - w.z;
        if (Math.abs(dx) > v.halfL + 3.0 || Math.abs(dz) > v.halfL + 3.0) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * w.track.nx + dz * w.track.nz);
        if (ahead > -0.3 && ahead < v.halfL + 1.8 && lat < v.halfW + 0.75) {
          blocked = true;
          break;
        }
      }

      targetDodge = THREE.MathUtils.clamp(targetDodge, -1.15, 1.15);
      const nextDodge = w.dodgeOff + (targetDodge - w.dodgeOff) * (1 - Math.exp(-5.5 * step));
      const moveSpeed = blocked ? 0 : w.speed * yieldFactor;
      const nextDist = blocked ? w.dist : w.dist + w.dir * moveSpeed * step;
      const candOff = w.sideOff + nextDodge;
      const candX = w.track.x1 + w.track.dirX * nextDist + w.track.nx * candOff;
      const candZ = w.track.z1 + w.track.dirZ * nextDist + w.track.nz * candOff;

      if (!this.walkerBlocked(candX, candZ, w.radius)) {
        w.dist = nextDist;
        w.dodgeOff = nextDodge;
        w.x = candX;
        w.z = candZ;
        w.stuckTime = 0;
      } else {
        // Fallback 1: step forward without changing lateral dodge
        const straightX = w.track.x1 + w.track.dirX * nextDist + w.track.nx * (w.sideOff + w.dodgeOff);
        const straightZ = w.track.z1 + w.track.dirZ * nextDist + w.track.nz * (w.sideOff + w.dodgeOff);
        if (!this.walkerBlocked(straightX, straightZ, w.radius)) {
          w.dist = nextDist;
          w.x = straightX;
          w.z = straightZ;
          w.stuckTime = 0;
        } else {
          // Fallback 2: sidestep in place
          const sideX = w.track.x1 + w.track.dirX * w.dist + w.track.nx * candOff;
          const sideZ = w.track.z1 + w.track.dirZ * w.dist + w.track.nz * candOff;
          if (!this.walkerBlocked(sideX, sideZ, w.radius)) {
            w.dodgeOff = nextDodge;
            w.x = sideX;
            w.z = sideZ;
          }
          blocked = true;
          w.stuckTime += step;
          if (w.stuckTime > 1.2) {
            w.dir = w.dir === 1 ? -1 : 1;
            w.stuckTime = 0;
          }
        }
      }

      if (w.dist > w.track.len - 3) {
        w.dist = w.track.len - 3;
        w.dir = -1;
        w.x = w.track.x1 + w.track.dirX * w.dist + w.track.nx * (w.sideOff + w.dodgeOff);
        w.z = w.track.z1 + w.track.dirZ * w.dist + w.track.nz * (w.sideOff + w.dodgeOff);
      } else if (w.dist < 3) {
        w.dist = 3;
        w.dir = 1;
        w.x = w.track.x1 + w.track.dirX * w.dist + w.track.nx * (w.sideOff + w.dodgeOff);
        w.z = w.track.z1 + w.track.dirZ * w.dist + w.track.nz * (w.sideOff + w.dodgeOff);
      }

      walkerMoveSpeed[i] = blocked ? 0 : moveSpeed;
      walkerBlocked[i] = blocked ? 1 : 0;
    }

    // 3. Hard pairwise & OBB separation passes so NPCs never clip through each other or vehicles
    const projectToTrack = (w: DynamicWalker, wx: number, wz: number) => {
      const relX = wx - w.track.x1;
      const relZ = wz - w.track.z1;
      const newDist = THREE.MathUtils.clamp(relX * w.track.dirX + relZ * w.track.dirZ, 3, w.track.len - 3);
      const newOff = relX * w.track.nx + relZ * w.track.nz;
      const newDodge = THREE.MathUtils.clamp(newOff - w.sideOff, -1.35, 1.35);
      const px = w.track.x1 + w.track.dirX * newDist + w.track.nx * (w.sideOff + newDodge);
      const pz = w.track.z1 + w.track.dirZ * newDist + w.track.nz * (w.sideOff + newDodge);
      if (!this.walkerBlocked(px, pz, w.radius)) {
        w.dist = newDist;
        w.dodgeOff = newDodge;
        w.x = px;
        w.z = pz;
      }
    };

    const vehicleColliders: VehicleCollider[] = this.vehicles.map((v) => ({
      kind: 'vehicle',
      x: v.x,
      z: v.z,
      yaw: v.yaw,
      halfW: v.halfW,
      halfL: v.halfL,
      height: v.height,
    }));

    for (let pass = 0; pass < 2; pass++) {
      // NPC-vs-NPC circle separation
      for (let i = 0; i < this.walkers.length; i++) {
        const a = this.walkers[i];
        for (let j = i + 1; j < this.walkers.length; j++) {
          const b = this.walkers[j];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const minD = a.radius + b.radius;
          const dSq = dx * dx + dz * dz;
          if (dSq >= minD * minD) continue;
          const d = Math.sqrt(dSq);
          const nx = d > 1e-4 ? dx / d : 1;
          const nz = d > 1e-4 ? dz / d : 0;
          const push = (minD - d) * 0.52;
          projectToTrack(a, a.x - nx * push, a.z - nz * push);
          projectToTrack(b, b.x + nx * push, b.z + nz * push);
        }
      }

      // NPC-vs-vehicle OBB pushout
      for (const w of this.walkers) {
        for (const vc of vehicleColliders) {
          const res = resolveCircleVsObb(w.x, w.z, w.radius, vc);
          if (res.hit) {
            projectToTrack(w, res.x, res.z);
          }
        }
      }
    }

    // 4. Commit final walker transforms & animations
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      w.group.position.set(w.x, this.street.height(w.x, w.z), w.z);
      w.group.rotation.y = Math.atan2(w.track.dirX * w.dir, w.track.dirZ * w.dir);
      const spd = walkerMoveSpeed[i];
      if(!respond(w.group,w.human,step,w.group.rotation.y))w.human?.update(step, walkerBlocked[i] || spd < 0.08 ? 'idle' : 'walk', spd);
    }
  }

  counts(){return {vehicles:this.vehicles.length,trafficWalkers:this.walkers.length};}
  getColliders(): DynamicCollider[] {
    const out: DynamicCollider[] = [];
    for (const v of this.vehicles) {
      if (!v.mesh.visible) continue;
      out.push({
        kind: 'vehicle',
        x: v.mesh.position.x,
        z: v.mesh.position.z,
        yaw: v.mesh.rotation.y,
        halfW: v.halfW,
        halfL: v.halfL,
        height: v.height,
      });
    }
    for (const w of this.walkers) {
      if (!w.group.visible) continue;
      if(w.group.visible&&w.human)out.push(pedestrian(w.group));
    }
    return out;
  }
}
