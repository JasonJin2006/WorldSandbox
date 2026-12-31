import {pedestrian,reacting,respond} from '../pedestrian-response';
import * as THREE from 'three';
import type { DynamicCollider } from '../collision';
import { Shapes } from './ams-shapes';
import { bike } from './amsterdam-props';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from '../human-rig';

interface CampusTrack {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  len: number;
  dirX: number;
  dirZ: number;
  nx: number;
  nz: number;
}

interface DynamicCampusVehicle {
  group: THREE.Object3D;
  track: CampusTrack;
  dist: number;
  dir: 1 | -1;
  speed: number;
  curSpeed: number;
  laneOff: number;
  halfW: number;
  halfL: number;
  height: number;
  rider?: RealisticHuman;
}

interface DynamicCampusWalker {
  group: THREE.Group;
  human?: RealisticHuman;
  track: CampusTrack;
  dist: number;
  dir: 1 | -1;
  speed: number;
  sideOff: number;
  phase: number;
}

function makeTrack(x1: number, z1: number, x2: number, z2: number): CampusTrack {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const dirX = (x2 - x1) / len;
  const dirZ = (z2 - z1) / len;
  return { x1, z1, x2, z2, len, dirX, dirZ, nx: -dirZ, nz: dirX };
}

/**
 * Iconic Tsinghua Campus Electric Shuttle Bus ("校园小白车") with Tsinghua Purple (#660874) accent stripe.
 */
function createTsinghuaShuttle(): THREE.Mesh {
  const s = new Shapes();
  // Lower white chassis & Tsinghua purple beltline
  s.box('#f3f4f6', 0, 0.56, 0, 1.72, 0.62, 4.45);
  s.box('#660874', 0, 0.90, 0, 1.74, 0.16, 4.48);
  // Front windshield cowl & dark glass
  s.box('#e6e8ec', 0, 1.05, 1.88, 1.66, 0.45, 0.56);
  s.box('#4b6884', 0, 1.56, 1.68, 1.52, 0.68, 0.14);
  // Canopy roof + 4 slender pillars (open-sided campus shuttle)
  s.box('#f5f6f8', 0, 2.08, -0.05, 1.74, 0.14, 4.15);
  s.box('#660874', 0, 2.16, -0.05, 1.62, 0.06, 3.95);
  for (const px of [-0.76, 0.76]) {
    for (const pz of [-1.85, -0.2, 1.55]) {
      s.box('#3a4048', px, 1.50, pz, 0.08, 1.12, 0.08);
    }
  }
  // Bench seats inside
  for (const sz of [-1.15, -0.25, 0.65]) {
    s.box('#4c5460', 0, 0.96, sz, 1.38, 0.14, 0.42);
    s.box('#3e4650', 0, 1.24, sz - 0.18, 1.38, 0.42, 0.10);
  }
  // Warm headlights & red taillights
  for (const lx of [-0.58, 0.58]) {
    s.box('#fff4cc', lx, 0.68, 2.24, 0.24, 0.14, 0.06);
    s.box('#d94038', lx, 0.68, -2.24, 0.24, 0.14, 0.06);
  }
  // 4 wheels
  for (const wx of [-0.84, 0.84]) {
    for (const wz of [-1.38, 1.38]) {
      s.box('#25282e', wx, 0.30, wz, 0.22, 0.56, 0.56);
    }
  }
  return s.mesh(true);
}

/**
 * Living Tsinghua University campus layer:
 *   - 4 iconic Tsinghua electric shuttle buses ("校园小白车") on 清华路 & 学堂路
 *   - 12 animated student cyclists riding campus bicycles
 *   - 24 strolling Tsinghua students along 二校门中轴, 清华路, 学堂路 & 老馆广场
 *   - Full dynamic collision + smooth player braking/yielding
 */
export class TsinghuaLivingLayer {
  readonly group = new THREE.Group();
  private vehicles: DynamicCampusVehicle[] = [];
  private walkers: DynamicCampusWalker[] = [];
  private seed = 19110429;

