import type { MongKokStreet } from './mongkok-street';
import * as THREE from 'three';
import { Shapes } from './ams-shapes';

export interface HkRoad {
  width:number;
  ground:boolean;
  oneway:string|null;
  type: string;
  name: string;
  pts: [number, number][];
}

export interface HkStation {
  id: string;
  name: string;
  kind: 'station' | 'entrance';
  x: number;
  z: number;
}

export type BuildingBox = [number, number, number, number, number]; // minX, maxX, minZ, maxZ, height

function hkStreetLamp(s: Shapes) {
  const pole = '#6a737b';
  // Tapered grey steel pole + base collar
  s.bar(pole, [0, 0, 0], [0, 0.75, 0], 0.12);
  s.bar(pole, [0, 0.7, 0], [0, 6.2, 0], 0.075);
  // Curved outreach arm pointing toward road (+X)
  s.bar(pole, [0, 6.1, 0], [0.95, 6.55, 0], 0.055);
  s.bar(pole, [0.95, 6.55, 0], [1.75, 6.58, 0], 0.045);
  // Luminaire housing + warm glowing underside
  s.box('#4d555c', 1.85, 6.62, 0, 0.56, 0.12, 0.28);
  s.box('#ffe5a3', 1.85, 6.54, 0, 0.44, 0.06, 0.20);
}

function hkTrafficSignal(s: Shapes) {
  const pole = '#464b50';
  s.bar(pole, [0, 0, 0], [0, 4.4, 0], 0.09);
  // Iconic HK black/yellow striped signal head
  s.box('#282b2e', 0, 3.65, 0.16, 0.34, 0.92, 0.24);
  s.box('#f2c94c', 0, 4.14, 0.16, 0.38, 0.08, 0.26);
  s.box('#f2c94c', 0, 3.16, 0.16, 0.38, 0.08, 0.26);
  // Red / Amber / Green lenses
  s.box('#e0463c', 0, 3.92, 0.29, 0.16, 0.16, 0.04);
  s.box('#f2b63d', 0, 3.65, 0.29, 0.16, 0.16, 0.04);
  s.box('#3ac47d', 0, 3.38, 0.29, 0.16, 0.16, 0.04);
  // Pedestrian push-button yellow box
  s.box('#ebb936', 0, 1.32, 0.12, 0.18, 0.26, 0.14);
}

function hkGuardrail(s: Shapes, length: number) {
  const rail = '#d8dce0';
  s.box(rail, 0, 0.95, 0, 0.06, 0.06, length);
  s.box(rail, 0, 0.52, 0, 0.05, 0.05, length);
  const posts = Math.max(2, Math.round(length / 1.8) + 1);
  for (let i = 0; i < posts; i++) {
    const z = -length * 0.5 + (i / (posts - 1)) * length;
    s.box('#aeb4ba', 0, 0.5, z, 0.07, 1.0, 0.07);
  }
}

function hkLitterBin(s: Shapes) {
  // Iconic Hong Kong orange street bin
  s.cyl('#d96226',0,.49,0,.245,.208,.82,10);
  s.cyl('#f79840',0,.86,0,.25,.25,.055,10);
  s.box('#29282a',0,.70,.224,.22,.13,.035);
  s.cyl('#32363a',0,.955,0,.19,.255,.125,10);
  s.cyl('#222528',0,.055,0,.21,.225,.11,10);
}

