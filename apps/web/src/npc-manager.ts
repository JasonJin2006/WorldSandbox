import * as THREE from 'three';
import {
  evaluateResidentState,
  getResidentsByRegion,
  type NpcCommitmentRecord,
  type ResidentProfile,
  type ResidentRuntimeState,
} from '@worldsandbox/world-schema';
import { createRealisticHuman, type RealisticHuman } from './human-rig';
import type { Interactions } from './interactions';
import type { DynamicCollider } from './collision';

export interface NpcResidentView {
  profile: ResidentProfile;
  runtime: ResidentRuntimeState;
  relationLabel: string;
  impressionSummary: string;
  notableMemories: string[];
  ownCommitments: NpcCommitmentRecord[];
  busySlotKeys: string[];
}

interface ResidentActor {
  profile: ResidentProfile;
  runtime: ResidentRuntimeState;
  group: THREE.Group;
  humanGroup: THREE.Group;
  human?: RealisticHuman;
  x: number;
  z: number;
  yaw: number;
  wanderPhase: number;
  spawned: boolean;
  loading: boolean;
  tagEl: HTMLDivElement;
  bubbleText: string;
  bubbleUntil: number;
  talking: boolean;
}

const SPAWN_RADIUS_M = 135;
const UNLOAD_RADIUS_M = 165;

