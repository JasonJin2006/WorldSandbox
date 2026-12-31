/**
 * Dynamic entity collision system for WorldSandbox.
 * Handles smooth circle-vs-circle (person vs person) and circle-vs-OBB (person vs vehicle)
 * resolution with vertical jump clearance.
 */

export interface PersonCollider {
  kind: 'person';
  x: number;
  z: number;
  radius: number;
  height?: number;
}

export interface VehicleCollider {
  kind: 'vehicle';
  x: number;
  z: number;
  /** Three.js Y-axis rotation where local +Z is forward: (sin(yaw), cos(yaw)). */
  yaw: number;
  /** Half-width along local X axis (meters). */
  halfW: number;
  /** Half-length along local Z axis (meters). */
  halfL: number;
  /** Approximate vehicle height (meters) for jump clearance. */
  height: number;
}

export type DynamicCollider = PersonCollider | VehicleCollider;

export interface CollisionResolution {
  x: number;
  z: number;
  collided: boolean;
  hitKind: 'none' | 'person' | 'vehicle';
}

export function resolveCircleVsCircle(
  px: number,
  pz: number,
  pr: number,
  cx: number,
  cz: number,
  cr: number
): { x: number; z: number; hit: boolean } {
  const dx = px - cx;
  const dz = pz - cz;
  const minDist = pr + cr;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return { x: px, z: pz, hit: false };
  }
  const dist = Math.sqrt(distSq);
  if (dist < 1e-4) {
    return { x: cx + minDist, z: cz, hit: true };
  }
  const scale = minDist / dist;
  return { x: cx + dx * scale, z: cz + dz * scale, hit: true };
}

export function resolveCircleVsObb(
  px: number,
  pz: number,
  pr: number,
  v: VehicleCollider
): { x: number; z: number; hit: boolean } {
  // Local +Z = (sin(yaw), cos(yaw)), local +X = (cos(yaw), -sin(yaw))
  const sinY = Math.sin(v.yaw);
  const cosY = Math.cos(v.yaw);
  const dx = px - v.x;
  const dz = pz - v.z;

  const lx = dx * cosY - dz * sinY;
  const lz = dx * sinY + dz * cosY;

  const clx = Math.max(-v.halfW, Math.min(v.halfW, lx));
  const clz = Math.max(-v.halfL, Math.min(v.halfL, lz));
  const dlx = lx - clx;
  const dlz = lz - clz;
  const distSq = dlx * dlx + dlz * dlz;

  if (distSq >= pr * pr) {
    return { x: px, z: pz, hit: false };
  }

  let nlx = lx;
  let nlz = lz;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = pr - dist;
    nlx = lx + (dlx / dist) * push;
    nlz = lz + (dlz / dist) * push;
  } else {
    // Circle center is inside the OBB: push out along the shortest axis
    const penX = v.halfW - Math.abs(lx);
    const penZ = v.halfL - Math.abs(lz);
    if (penX < penZ) {
      nlx = (lx >= 0 ? 1 : -1) * (v.halfW + pr);
    } else {
      nlz = (lz >= 0 ? 1 : -1) * (v.halfL + pr);
    }
  }

  // Transform back to world space
  const wx = v.x + nlx * cosY + nlz * sinY;
  const wz = v.z - nlx * sinY + nlz * cosY;
  return { x: wx, z: wz, hit: true };
}

/**
 * Resolve player circle against all dynamic person and vehicle colliders.
 * Runs 2 relaxation passes for stability when squeezed between multiple entities.
 */
export function resolveDynamicCollisions(
  x: number,
  z: number,
  playerRadius: number,
  colliders: readonly DynamicCollider[],
  playerJumpY = 0
): CollisionResolution {
  let curX = x;
  let curZ = z;
  let collided = false;
  let hitKind: 'none' | 'person' | 'vehicle' = 'none';

  for (let pass = 0; pass < 2; pass++) {
    let passHit = false;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.kind === 'person') {
        const h = c.height ?? 1.75;
        if (playerJumpY >= h - 0.1) continue;
        const res = resolveCircleVsCircle(curX, curZ, playerRadius, c.x, c.z, c.radius);
        if (res.hit) {
          curX = res.x;
          curZ = res.z;
          collided = true;
          passHit = true;
          if (hitKind === 'none') hitKind = 'person';
        }
      } else {
        if (playerJumpY >= c.height - 0.12) continue;
        const res = resolveCircleVsObb(curX, curZ, playerRadius, c);
        if (res.hit) {
          curX = res.x;
          curZ = res.z;
          collided = true;
          passHit = true;
          hitKind = 'vehicle';
        }
      }
    }
    if (!passHit) break;
  }

  return { x: curX, z: curZ, collided, hitKind };
}