function mtrEntranceKiosk(s: Shapes) {
  // Iconic HK MTR entrance canopy: dark steel frame + glass roof + crimson MTR fascia band
  s.box('#c4bfb6', 0, 0.12, 0, 6.2, 0.24, 4.2);
  // 4 corner steel pillars
  for (const sx of [-2.7, 2.7]) {
    for (const sz of [-1.7, 1.7]) {
      s.box('#3b4148', sx, 1.9, sz, 0.24, 3.4, 0.24);
    }
  }
  // Sloped glass/steel canopy roof + iconic MTR crimson red header fascia
  s.box('#495561', 0, 3.72, 0, 6.6, 0.26, 4.6);
  s.box('#b8292f', 0, 3.45, 2.32, 6.6, 0.48, 0.10);
  s.box('#b8292f', 0, 3.45, -2.32, 6.6, 0.48, 0.10);
  s.box('#f2ece1', 0, 3.45, 2.38, 2.4, 0.22, 0.04);
  // Dark stairwell entrance portal
  s.box('#252a30', 0, 1.35, -0.4, 4.4, 2.3, 2.4);
  // Side glass balustrades
  s.box('#55758a', -2.7, 0.95, 0, 0.08, 1.3, 3.2);
  s.box('#55758a', 2.7, 0.95, 0, 0.08, 1.3, 3.2);
}

