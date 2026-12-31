import {poseHands,practicePose} from './hand-actions';
import * as THREE from 'three';
import { clampHeightScale, haversineMeters, type EntitySnapshot } from '@worldsandbox/world-schema';
import type { DynamicCollider } from './collision';
import { showTea } from './regions/mongkok-tea';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from './human-rig';
import { MULTIPLAYER_RENDER_CONFIG } from './config';

export interface RemoteAvatarEntry {
  playerId: string;
  group: THREE.Group;
  humanGroup: THREE.Group;
  markerMesh: THREE.Mesh;
  human?: RealisticHuman;
  appearanceKey: string;
  buildSeq: number;
  target: THREE.Vector3;
  targetYaw: number;
  snap: EntitySnapshot;
  geoDistM: number;
  lodTier: 'full' | 'medium' | 'marker' | 'culled';
  initializedPos: boolean;
}

const FALLBACK_COLORS = ['#b85c43', '#3b658f', '#4b7a62', '#a8834d', '#8c4b52', '#5f6f8a'];
const sharedMarkerGeo = new THREE.CapsuleGeometry(0.32, 1.05, 4, 8);
sharedMarkerGeo.translate(0, 0.9, 0);

function lerpAngleShortest(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * Manages all remote player avatars keyed by stable playerId:
 * - Projects authoritative WGS-84 coordinates into the local floating-origin Three.js frame.
 * - Prevents cross-city false encounters via real geographic distance culling (>300m).
 * - Applies 3-tier distance LOD (<=30m full anim, 30-100m throttled anim, 100-300m marker).
 * - Smoothly interpolates position & shortest-angle yaw with teleport snapping (>25m).
 */
import { showUmbrella } from './umbrella';
import { remoteBike } from './campus-bike';
import { isGesture } from '@worldsandbox/world-schema';
export class RemotePlayersManager {
  worldNow=Date.now;
  riders=new Set<string>();
  private entries = new Map<string, RemoteAvatarEntry>();
  private frameCounter = 0;

  constructor(private readonly parentGroup: THREE.Group, private readonly height:(x:number,z:number)=>number = ()=>0) {}

  syncSnapshots(
    players: Map<string, EntitySnapshot>,
    selfPlayerId: string,
    toLocal: (lon: number, lat: number) => [number, number],
    charScale: number
  ) {
    const seen = new Set<string>();

    players.forEach((snap, playerId) => {
      if (playerId === selfPlayerId) return;
      seen.add(playerId);

      const [lx, lz] = toLocal(snap.lon, snap.lat);
      const ly = this.height(lx,lz);
      let entry = this.entries.get(playerId);

      if (!entry) {
        const idx = this.entries.size;
        const group = new THREE.Group();
        group.scale.setScalar(charScale);
        group.position.set(lx, ly, lz);
        group.rotation.y = snap.yaw;

        const humanGroup = new THREE.Group();
        group.add(humanGroup);

        const tint = snap.avatarTint || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
        const markerMat = new THREE.MeshLambertMaterial({ color: tint });
        const markerMesh = new THREE.Mesh(sharedMarkerGeo, markerMat);
        markerMesh.visible = false;
        group.add(markerMesh);

        this.parentGroup.add(group);

        entry = {
          playerId,
          group,
          humanGroup,
          markerMesh,
          appearanceKey: '',
          buildSeq: 0,
          target: new THREE.Vector3(lx, ly, lz),
          targetYaw: snap.yaw,
          snap,
          geoDistM: Infinity,
          lodTier: 'culled',
          initializedPos: true,
        };
        this.entries.set(playerId, entry);

      } else {
        entry.snap = snap;
        entry.target.set(lx, ly, lz);
        entry.targetYaw = snap.yaw;
      }

      // Origin rebases change group.scale; keep personal height on the child.
      entry.humanGroup.scale.setScalar(clampHeightScale(snap.heightScale));
      const variant = ALL_HUMAN_VARIANTS.find(v => v === snap.avatarVariant) ?? 'man_casual';
      const {avatarTint: tint, bottomTint, skinTone, hairColor, hairStyle, browStyle} = snap;
      const look = {tint, bottomTint, skinTone, hairColor, hairStyle, browStyle};
      const key = JSON.stringify([variant, look]);
      if (key === entry.appearanceKey) return;
      entry.appearanceKey = key;
      if (tint) (entry.markerMesh.material as THREE.MeshLambertMaterial).color.set(tint);
      const target = entry;
      const seq = ++target.buildSeq;
      void createRealisticHuman(variant, look, this.entries.size * .7).then(h => {
        if (this.entries.get(playerId) !== target || seq !== target.buildSeq) return;
        target.human = h;
        target.humanGroup.clear();
        target.humanGroup.add(h.group);
      });
    });

    for (const [playerId, entry] of this.entries) {
      if (!seen.has(playerId)) {
        this.parentGroup.remove(entry.group);
        (entry.markerMesh.material as THREE.Material).dispose();
        this.entries.delete(playerId);
      }
    }
  }

  /** Re-project all remote targets immediately after a floating-origin rebase or region handoff. */
  rebaseOrigin(toLocal: (lon: number, lat: number) => [number, number], charScale: number) {
    this.entries.forEach((entry) => {
      const [lx, lz] = toLocal(entry.snap.lon, entry.snap.lat);
      entry.group.scale.setScalar(charScale);
      entry.group.position.set(lx, this.height(lx,lz), lz);
      entry.target.set(lx, this.height(lx,lz), lz);
    });
  }

  setCharacterScale(scale: number) {
    this.entries.forEach((entry) => entry.group.scale.setScalar(scale));
  }

  update(
    dt: number,
    selfLon: number,
    selfLat: number,
    toLocal: (lon: number, lat: number) => [number, number]
  ) {
    this.frameCounter++;
    const k = Math.min(1, dt * 11);
    const { lodFullDistM, lodMediumDistM, lodCullDistM, teleportSnapDistM } = MULTIPLAYER_RENDER_CONFIG;

    this.entries.forEach((entry) => {
      if (!entry.snap.connected) {
        entry.lodTier = 'culled';
        entry.group.visible = false;
        return;
      }

      const geoDistM = haversineMeters(
        { lon: selfLon, lat: selfLat },
        { lon: entry.snap.lon, lat: entry.snap.lat }
      );
      entry.geoDistM = geoDistM;

      if (geoDistM > lodCullDistM) {
        entry.lodTier = 'culled';
        entry.group.visible = false;
        return;
      }

      // Refresh projected target from authoritative WGS-84
      const [lx, lz] = toLocal(entry.snap.lon, entry.snap.lat);
      entry.target.set(lx, this.height(lx,lz), lz);

      const moveDist = entry.group.position.distanceTo(entry.target);
      if (moveDist > teleportSnapDistM) {
        entry.group.position.copy(entry.target);
        entry.group.rotation.y = entry.targetYaw;
      } else {
        entry.group.position.lerp(entry.target, k);
        // Interpolate horizontally; sample the actual foot point, not a chord through the slope.
        const foot = entry.group.position;
        foot.y = this.height(foot.x, foot.z);
        entry.group.rotation.y = lerpAngleShortest(entry.group.rotation.y, entry.targetYaw, k);
      }

      entry.group.visible = true;
      const riding=this.riders.has(entry.playerId)&&entry.snap.regionId==='cn-bj-tsinghua';
      remoteBike(entry.group,riding&&geoDistM<=lodMediumDistM);
      showUmbrella(entry.human,!!entry.snap.umbrella&&!entry.snap.tea&&!riding&&geoDistM<=lodMediumDistM);
      entry.humanGroup.position.z=riding?-.23:0;
      const clock=this.worldNow();
      const action=!riding&&isGesture(entry.snap.gesture)&&clock<(entry.snap.gestureEnd??0)?entry.snap.gesture:undefined;
      const arms=practicePose(entry.snap,clock);
      const elapsed=action?(clock-(entry.snap.gestureAt??clock))/1000:undefined;
      const animPose = riding?'seated':action?action:entry.snap.pose === 'idle' && moveDist > .08 ? 'walk' : entry.snap.pose;
      if (geoDistM <= lodFullDistM) {
        entry.lodTier = 'full';
        entry.humanGroup.visible = true;
        entry.markerMesh.visible = false;
        entry.human?.update(dt, animPose, riding&&entry.snap.pose==='idle'?0:undefined,elapsed);
        poseHands(entry.human,arms);
        showTea(entry.human, !action&&!arms.guard&&!arms.push&&!!entry.snap.tea);
      } else if (geoDistM <= lodMediumDistM) {
        entry.lodTier = 'medium';
        entry.humanGroup.visible = true;
        entry.markerMesh.visible = false;
        if (this.frameCounter % 3 === 0) {
          entry.human?.update(dt * 3, animPose, riding&&entry.snap.pose==='idle'?0:undefined,elapsed);
          poseHands(entry.human,arms);
        showTea(entry.human, !action&&!arms.guard&&!arms.push&&!!entry.snap.tea);
        }
      } else {
        entry.lodTier = 'marker';
        entry.humanGroup.visible = false;
        entry.markerMesh.visible = true;
      }
    });
  }

  getVisibleEntries(): RemoteAvatarEntry[] {
    const out: RemoteAvatarEntry[] = [];
    this.entries.forEach((e) => {
      if (e.group.visible && e.lodTier !== 'culled') out.push(e);
    });
    return out;
  }

  getVisiblePositions(): THREE.Vector3[] {
    return this.getVisibleEntries().map((e) => e.group.position);
  }

  getColliders(charScale = 1): DynamicCollider[] {
    const out: DynamicCollider[] = [];
    const r = 0.38 * charScale;
    const h = 1.75 * charScale;
    this.entries.forEach((e) => {
      if (e.group.visible && e.lodTier !== 'culled') {
        out.push({
          kind: 'person',
          x: e.group.position.x,
          z: e.group.position.z,
          radius: r,
          height: h,
        });
      }
    });
    return out;
  }

  getTotalCount(): number {
    return this.entries.size;
  }

  getVisibleCount(): number {
    let n = 0;
    this.entries.forEach((e) => {
      if (e.group.visible) n++;
    });
    return n;
  }

  clear() {
    for (const entry of this.entries.values()) {
      this.parentGroup.remove(entry.group);
      (entry.markerMesh.material as THREE.Material).dispose();
    }
    this.entries.clear();
  }
}