  private rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  constructor() {
    // Primary grounded campus avenues
    const qinghuaRd = makeTrack(-110, -3.5, 610, -3.5);       // 清华路 (East-West past 二校门 & 主楼)
    const xuetangRd = makeTrack(296, 25, 296, -960);          // 学堂路 (North-South boulevard)
    const axisWest = makeTrack(-6.5, 48, -6.5, -268);         // 二校门 -> 大礼堂西侧道
    const axisEast = makeTrack(6.5, 48, 6.5, -268);           // 二校门 -> 大礼堂东侧道
    const auditoriumLoop = makeTrack(-28, -268, 120, -268);   // 大礼堂前横道
    const oldLibWalk = makeTrack(-26, -342, 115, -342);       // 老馆南广场

    // 1. Spawn 4 Tsinghua Electric Shuttles ("校园小白车") — right-hand drive (China!)
    const shuttleTracks: Array<{ track: CampusTrack; dir: 1 | -1; dist: number }> = [
      { track: qinghuaRd, dir: 1, dist: 90 },
      { track: qinghuaRd, dir: -1, dist: 420 },
      { track: xuetangRd, dir: 1, dist: 160 },
      { track: xuetangRd, dir: -1, dist: 620 },
    ];
    for (const sp of shuttleTracks) {
      const mesh = createTsinghuaShuttle();
      this.group.add(mesh);
      this.vehicles.push({
        group: mesh,
        track: sp.track,
        dist: sp.dist,
        dir: sp.dir,
        speed: 5.4,
        curSpeed: 5.4,
        laneOff: sp.dir * 2.1, // right-hand traffic
        halfW: 0.92,
        halfL: 2.32,
        height: 2.25,
      });
    }

    // 2. Spawn 12 Animated Student Cyclists (iconic Tsinghua campus bikes!)
    const bikeTracks = [qinghuaRd, qinghuaRd, xuetangRd, xuetangRd, axisEast, axisWest, auditoriumLoop];
    const bikeColors = ['#e6b800', '#2b7de9', '#4aa854', '#d64545', '#3d4550', '#7b3fa0'];
    const coats = ['#3b658f', '#b85c43', '#4b7a62', '#6b4978', '#545d6c', '#a8834d', '#8c4b52'];

    for (let i = 0; i < 12; i++) {
      const track = bikeTracks[i % bikeTracks.length];
      const cy = new THREE.Group();
      const frame = new Shapes();
      bike(frame, bikeColors[i % bikeColors.length]);
      cy.add(frame.mesh(false));
      this.group.add(cy);

      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const spd = 4.2 + this.rand() * 1.4;
      const veh: DynamicCampusVehicle = {
        group: cy,
        track,
        dist: 12 + this.rand() * Math.max(10, track.len - 24),
        dir,
        speed: spd,
        curSpeed: spd,
        laneOff: dir * (track === axisEast || track === axisWest ? 1.2 : 3.6),
        halfW: 0.42,
        halfL: 0.95,
        height: 1.72,
      };
      this.vehicles.push(veh);

      const variant = ALL_HUMAN_VARIANTS[(i + 1) % ALL_HUMAN_VARIANTS.length];
      void createRealisticHuman(variant, coats[i % coats.length], i * 1.1).then((h) => {
        h.group.position.set(0, 0, -0.23);
        h.update(1, 'seated');
        veh.rider = h;
        cy.add(h.group);
      });
    }

    // 3. Spawn 24 Strolling Tsinghua Students across central axis, 清华路, 学堂路 & 老馆
    const walkTracks: Array<{ track: CampusTrack; sideOff: number }> = [
      { track: axisWest, sideOff: -2.4 },
      { track: axisEast, sideOff: 2.4 },
      { track: qinghuaRd, sideOff: -5.2 },
      { track: qinghuaRd, sideOff: 5.2 },
      { track: xuetangRd, sideOff: -6.2 },
      { track: xuetangRd, sideOff: 6.2 },
      { track: auditoriumLoop, sideOff: 2.0 },
      { track: oldLibWalk, sideOff: -1.8 },
    ];
    for (let i = 0; i < 24; i++) {
      const wt = walkTracks[i % walkTracks.length];
      const g = new THREE.Group();
      this.group.add(g);
      const phase = this.rand() * Math.PI * 2;
      const walker: DynamicCampusWalker = {
        group: g,
        track: wt.track,
        dist: 6 + this.rand() * Math.max(8, wt.track.len - 12),
        dir: this.rand() > 0.5 ? 1 : -1,
        speed: 1.18 + this.rand() * 0.52,
        sideOff: wt.sideOff + (this.rand() - 0.5) * 1.1,
        phase,
      };
      this.walkers.push(walker);

      const variant = ALL_HUMAN_VARIANTS[i % ALL_HUMAN_VARIANTS.length];
      void createRealisticHuman(variant, i % 2 === 0 ? coats[i % coats.length] : undefined, phase).then((h) => {
        walker.human = h;
        g.add(h.group);
      });
    }
  }