export function buildMongKokStreetscape(
  roads: HkRoad[],
  stations: HkStation[],
  street: MongKokStreet,
  lampMaterial?: THREE.MeshBasicMaterial,
): THREE.Group {
  const group = new THREE.Group();
  const s = new Shapes();

  let seed = 4096;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const bulbs: THREE.Matrix4[] = [];
  const placedLamps: [number, number][] = [];
  const placedSignals: [number, number][] = [];
  const treeSpots: [number, number, number][] = [];

  const tooClose = (arr: [number, number][], x: number, z: number, minD: number) => {
    const m2 = minD * minD;
    for (let i = 0; i < arr.length; i++) {
      const dx = arr[i][0] - x, dz = arr[i][1] - z;
      if (dx * dx + dz * dz < m2) return true;
    }
    return false;
  };

  for (const r of roads) {
    const isMaj = r.type === 'primary' || r.type === 'secondary';
    const isTert = r.type === 'tertiary';
    if (!isMaj && !isTert) continue;
    const halfW = r.width/2;

    for (let i = 1; i < r.pts.length; i++) {
      const [x1, z1] = r.pts[i - 1];
      const [x2, z2] = r.pts[i];
      if (Math.abs(x1) > 410 || Math.abs(z1) > 300 || Math.abs(x2) > 410 || Math.abs(z2) > 300) continue;
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;

      const dirX = dx / len, dirZ = dz / len;
      const nx = -dirZ, nz = dirX; // right-hand perpendicular
      const yaw = Math.atan2(dirX, dirZ);

      // Streetlamps & guardrails along sidewalks
      const lampStep = isMaj ? 28 : 36;
      const nSteps = Math.floor(len / lampStep);
      for (let k = 0; k <= nSteps; k++) {
        const dist = Math.min(len - 3, 6 + k * lampStep);
        if (dist < 2 || dist > len - 2) continue;
        const bx = x1 + dirX * dist;
        const bz = z1 + dirZ * dist;

        for (const side of [-1, 1]) {
          const lx = bx + nx * side * (halfW + 0.9);
          const lz = bz + nz * side * (halfW + 0.9);
          if (!street.canPlace(lx,lz,.4)) continue;

          if (!tooClose(placedLamps, lx, lz, 22)) {
            placedLamps.push([lx, lz]);
            // Arm points back toward road center
            const armYaw = Math.atan2(nz * side, -nx * side);
            s.at(lx, 0.14, lz, armYaw);
            hkStreetLamp(s);
            bulbs.push(new THREE.Matrix4().makeRotationY(armYaw).setPosition(
              lx + 1.85*Math.cos(armYaw),6.66,lz - 1.85*Math.sin(armYaw)));

            if (rand() < 0.35) {
              const binX = lx + dirX * 1.4;
              const binZ = lz + dirZ * 1.4;
              if (street.canPlace(binX,binZ,.45)) {
                s.at(binX, 0.14, binZ, yaw);
                hkLitterBin(s);
              }
            }
          }

          // Urban street trees spaced along wider avenues
          if (isMaj && treeSpots.length < 185) {
            const tx = bx + nx * side * (halfW + 2.1) + dirX * 8;
            const tz = bz + nz * side * (halfW + 2.1) + dirZ * 8;
            if (
              Math.abs(tx) < 405 && Math.abs(tz) < 295 &&
              street.canPlace(tx,tz,1.05) &&
              !treeSpots.some(([ex, ez]) => (ex - tx) ** 2 + (ez - tz) ** 2 < 220)
            ) {
              treeSpots.push([tx, tz, 0.85 + rand() * 0.42]);
            }
          }
        }
      }

      // Pedestrian guardrails along major road mid-segments
      if (isMaj && len >= 22) {
        const midX = (x1 + x2) * 0.5;
        const midZ = (z1 + z2) * 0.5;
        const railLen = Math.min(12, len * 0.38);
        for (const side of [-1, 1]) {
          const rx = midX + nx * side * (halfW + 0.35);
          const rz = midZ + nz * side * (halfW + 0.35);
          if (Array.from({length:13},(_,j)=>(j/12-.5)*railLen).every(d=>street.canPlace(rx+dirX*d,rz+dirZ*d,.22))) {
            s.at(rx, 0.14, rz, yaw);
            hkGuardrail(s, railLen);
          }
        }
      }

      // Traffic signal poles at primary/secondary segment junctions
      if (isMaj && !tooClose(placedSignals, x1, z1, 48)) {
        const sx = x1 + nx * (halfW + 0.8);
        const sz = z1 + nz * (halfW + 0.8);
        if (street.canPlace(sx,sz,.35)) {
          placedSignals.push([x1, z1]);
          s.at(sx, 0.14, sz, yaw);
          hkTrafficSignal(s);
        }
      }
    }
  }

  // MTR Entrance Kiosks at fast-travel stops
  for (const st of stations) {
    // Keep the actual fast-travel landing clear of the kiosk.
    const x=st.x+5;
    if(!street.canPlace(x,st.z,3.8))continue;
    s.at(x,.145,st.z,.25);
    mtrEntranceKiosk(s);
  }

  group.add(s.mesh(true));
  if(lampMaterial && bulbs.length) {
    const lamps=new THREE.InstancedMesh(new THREE.BoxGeometry(.49,.08,.23),lampMaterial,bulbs.length);
    bulbs.forEach((matrix,i)=>lamps.setMatrixAt(i,matrix));
    group.add(lamps);
  }

  // Instanced Hong Kong urban trees (banyan/bauhinia faceted low-poly style matching Amsterdam/Tsinghua)
  if (treeSpots.length > 0) {
    const tmp = new THREE.Object3D();
    const planters = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.7, 0.48, 1.7),
      new THREE.MeshLambertMaterial({ color: '#aba396' }),
      treeSpots.length,
    );
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.28, 3.6, 6),
      new THREE.MeshLambertMaterial({ color: '#6b4f3e' }),
      treeSpots.length,
    );
    const crowns = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(2.35, 0),
      new THREE.MeshLambertMaterial(),
      treeSpots.length,
    );
    const leafPal = ['#4f7d4a', '#638f47', '#7aa14d', '#548556', '#729448'];

    treeSpots.forEach(([x, z, sc], idx) => {
      tmp.position.set(x, 0.34, z);
      tmp.scale.set(1, 1, 1);
      tmp.rotation.set(0, 0, 0);
      tmp.updateMatrix();
      planters.setMatrixAt(idx, tmp.matrix);

      tmp.position.set(x, 0.55 + 1.75 * sc, z);
      tmp.scale.set(sc, sc, sc);
      tmp.rotation.y = rand() * Math.PI * 2;
      tmp.updateMatrix();
      trunks.setMatrixAt(idx, tmp.matrix);

      tmp.position.set(x, 0.55 + 4.25 * sc, z);
      tmp.scale.set(sc * 1.15, sc * 0.92, sc * 1.15);
      tmp.updateMatrix();
      crowns.setMatrixAt(idx, tmp.matrix);
      crowns.setColorAt(idx, new THREE.Color(leafPal[idx % leafPal.length]));
    });

    planters.receiveShadow = true;
    trunks.castShadow = true;
    crowns.castShadow = true;
    crowns.receiveShadow = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    group.add(planters, trunks, crowns);
  }

  return group;
}
