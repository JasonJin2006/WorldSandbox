import {pedestrian,reacting,respond} from '../pedestrian-response';
import { createMicrocar } from './ams-car';
import type { StreetField } from './street-field';
import * as THREE from 'three';
import {
  resolveCircleVsCircle,
  resolveCircleVsObb,
  type DynamicCollider,
  type VehicleCollider,
} from '../collision';
import { Shapes } from './ams-shapes';
import { WATER } from './amsterdam-ground';
import { bike, cruiser, streetscape } from './amsterdam-props';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from '../human-rig';

/**
 * Authentic Low-Poly streetscape & dynamic life for Singel / Spuistraat Amsterdam block.
 * Coordinates grounded in BGT surface.json & Google Maps Street View inspection.
 */

// Exact bank equations measured from surface.json waterdeel intersections:
//   z=-110: west=-83.71, east=-56.83
//   z=+110: west=-111.27, east=-83.70
function singelWestX(z: number): number {
  const t = (z - -110) / 220;
  return -83.71 + t * (-111.27 - -83.71);
}
function singelEastX(z: number): number {
  const t = (z - -110) / 220;
  return -56.83 + t * (-83.70 - -56.83);
}
function singelCenterX(z: number): number {
  return 0.5 * (singelWestX(z) + singelEastX(z));
}
const CANAL_YAW = Math.atan2(-111.27 - -83.71, 220); // ~ -0.1246 rad

// Spuistraat centerline measured from rijbaan lokale weg:
//   z=-60: x=-8.00,  z=+20: x=-19.71,  z=+80: x=-29.07
function spuiCenterX(z: number): number {
  if (z <= 20) {
    const t = (z - -60) / 80;
    return -8.0 + t * (-19.71 - -8.0);
  }
  const t = (z - 20) / 60;
  return -19.71 + t * (-29.07 - -19.71);
}
const SPUI_YAW = Math.atan2(-19.71 - -8.0, 80); // ~ -0.1453 rad


interface DynamicBoat {
  group: THREE.Group;
  laneXOffset: number;
  zMin: number;
  zMax: number;
  speed: number;
  dir: 1 | -1;
  z: number;
  phase: number;
}

interface StaticObstacle {
  x: number;
  z: number;
  r: number;
}

interface DynamicWalker {
  group: THREE.Group;
  lane: 'singel_east' | 'spui_west' | 'spui_east';
  lateralOffset: number;
  dodgeOff: number;
  x: number;
  zMin: number;
  zMax: number;
  speed: number;
  dir: 1 | -1;
  z: number;
  radius: number;
  phase: number;
  pause: number;
  stuckTime: number;
  human?: RealisticHuman;
}

interface DynamicVehicle {
  group: THREE.Group;
  lane: 'singel_east_road' | 'spui_road';
  lateralOffset: number;
  x: number;
  yaw: number;
  zMin: number;
  zMax: number;
  speed: number;
  curSpeed: number;
  dir: 1 | -1;
  z: number;
  halfW: number;
  halfL: number;
  height: number;
  rider?: RealisticHuman;
  roll?: (metres:number)=>void;
}

export class AmsterdamLivingLayer {
  readonly group = new THREE.Group();
  private boats: DynamicBoat[] = [];
  private walkers: DynamicWalker[] = [];
  private vehicles: DynamicVehicle[] = [];
  private staticObstacles: StaticObstacle[] = [];
  private seed = 2026;

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  constructor(
    trees: [number, number][],
    private street: StreetField,
    private isWorldBlocked?: (x: number, z: number, radius: number) => boolean
  ) {
    this.group.add(streetscape(trees, singelEastX, singelWestX, spuiCenterX));
    this.street.liftProps(this.group);
    this.buildStaticObstacles(trees);
    this.buildDynamicLife();
  }