  update(dt: number, _nowSec: number, playerPos?: { x: number; z: number }) {
    const step = Math.min(dt, 0.08);

    for (const v of this.vehicles) {
      const curX = v.track.x1 + v.track.dirX * v.dist + v.track.nx * v.laneOff;
      const curZ = v.track.z1 + v.track.dirZ * v.dist + v.track.nz * v.laneOff;
      const fwdX = v.track.dirX * v.dir;
      const fwdZ = v.track.dirZ * v.dir;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      let targetSpeed = v.speed;
      if (playerPos) {
        const dx = playerPos.x - curX;
        const dz = playerPos.z - curZ;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (ahead > -v.halfL * 0.3 && ahead < v.halfL + 3.2 && lat < v.halfW + 0.9) {
          targetSpeed = 0;
        }
      }
      const rate = targetSpeed < v.curSpeed ? 14 : 4.5;
      v.curSpeed += (targetSpeed - v.curSpeed) * (1 - Math.exp(-rate * step));

      v.dist += v.dir * v.curSpeed * step;
      if (v.dist > v.track.len - 4) v.dist = 4;
      else if (v.dist < 4) v.dist = v.track.len - 4;

      const x = v.track.x1 + v.track.dirX * v.dist + v.track.nx * v.laneOff;
      const z = v.track.z1 + v.track.dirZ * v.dist + v.track.nz * v.laneOff;
      v.group.position.set(x, 0.08, z);
      v.group.rotation.y = Math.atan2(fwdX, fwdZ);
      v.rider?.update(step, 'seated');
    }

    for (const w of this.walkers) {
      const curX = w.track.x1 + w.track.dirX * w.dist + w.track.nx * w.sideOff;
      const curZ = w.track.z1 + w.track.dirZ * w.dist + w.track.nz * w.sideOff;
      const fwdX = w.track.dirX * w.dir;
      const fwdZ = w.track.dirZ * w.dir;

      let blocked = false;
      if (playerPos) {
        const dx = playerPos.x - curX;
        const dz = playerPos.z - curZ;
        const d = Math.hypot(dx, dz);
        const ahead = dx * fwdX + dz * fwdZ;
        if (d < 1.35 && ahead > -0.15) blocked = true;
      }

      if (!blocked&&!reacting(w.group)) {
        w.dist += w.dir * w.speed * step;
        if (w.dist > w.track.len - 3) {
          w.dist = w.track.len - 3;
          w.dir = -1;
        } else if (w.dist < 3) {
          w.dist = 3;
          w.dir = 1;
        }
      }

      const x = w.track.x1 + w.track.dirX * w.dist + w.track.nx * w.sideOff;
      const z = w.track.z1 + w.track.dirZ * w.dist + w.track.nz * w.sideOff;
      w.group.position.set(x, 0.06, z);
      w.group.rotation.y = Math.atan2(w.track.dirX * w.dir, w.track.dirZ * w.dir);
      if(!respond(w.group,w.human,step,w.group.rotation.y))w.human?.update(step, blocked ? 'idle' : 'walk', blocked ? 0 : w.speed);
    }
  }

  getColliders(): DynamicCollider[] {
    const out: DynamicCollider[] = [];
    for (const v of this.vehicles) {
      out.push({
        kind: 'vehicle',
        x: v.group.position.x,
        z: v.group.position.z,
        yaw: v.group.rotation.y,
        halfW: v.halfW,
        halfL: v.halfL,
        height: v.height,
      });
    }
    for (const w of this.walkers) {
      if(w.group.visible&&w.human)out.push(pedestrian(w.group));
    }
    return out;
  }
}