function lerpAngleShortest(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * Manages AI Residents in the active region (design/NPC.md):
 * - Distant residents remain logical (analytical schedule evaluation);
 *   nearby residents lazily instantiate 3D RealisticHuman actors and unload when far.
 * - Stable deterministic resident IDs persist across unload/reload and region switches.
 * - Visually distinguished from real players via a crisp "居民" tag badge.
 */
export class NpcManager {
  private readonly parentGroup = new THREE.Group();
  private actors = new Map<string, ResidentActor>();
  private registeredInteractionIds = new Set<string>();
  private currentRegionId = '';
  private charScale = 1;
  private projVec = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly labelsLayer: HTMLElement,
    private readonly interactions: Interactions,
    private readonly getGroundHeight: (x: number, z: number) => number,
    private readonly onOpenConversation: (resident: ResidentProfile) => void,
  ) {
    this.parentGroup.name = 'npc-residents-root';
    scene.add(this.parentGroup);
  }

  setRegion(regionId: string, charScale: number, nowMs = Date.now()) {
    this.charScale = charScale;
    if (this.currentRegionId === regionId && this.actors.size > 0) {
      this.actors.forEach((a) => a.group.scale.setScalar(charScale));
      return;
    }
    this.clearRegion();
    this.currentRegionId = regionId;
    const profiles = getResidentsByRegion(regionId);

    profiles.forEach((profile, idx) => {
      const runtime = evaluateResidentState(profile, nowMs);
      const group = new THREE.Group();
      group.scale.setScalar(charScale);
      const y = this.getGroundHeight(runtime.x, runtime.z);
      group.position.set(runtime.x, y, runtime.z);
      group.rotation.y = runtime.yaw;
      group.visible = false;

      const humanGroup = new THREE.Group();
      group.add(humanGroup);
      this.parentGroup.add(group);

      const tagEl = document.createElement('div');
      tagEl.className = 'npc-label';
      tagEl.style.display = 'none';
      tagEl.innerHTML =
        `<div class="npc-bubble" hidden></div>` +
        `<div class="npc-tag"><span class="npc-badge">居民</span><span class="npc-name"></span><span class="npc-role"></span></div>`;
      tagEl.querySelector('.npc-name')!.textContent = profile.name;
      tagEl.querySelector('.npc-role')!.textContent = profile.role;
      this.labelsLayer.appendChild(tagEl);

      const actor: ResidentActor = {
        profile,
        runtime,
        group,
        humanGroup,
        x: runtime.x,
        z: runtime.z,
        yaw: runtime.yaw,
        wanderPhase: idx * 2.1 + 0.4,
        spawned: false,
        loading: false,
        tagEl,
        bubbleText: '',
        bubbleUntil: 0,
        talking: false,
      };
      this.actors.set(profile.id, actor);

      const interactionId = `npc:${profile.id}`;
      if (!this.registeredInteractionIds.has(interactionId)) {
        this.registeredInteractionIds.add(interactionId);
        this.interactions.register({
          id: interactionId,
          region: profile.regionId,
          get x() {
            return thisActorPos().x;
          },
          get z() {
            return thisActorPos().z;
          },
          radius: 4.2,
          label: `与 ${profile.name}（居民）交谈`,
          enabled: () => {
            const cur = this.actors.get(profile.id);
            return this.currentRegionId === profile.regionId && Boolean(cur?.spawned);
          },
          run: () => this.onOpenConversation(profile),
        });
      }
      const thisActorPos = () => {
        const cur = this.actors.get(profile.id);
        return cur ? { x: cur.x, z: cur.z } : { x: runtime.x, z: runtime.z };
      };
    });
  }

  clearRegion() {
    this.actors.forEach((actor) => {
      this.parentGroup.remove(actor.group);
      actor.tagEl.remove();
    });
    this.actors.clear();
    this.currentRegionId = '';
  }

  setCharacterScale(scale: number) {
    this.charScale = scale;
    this.actors.forEach((a) => a.group.scale.setScalar(scale));
  }

  setActiveConversation(residentId: string | null) {
    this.actors.forEach((a, id) => {
      a.talking = id === residentId;
    });
  }

  say(residentId: string, text: string, durationMs = 5200) {
    const actor = this.actors.get(residentId);
    if (!actor) return;
    actor.bubbleText = text.length > 52 ? text.slice(0, 52) + '…' : text;
    actor.bubbleUntil = performance.now() + durationMs;
  }

  getResidentPosition(residentId: string): { x: number; z: number } | null {
    const actor = this.actors.get(residentId);
    if (!actor) return null;
    return { x: actor.x, z: actor.z };
  }

  getDynamicColliders(): DynamicCollider[] {
    const out: DynamicCollider[] = [];
    this.actors.forEach((actor) => {
      if (!actor.spawned) return;
      out.push({ kind: 'person', x: actor.x, z: actor.z, radius: 0.42 });
    });
    return out;
  }

  private ensureActorLoaded(actor: ResidentActor) {
    if (actor.spawned || actor.loading) return;
    actor.loading = true;
    const p = actor.profile;
    void createRealisticHuman(
      p.avatarVariant,
      {
        tint: p.avatarTint,
        bottomTint: p.bottomTint,
        skinTone: p.skinTone,
        hairColor: p.hairColor,
      },
      actor.wanderPhase,
    ).then((human) => {
      actor.loading = false;
      if (!this.actors.has(p.id)) return;
      actor.human = human;
      actor.humanGroup.clear();
      actor.humanGroup.add(human.group);
      actor.spawned = true;
      actor.group.visible = true;
    });
  }

  private unloadActorMesh(actor: ResidentActor) {
    if (!actor.spawned) return;
    actor.humanGroup.clear();
    actor.human = undefined;
    actor.spawned = false;
    actor.group.visible = false;
    actor.tagEl.style.display = 'none';
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    camera: THREE.Camera,
    viewportW: number,
    viewportH: number,
    nowMs = Date.now(),
  ) {
    const perfNow = performance.now();
    const clampedDt = Math.min(dt, 0.08);

    this.actors.forEach((actor) => {
      // Analytical schedule evaluation (no offline tick accumulation)
      const runtime = evaluateResidentState(actor.profile, nowMs);
      actor.runtime = runtime;

      const distToPlayer = Math.hypot(runtime.x - playerX, runtime.z - playerZ);
      if (!actor.spawned && distToPlayer <= SPAWN_RADIUS_M) {
        this.ensureActorLoaded(actor);
      } else if (actor.spawned && distToPlayer >= UNLOAD_RADIUS_M && !actor.talking) {
        this.unloadActorMesh(actor);
        return;
      }

      if (!actor.spawned) {
        actor.tagEl.style.display = 'none';
        return;
      }

      // Compute target position: gentle patrol unless conversing
      let targetX = runtime.x;
      let targetZ = runtime.z;
      let moveSpeed = 0;

      if (!actor.talking && runtime.wanderRadius > 0.2) {
        actor.wanderPhase += clampedDt * (runtime.busy ? 0.55 : 0.24);
        targetX = runtime.x + Math.cos(actor.wanderPhase) * runtime.wanderRadius;
        targetZ = runtime.z + Math.sin(actor.wanderPhase * 0.85) * runtime.wanderRadius * 0.65;
      }

      const dx = targetX - actor.x;
      const dz = targetZ - actor.z;
      const distToTarget = Math.hypot(dx, dz);

      if (actor.talking) {
        // Face the player smoothly during conversation
        const faceYaw = Math.atan2(playerX - actor.x, playerZ - actor.z);
        actor.yaw = lerpAngleShortest(actor.yaw, faceYaw, Math.min(1, clampedDt * 8));
        moveSpeed = 0;
      } else if (distToTarget > 0.08) {
        const speed = runtime.busy ? 1.55 : 0.85;
        const step = Math.min(distToTarget, speed * clampedDt);
        actor.x += (dx / distToTarget) * step;
        actor.z += (dz / distToTarget) * step;
        const walkYaw = Math.atan2(dx, dz);
        actor.yaw = lerpAngleShortest(actor.yaw, walkYaw, Math.min(1, clampedDt * 7));
        moveSpeed = step / Math.max(clampedDt, 0.001);
      } else {
        actor.yaw = lerpAngleShortest(actor.yaw, runtime.yaw, Math.min(1, clampedDt * 4));
      }

      const y = this.getGroundHeight(actor.x, actor.z);
      actor.group.position.set(actor.x, y, actor.z);
      actor.group.rotation.y = actor.yaw;

      if (actor.human) {
        actor.human.update(clampedDt, moveSpeed > 0.12 ? 'walk' : 'idle', moveSpeed);
      }

      // Project floating resident tag & optional speech bubble
      const showBubble = Boolean(actor.bubbleText && perfNow < actor.bubbleUntil);
      const maxTagDist = showBubble ? 38 : 26;
      if (distToPlayer > maxTagDist) {
        actor.tagEl.style.display = 'none';
        return;
      }

      this.projVec.set(actor.x, y + 2.08 * this.charScale, actor.z);
      this.projVec.project(camera);
      if (this.projVec.z > 1) {
        actor.tagEl.style.display = 'none';
        return;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * viewportW;
      const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH;
      actor.tagEl.style.display = 'flex';
      actor.tagEl.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;

      const bubbleEl = actor.tagEl.querySelector('.npc-bubble') as HTMLElement;
      if (showBubble) {
        bubbleEl.hidden = false;
        bubbleEl.textContent = actor.bubbleText;
      } else {
        bubbleEl.hidden = true;
      }
    });
  }
}