  /** Build 2D circle colliders matching the placed Amsterdam streetscape props & trees. */
  private buildStaticObstacles(trees: [number, number][]) {
    const obs = this.staticObstacles;
    for (const [tx, tz] of trees) {
      obs.push({ x: tx, z: tz, r: 0.36 });
    }
    for (const [bank, sign] of [[singelEastX, 1], [singelWestX, -1]] as const) {
      for (const z of [-90, -57, -19, 2, 34, 50, 69, 93]) {
        obs.push({ x: bank(z) + sign * 1.58, z, r: 0.25 });
      }
    }
    // Canal-side benches (1.96m long along canal)
    for (const z of [-62, -26, 6, 38, 82]) {
      for (const dz of [-0.65, 0, 0.65]) {
        obs.push({ x: singelEastX(z + dz) + 2.45, z: z + dz, r: 0.36 });
      }
    }
    // Parked bikes along Singel east
    for (const z of [-69, -38, -7, 24, 46, 77, 97]) {
      for (let i = 0; i < 3; i++) {
        const d = z + i * 0.79;
        obs.push({ x: singelEastX(d) + 1.52, z: d, r: 0.44 });
      }
    }
    // Spuistraat lanterns & planters
    for (const z of [-46, -22, 2, 24, 47, 74]) {
      obs.push({ x: spuiCenterX(z) + 3.18, z, r: 0.25 });
      obs.push({ x: spuiCenterX(z - 7) - 3.21, z: z - 7, r: 0.56 });
    }
    // Parked bikes along Spuistraat
    for (let i = 0; i < 4; i++) {
      const z = 17.8 + i * 1.07;
      obs.push({ x: spuiCenterX(z) + 3.07, z, r: 0.44 });
    }
  }

  /** Check collision against Amsterdam static streetscape props (trees, benches, lanterns, planters, parked bikes). */
  isPropBlocked(x: number, z: number, radius: number): boolean {
    for (let i = 0; i < this.staticObstacles.length; i++) {
      const o = this.staticObstacles[i];
      const dx = x - o.x;
      const dz = z - o.z;
      const minD = o.r + radius;
      if (dx * dx + dz * dz < minD * minD) return true;
    }
    return false;
  }

  private isStaticBlocked(x: number, z: number, radius: number): boolean {
    if (this.isPropBlocked(x, z, radius)) return true;
    if (this.isWorldBlocked && this.isWorldBlocked(x, z, radius)) return true;
    return false;
  }

  /** Moving canal cruisers, strolling NPC pedestrians, cyclists, and compact EV microcars. */
  private buildDynamicLife() {
    // 2 gentle canal tour cruisers gliding cleanly down the Singel centerline (clear of piers!)
    const boatSpecs: { z: number; dir: 1 | -1; lane: number; speed: number; stripe: string }[] = [
      { z: -40, dir: 1, lane: -1.8, speed: 3.1, stripe: '#1e5b8a' },
      { z: 84, dir: -1, lane: 2.0, speed: 2.6, stripe: '#9e3e36' },
    ];
    for (const s of boatSpecs) {
      const mesh = new THREE.Group();
      mesh.add(cruiser(s.stripe));
      this.group.add(mesh);
      this.boats.push({
        group: mesh,
        laneXOffset: s.lane * .86,
        zMin: -102,
        zMax: 102,
        speed: s.speed,
        dir: s.dir,
        z: s.z,
        phase: this.rand() * Math.PI * 2,
      });
    }

    // 12 strolling realistic-proportion (~7-head-tall) CC0 NPC pedestrians
    const coats = ['#b85c43', '#3b658f', '#4b7a62', '#a8834d', '#545d6c', '#8c4b52', '#5b6c7a'];
    for (let i = 0; i < 12; i++) {
      const lane: DynamicWalker['lane'] = i < 5 ? 'singel_east' : i < 9 ? 'spui_west' : 'spui_east';
      const npc = new THREE.Group();
      this.group.add(npc);
      const zMin = lane === 'singel_east' ? -92 : -48;
      const zMax = lane === 'singel_east' ? 92 : 78;
      const lateralOffset = lane === 'singel_east' ? 3.6 + (i % 2) * 0.65 : lane === 'spui_west' ? -5.35 : 5.05;
      const initZ = zMin + this.rand() * (zMax - zMin);
      const initBaseX = lane === 'singel_east' ? singelEastX(initZ) : spuiCenterX(initZ);
      const walker: DynamicWalker = {
        group: npc,
        lane,
        lateralOffset,
        dodgeOff: 0,
        x: initBaseX + lateralOffset,
        pause: 0,
        stuckTime: 0,
        zMin,
        zMax,
        speed: 1.05 + this.rand() * 0.55,
        dir: i % 2 === 0 ? 1 : -1,
        z: initZ,
        radius: 0.36,
        phase: this.rand() * Math.PI * 2,
      };
      this.walkers.push(walker);

      const variant = ALL_HUMAN_VARIANTS[i % ALL_HUMAN_VARIANTS.length];
      const tint = coats[i % coats.length];
      void createRealisticHuman(variant, i % 3 === 0 ? tint : undefined, walker.phase).then((h) => {
        walker.human = h;
        npc.add(h.group);
      });
    }

    // 4 moving cyclists along Singel & Spuistraat (using realistic seated CC0 humans)
    const bikeColors = ['#2b303a', '#3c6278', '#8c3b36', '#2e5942'];
    for (let i = 0; i < 4; i++) {
      const lane: DynamicVehicle['lane'] = i < 2 ? 'singel_east_road' : 'spui_road';
      const cy = new THREE.Group();
      const frame = new Shapes();
      bike(frame, bikeColors[i % bikeColors.length]);
      cy.add(frame.mesh(false));
      this.group.add(cy);
      const bikeSpeed = 4.1 + this.rand() * 1.2;
      const lateralOffset = lane === 'singel_east_road' ? 5.6 + (i % 2) * 1.1 : i % 2 === 0 ? -0.9 : 0.9;
      const initZ = -50 + i * 32;
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const baseYaw = lane === 'singel_east_road' ? CANAL_YAW : SPUI_YAW;
      const veh: DynamicVehicle = {
        group: cy,
        lane,
        lateralOffset,
        x: (lane === 'singel_east_road' ? singelEastX(initZ) : spuiCenterX(initZ)) + lateralOffset,
        yaw: baseYaw + (dir === 1 ? 0 : Math.PI),
        zMin: lane === 'singel_east_road' ? -96 : -54,
        zMax: lane === 'singel_east_road' ? 96 : 86,
        speed: bikeSpeed,
        curSpeed: bikeSpeed,
        dir,
        z: initZ,
        halfW: 0.42,
        halfL: 0.95,
        height: 1.72,
      };
      this.vehicles.push(veh);

      const variant = ALL_HUMAN_VARIANTS[(i + 1) % ALL_HUMAN_VARIANTS.length];
      void createRealisticHuman(variant, coats[(i + 2) % coats.length], i * 1.3).then((h) => {
        h.group.position.set(0, 0, -0.23);
        h.update(1, 'seated');
        veh.rider = h;
        cy.add(h.group);
      });
    }

    // 2 compact European electric microcars gliding slowly down Spuistraat
    const carColors = ['#ede4d2', '#39788a'];
    for (let i = 0; i < 2; i++) {
      const {group:car, roll} = createMicrocar(carColors[i], i===0);
      this.group.add(car);
      const carSpeed = 3.4 + i * 0.5;
      const initZ = i === 0 ? -34 : 35;
      this.vehicles.push({
        group: car, roll,
        lane: 'spui_road',
        lateralOffset: 0,
        x: spuiCenterX(initZ),
        yaw: SPUI_YAW,
        zMin: -54,
        zMax: 84,
        speed: carSpeed,
        curSpeed: carSpeed,
        dir: 1,
        z: initZ,
        halfW: 0.89,
        halfL: 1.46,
        height: 1.55,
      });
    }
  }

  update(nowSec: number, dt: number, cameraPos?: THREE.Vector3, playerPos?: { x: number; z: number }) {
    const step = Math.min(0.05, Math.max(0.001, dt));
    const aerialHide = Boolean(cameraPos && cameraPos.y > 85);

    for (const b of this.boats) {
      b.z += b.speed * b.dir * step;
      if (b.z > b.zMax) b.dir = -1;
      if (b.z < b.zMin) b.dir = 1;
      const cx = singelCenterX(b.z) + b.laneXOffset;
      b.group.position.set(cx, WATER + Math.sin(nowSec * 1.6 + b.phase) * 0.04, b.z);
      b.group.rotation.y = CANAL_YAW + (b.dir === 1 ? 0 : Math.PI);
      b.group.rotation.z = Math.sin(nowSec * 1.1 + b.phase) * 0.018;
      if (cameraPos) {
        b.group.visible = !aerialHide && Math.hypot(cx - cameraPos.x, b.z - cameraPos.z) < 160;
      }
    }

    // 1. Update vehicles first with vehicle-vs-vehicle, vehicle-vs-player, and vehicle-vs-NPC braking
    for (const v of this.vehicles) {
      const isSingel = v.lane === 'singel_east_road';
      const curBaseX = isSingel ? singelEastX(v.z) : spuiCenterX(v.z);
      const yaw = isSingel ? CANAL_YAW : SPUI_YAW;
      const curX = curBaseX + v.lateralOffset;
      const fwdAngle = yaw + (v.dir === 1 ? 0 : Math.PI);
      const fwdX = Math.sin(fwdAngle);
      const fwdZ = Math.cos(fwdAngle);
      const rightX = -fwdZ;
      const rightZ = fwdX;

      let targetSpeed = v.speed;

      // Vehicle-vs-vehicle braking (both microcars and cyclists, including wrap-around)
      const span = v.zMax - v.zMin;
      for (const other of this.vehicles) {
        if (other === v) continue;
        if (
          other.lane === v.lane &&
          other.dir === v.dir &&
          Math.abs(other.lateralOffset - v.lateralOffset) < v.halfW + other.halfW + 0.55
        ) {
          const rawGap = ((other.z - v.z) * v.dir + span) % span;
          const gap = rawGap - other.halfL - v.halfL;
          if (gap < 6.0) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 1.35) * 1.0));
          }
        } else {
          const dx = other.x - curX;
          const dz = other.z - v.z;
          const ahead = dx * fwdX + dz * fwdZ;
          const lat = Math.abs(dx * rightX + dz * rightZ);
          if (ahead > -v.halfL * 0.2 && ahead < v.halfL + other.halfL + 2.5 && lat < v.halfW + other.halfW + 0.42) {
            const gap = ahead - v.halfL - other.halfL;
            targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 0.9) * 1.2));
          }
        }
      }

      // Vehicle-vs-player braking
      if (playerPos) {
        const dx = playerPos.x - curX;
        const dz = playerPos.z - v.z;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (ahead > -v.halfL * 0.3 && ahead < v.halfL + 2.8 && lat < v.halfW + 0.85) {
          targetSpeed = 0;
        }
      }

      // Vehicle-vs-NPC braking
      for (const w of this.walkers) {
        const dx = w.x - curX;
        const dz = w.z - v.z;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (ahead > -v.halfL * 0.25 && ahead < v.halfL + 2.4 && lat < v.halfW + w.radius + 0.38) {
          targetSpeed = 0;
          break;
        }
      }

      const rate = targetSpeed < v.curSpeed ? 14 : 4.5;
      v.curSpeed += (targetSpeed - v.curSpeed) * (1 - Math.exp(-rate * step));

      const previousZ = v.z;
      v.z += v.curSpeed * v.dir * step;
      if (v.z > v.zMax) v.z = v.zMin;
      if (v.z < v.zMin) v.z = v.zMax;
      const baseX = isSingel ? singelEastX(v.z) : spuiCenterX(v.z);
      const vx = baseX + v.lateralOffset;
      v.x = vx;
      v.yaw = fwdAngle;
      v.group.position.set(vx, this.street.height(vx, v.z) - 0.045, v.z);
      v.group.rotation.y = fwdAngle;
      if (v.roll) {
        const front = this.street.height(vx + 0.89 * fwdX, v.z + 0.89 * fwdZ);
        const rear = this.street.height(vx - 0.89 * fwdX, v.z - 0.89 * fwdZ);
        v.group.position.y = (front + rear) / 2 - 0.051;
        v.group.rotation.set(-Math.atan2(front - rear, 1.78), fwdAngle, 0, 'YXZ');
        if (Math.abs(v.z - previousZ) < 1) v.roll(((v.z - previousZ) * v.dir) / Math.abs(fwdZ));
      }
      const vis = !aerialHide && (!cameraPos || Math.hypot(vx - cameraPos.x, v.z - cameraPos.z) < 105);
      v.group.visible = vis;
      if (vis) v.rider?.update(step, 'seated');
    }

    // 2. Update NPC walkers: proactive avoidance (NPC, player, static props/buildings, vehicles)
    const walkerMoveSpeed = new Float32Array(this.walkers.length);
    const walkerBlocked = new Uint8Array(this.walkers.length);

    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if(reacting(w.group)){walkerBlocked[i]=1;continue;}
      w.pause = Math.max(0, w.pause - step);
      const isSingel = w.lane === 'singel_east';
      const yaw = isSingel ? CANAL_YAW : SPUI_YAW;
      const fwdAngle = yaw + (w.dir === 1 ? 0 : Math.PI);
      const fwdX = Math.sin(fwdAngle);
      const fwdZ = Math.cos(fwdAngle);
      const sideX = fwdZ;
      const sideZ = -fwdX;
      const sideSign = sideX >= 0 ? 1 : -1;

      let blocked = false;
      let yieldFactor = 1.0;
      let targetDodge = 0;

      // Avoid player
      if (playerPos) {
        const dx = playerPos.x - w.x;
        const dz = playerPos.z - w.z;
        const d = Math.hypot(dx, dz);
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = dx * sideX + dz * sideZ;
        if (ahead > -0.15 && ahead < 2.1 && Math.abs(lat) < 1.0) {
          const dodgeDir = lat >= 0 ? -sideSign : sideSign;
          targetDodge += dodgeDir * 0.75 * ((2.1 - Math.max(0, ahead)) / 2.1);
        }
        if (d < 1.15 && ahead > -0.15) blocked = true;
      }

      // Avoid other NPC walkers (keep-right convention for head-on passes)
      for (let j = 0; j < this.walkers.length; j++) {
        if (i === j) continue;
        const other = this.walkers[j];
        const dx = other.x - w.x;
        const dz = other.z - w.z;
        if (Math.abs(dz) > 2.8 || Math.abs(dx) > 2.8) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = dx * sideX + dz * sideZ;
        if (ahead > -0.25 && ahead < 2.5 && Math.abs(lat) < 0.95) {
          const prox = (2.5 - Math.max(0, ahead)) / 2.5;
          const dodgeDir = Math.abs(lat) < 0.18 ? sideSign : lat > 0 ? -sideSign : sideSign;
          targetDodge += dodgeDir * 0.72 * prox;
          if (ahead > 0.02 && ahead < 0.78 && Math.abs(lat) < 0.56) {
            yieldFactor = Math.min(yieldFactor, 0.2);
          }
        }
      }

      // Avoid static streetscape props (trees, benches, lanterns, planters, parked bikes)
      for (let k = 0; k < this.staticObstacles.length; k++) {
        const obs = this.staticObstacles[k];
        const dx = obs.x - w.x;
        const dz = obs.z - w.z;
        if (Math.abs(dz) > 2.6 || Math.abs(dx) > 2.6) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = dx * sideX + dz * sideZ;
        const clearLat = obs.r + w.radius + 0.2;
        if (ahead > -0.2 && ahead < 2.1 && Math.abs(lat) < clearLat) {
          const dodgeDir = lat >= 0 ? -sideSign : sideSign;
          targetDodge += dodgeDir * (clearLat - Math.abs(lat) + 0.22);
        }
      }

      // Yield to nearby vehicles
      for (const v of this.vehicles) {
        const dx = v.x - w.x;
        const dz = v.z - w.z;
        if (Math.abs(dz) > v.halfL + 2.8 || Math.abs(dx) > v.halfW + 2.8) continue;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(dx * sideX + dz * sideZ);
        if (ahead > -0.3 && ahead < v.halfL + 1.4 && lat < v.halfW + 0.65) {
          blocked = true;
          break;
        }
      }

      targetDodge = THREE.MathUtils.clamp(targetDodge, -1.05, 1.05);
      const nextDodge = w.dodgeOff + (targetDodge - w.dodgeOff) * (1 - Math.exp(-5.5 * step));

      const baseSpeed = blocked
        ? 0
        : w.speed * yieldFactor * THREE.MathUtils.smoothstep(Math.sin(0.38 * nowSec + w.phase), -0.99, -0.86);
      const nextZ = !w.pause && !blocked ? w.z + baseSpeed * w.dir * step : w.z;
      const candBaseX = isSingel ? singelEastX(nextZ) : spuiCenterX(nextZ);
      const candX = candBaseX + w.lateralOffset + nextDodge;

      if (!this.isStaticBlocked(candX, nextZ, w.radius)) {
        w.z = nextZ;
        w.dodgeOff = nextDodge;
        w.x = candX;
        w.stuckTime = 0;
      } else {
        // Fallback 1: move forward without changing lateral offset
        const straightX = candBaseX + w.lateralOffset + w.dodgeOff;
        if (!this.isStaticBlocked(straightX, nextZ, w.radius)) {
          w.z = nextZ;
          w.x = straightX;
          w.stuckTime = 0;
        } else {
          // Fallback 2: sidestep in place
          const curBaseX = isSingel ? singelEastX(w.z) : spuiCenterX(w.z);
          const sideOnlyX = curBaseX + w.lateralOffset + nextDodge;
          if (!this.isStaticBlocked(sideOnlyX, w.z, w.radius)) {
            w.dodgeOff = nextDodge;
            w.x = sideOnlyX;
          }
          blocked = true;
          w.stuckTime += step;
          if (w.stuckTime > 1.2) {
            w.dir = w.dir === 1 ? -1 : 1;
            w.pause = 0.65;
            w.stuckTime = 0;
          }
        }
      }

      if (w.z > w.zMax || w.z < w.zMin) {
        w.z = THREE.MathUtils.clamp(w.z, w.zMin, w.zMax);
        w.dir = w.dir === 1 ? -1 : 1;
        w.pause = 0.95;
        w.x = (isSingel ? singelEastX(w.z) : spuiCenterX(w.z)) + w.lateralOffset + w.dodgeOff;
      }

      walkerMoveSpeed[i] = blocked ? 0 : baseSpeed;
      walkerBlocked[i] = blocked ? 1 : 0;
    }

    // 3. Hard pairwise & OBB separation passes so NPCs never clip through each other, vehicles, or props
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

          const ax = a.x - nx * push;
          const az = THREE.MathUtils.clamp(a.z - nz * push, a.zMin, a.zMax);
          if (!this.isStaticBlocked(ax, az, a.radius)) {
            a.z = az;
            const baseA = a.lane === 'singel_east' ? singelEastX(a.z) : spuiCenterX(a.z);
            a.dodgeOff = THREE.MathUtils.clamp(ax - baseA - a.lateralOffset, -1.25, 1.25);
            a.x = baseA + a.lateralOffset + a.dodgeOff;
          }

          const bx = b.x + nx * push;
          const bz = THREE.MathUtils.clamp(b.z + nz * push, b.zMin, b.zMax);
          if (!this.isStaticBlocked(bx, bz, b.radius)) {
            b.z = bz;
            const baseB = b.lane === 'singel_east' ? singelEastX(b.z) : spuiCenterX(b.z);
            b.dodgeOff = THREE.MathUtils.clamp(bx - baseB - b.lateralOffset, -1.25, 1.25);
            b.x = baseB + b.lateralOffset + b.dodgeOff;
          }
        }
      }

      // NPC-vs-vehicle OBB pushout & NPC-vs-static-prop circle pushout
      for (const w of this.walkers) {
        const isSingel = w.lane === 'singel_east';
        for (const vc of vehicleColliders) {
          const res = resolveCircleVsObb(w.x, w.z, w.radius, vc);
          if (res.hit && !this.isStaticBlocked(res.x, res.z, w.radius)) {
            w.z = THREE.MathUtils.clamp(res.z, w.zMin, w.zMax);
            const base = isSingel ? singelEastX(w.z) : spuiCenterX(w.z);
            w.dodgeOff = THREE.MathUtils.clamp(res.x - base - w.lateralOffset, -1.35, 1.35);
            w.x = base + w.lateralOffset + w.dodgeOff;
          }
        }
        for (const obs of this.staticObstacles) {
          const res = resolveCircleVsCircle(w.x, w.z, w.radius, obs.x, obs.z, obs.r);
          if (res.hit && !(this.isWorldBlocked && this.isWorldBlocked(res.x, res.z, w.radius))) {
            w.z = THREE.MathUtils.clamp(res.z, w.zMin, w.zMax);
            const base = isSingel ? singelEastX(w.z) : spuiCenterX(w.z);
            w.dodgeOff = THREE.MathUtils.clamp(res.x - base - w.lateralOffset, -1.35, 1.35);
            w.x = base + w.lateralOffset + w.dodgeOff;
          }
        }
      }
    }

    // 4. Commit final walker transforms & animations
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      const yaw = w.lane === 'singel_east' ? CANAL_YAW : SPUI_YAW;
      w.group.position.set(w.x, this.street.height(w.x, w.z), w.z);
      const turn = THREE.MathUtils.smoothstep(w.pause, 0.08, 0.88);
      w.group.rotation.y = yaw + Math.PI * (w.dir === 1 ? turn : 1 - turn);
      const vis = !aerialHide && (!cameraPos || Math.hypot(w.x - cameraPos.x, w.z - cameraPos.z) < 92);
      w.group.visible = vis;
      const spd = walkerMoveSpeed[i];
      if (vis&&!respond(w.group,w.human,step,w.group.rotation.y)) w.human?.update(step, w.pause || walkerBlocked[i] || spd < 0.08 ? 'idle' : 'walk', spd);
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
