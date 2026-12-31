import * as THREE from 'three';
import { attachHair, hairFit } from './hair-fit';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export type HumanVariant =
  | 'man_casual'
  | 'man_casual2'
  | 'man_suit'
  | 'woman_casual'
  | 'woman_formal'
  | 'woman_suit';

import { gestures, type Gesture } from '@worldsandbox/world-schema';
export type HumanPose = Gesture | 'idle' | 'walk' | 'run' | 'wave' | 'seated' | 'crouch' | 'crouch_walk' | 'jump';

export const ALL_HUMAN_VARIANTS: HumanVariant[] = [
  'man_casual',
  'woman_casual',
  'man_casual2',
  'woman_formal',
  'man_suit',
  'woman_suit',
];

export const NPC_HUMAN_VARIANTS: HumanVariant[] = [
  'man_casual',
  'woman_casual',
  'man_casual2',
  'woman_formal',
  'man_suit',
  'woman_suit',
];

const TARGET_HEIGHT: Record<HumanVariant, number> = {
  man_casual: 1.76,
  man_casual2: 1.78,
  man_suit: 1.79,
  woman_casual: 1.66,
  woman_formal: 1.67,
  woman_suit: 1.68,
};

const VARIANT_FILE: Record<HumanVariant, string> = {
  man_casual: 'man_casual.glb',
  man_casual2: 'man_casual2.glb',
  man_suit: 'man_suit.glb',
  woman_casual: 'woman_casual.glb',
  woman_formal: 'woman_formal.glb',
  woman_suit: 'woman_suit.glb',
};

interface CachedTemplate {
  scene: THREE.Group;
  normScale: number;
  yOffset: number;
  isMixamo: boolean;
  clips: THREE.AnimationClip[];
}

const loader = new GLTFLoader();
const cache = new Map<HumanVariant, Promise<CachedTemplate>>();
let sharedMixamoClipsPromise: Promise<Map<string, THREE.AnimationClip>> | null = null;

function sanitizeMixamoClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    // Strip colons so mixamorig:Hips matches Three.js sanitized node names
    track.name = track.name.replace(/:/g, '');
    // Bundled Blender armatures rotate +90° around X: local -Z is up. Jump height comes from physics.
    if (/hips\.position$/i.test(track.name) && track.values.length >= 3) {
      const x0 = track.values[0];
      const vertical = Math.abs(track.values[2])>Math.abs(track.values[1]) ? 2 : 1;
      const horizontal = 3-vertical;
      const depth = track.values[horizontal];
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] = x0;
        track.values[i + horizontal] = depth;
        if(clip.name.toLowerCase()==='jump')track.values[i+vertical]=track.values[vertical];
      }
    }
  }
  return cloned;
}

function loadSharedMixamoClips(): Promise<Map<string, THREE.AnimationClip>> {
  if (!sharedMixamoClipsPromise) {
    sharedMixamoClipsPromise = loader
      .loadAsync('/models/humans/mixamo_anims.glb')
      .then((gltf) => {
        const map = new Map<string, THREE.AnimationClip>();
        for (const clip of gltf.animations || []) {
          const key = clip.name.trim().toLowerCase();
          map.set(key, sanitizeMixamoClip(clip));
        }
        return map;
      })
      .catch(() => new Map<string, THREE.AnimationClip>());
  }
  return sharedMixamoClipsPromise;
}

export function loadHumanTemplate(variant: HumanVariant): Promise<CachedTemplate> {
  if (!cache.has(variant)) {
    const p = Promise.all([
      loader.loadAsync(`/models/humans/${VARIANT_FILE[variant] || `${variant}.glb`}`),
      loadSharedMixamoClips(),
    ]).then(([gltf, sharedClips]) => {
      const root = gltf.scene;
      let isMixamo = false;
      root.traverse((c) => {
        if ((c as THREE.Bone).isBone && /^mixamorig/i.test(c.name)) {
          isMixamo = true;
        }
        if ((c as THREE.Mesh).isMesh) {
          const m = c as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            if (!mat) return;
            const std = mat as THREE.MeshStandardMaterial;
            std.flatShading = true;
            std.roughness = 0.86;
            std.metalness = 0.0;
            std.needsUpdate = true;
          });
        }
      });
      // Compute true mesh bounding box height & floor offset
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const rawH = Math.max(0.001, size.y);
      const normScale = TARGET_HEIGHT[variant] / rawH;
      const yOffset = -box.min.y * normScale;

      const clipMap = new Map<string, THREE.AnimationClip>(sharedClips);
      for (const clip of gltf.animations || []) {
        clipMap.set(clip.name.trim().toLowerCase(), sanitizeMixamoClip(clip));
      }
      return {
        scene: root,
        normScale,
        yOffset,
        isMixamo,
        clips: Array.from(clipMap.values()),
      };
    });
    cache.set(variant, p);
  }
  return cache.get(variant)!;
}

interface BoneBind {
  bone: THREE.Bone;
  parentInvWorldQ: THREE.Quaternion;
  restWorldQ: THREE.Quaternion;
}

export interface HumanAppearanceOptions {
  tint?: string;
  bottomTint?: string;
  skinTone?: string;
  hairColor?: string;
  browStyle?: 'natural' | 'straight' | 'thick' | 'arched';
  eyeColor?: string;
  shoesTint?: string;
  hairStyle?: string;
  topStyle?: string;
  bottomStyle?: string;
  shoeStyle?: string;
  accessory?: string;
  morphs?: Record<string, number>;
}

export class RealisticHuman {
  readonly group = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<HumanPose, THREE.AnimationAction>> = {};
  private activeAction: THREE.AnimationAction | null = null;
  private activePose: HumanPose | null = null;
  private stool?: THREE.Group;
  private showStool(show:boolean){
    if(!show){if(this.stool)this.stool.visible=false;return;}
    if(!this.stool){
      this.stool=new THREE.Group();
      const seat=new THREE.Mesh(new THREE.BoxGeometry(.44,.052,.41),new THREE.MeshLambertMaterial({color:0x9c6642}));
      seat.position.set(0,.45,-.04);this.stool.add(seat);
      const leg=new THREE.Mesh(new THREE.BoxGeometry(.035,.44,.035),new THREE.MeshLambertMaterial({color:0x343c46}));
      for(const x of [-.17,.17])for(const z of [-.2,.12]){
        const obj=leg.clone();obj.position.set(x,.22,z);this.stool.add(obj);
      }
      this.stool.traverse(o=>{o.raycast=()=>{};});this.group.add(this.stool);
    }
    this.stool.visible=true;
  }
  private useMixer = false;
  private firstPerson = false;
  private fpHiddenBones: THREE.Bone[] = [];
  private rightHandBone: THREE.Bone | null = null;
  handForTea() { return this.rightHandBone || this.bones.get('HandR')?.bone; }

  /**
   * Toggle first-person body mode: collapses Head and UpperArms so the torso, legs, and feet
   * stay visible when looking down while dedicated camera-space first-person hands render cleanly.
   */
  setFirstPerson(enabled: boolean) {
    if (this.firstPerson === enabled) return;
    this.firstPerson = enabled;
    const scale = enabled ? 0.0001 : 1;
    for (const b of this.fpHiddenBones) {
      b.scale.setScalar(scale);
    }
    this.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).frustumCulled = !enabled;
      }
    });
  }

  private applyFirstPersonBoneMask() {
    if (!this.firstPerson) return;
    for (const b of this.fpHiddenBones) {
      b.scale.setScalar(0.0001);
    }
  }

  applyAppearanceLive(app: HumanAppearanceOptions) {
    this.model.traverse((c) => {
      if (!(c as THREE.Mesh).isMesh) return;
      const m = c as THREE.Mesh;
      const tintMat = (mat: THREE.Material) => {
        const name = (mat.name || '').toLowerCase();
        const ensureClone = () => {
          if (mat.userData && mat.userData._wsCloned) return mat as THREE.MeshStandardMaterial;
          const copy = (mat as THREE.MeshStandardMaterial).clone();
          copy.userData = { ...(copy.userData || {}), _wsCloned: true };
          return copy;
        };
        if (app.skinTone && /^skin$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.skinTone);
          return copy;
        }
        if (app.skinTone && /^skin_darker$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.skinTone).multiplyScalar(0.84);
          return copy;
        }
        if (app.eyeColor && /^eye_iris$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.eyeColor);
          return copy;
        }
        if (app.hairColor && /hair|eyebrows/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.hairColor);
          return copy;
        }
        if (app.tint && /^(top_main|acc_cap|purple|shirt|white|lightbrown|limegreen|suit|red_dark)$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.tint);
          return copy;
        }
        if (app.bottomTint && /^(bottom_main|lightblue|grey|black)$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.bottomTint);
          return copy;
        }
        if (app.shoesTint && /^shoes_main$/i.test(name)) {
          const copy = ensureClone();
          copy.color.set(app.shoesTint);
          return copy;
        }
        return mat;
      };
      if (Array.isArray(m.material)) m.material = m.material.map(tintMat);
      else if (m.material) m.material = tintMat(m.material);
    });
  }
  private bones = new Map<string, BoneBind>();
  private delta = new THREE.Quaternion();
  private angles = new THREE.Euler();
  private fingers: {
    bone: THREE.Bone;
    open: THREE.Quaternion;
    relaxed: THREE.Quaternion;
    closed: THREE.Quaternion;
    side: number;
    delay: number;
  }[] = [];
  private phase = 0;
  private time = 0;
  private travel = 0;
  private running = 0;
  private greeting = 0;
  private riding = 0;
  holdingUmbrella = false;
  private crouching = 0;
  private jumping = 0;
  private floor: number;
  private thigh = 0.42;
  private shin = 0.42;
  private thighRest = 0;
  private shinRest = 0;
  private hipHeight = 0.92;
  private reachPitch = 0.85;
  private reachRoll = 0.12;

  constructor(
    template: CachedTemplate,
    appearanceOrTint?: string | HumanAppearanceOptions,
    startPhase = 0,
    fit?: Awaited<ReturnType<typeof hairFit>>
  ) {
    this.time = this.phase = startPhase;
    this.floor = template.yOffset;
    const clone = SkeletonUtils.clone(template.scene);
    if (fit) attachHair(clone, fit);
    clone.scale.setScalar(template.normScale);
    clone.position.y = template.yOffset;

    const app: HumanAppearanceOptions =
      typeof appearanceOrTint === 'string'
        ? { tint: appearanceOrTint }
        : appearanceOrTint || {};

    this.model = clone;
    this.group.add(clone);
    this.applyAppearanceLive(app);

    if (app.browStyle && app.browStyle !== 'natural') {
      let headBone: THREE.Bone | null = null;
      clone.traverse((o) => {
        if ((o as THREE.Bone).isBone && /^(mixamorig)?head$/i.test(o.name.replace(/[:._]/g, ''))) {
          headBone = o as THREE.Bone;
        }
      });
      if (headBone) {
        const browColor = new THREE.Color(app.hairColor || '#2c221c').multiplyScalar(0.82);
        const browMat = new THREE.MeshStandardMaterial({
          color: browColor,
          roughness: 0.9,
          metalness: 0,
          flatShading: true,
        });
        const thick = app.browStyle === 'thick';
        const browGeo = new THREE.BoxGeometry(
          thick ? 0.058 : 0.052,
          thick ? 0.017 : 0.011,
          0.012
        );
        const tilt = app.browStyle === 'arched' ? 0.19 : app.browStyle === 'straight' ? 0.0 : 0.07;
        for (const sign of [-1, 1]) {
          const brow = new THREE.Mesh(browGeo, browMat);
          brow.position.set(sign * 0.044, 0.132, 0.108);
          brow.rotation.z = sign * -tilt;
          (headBone as THREE.Bone).add(brow);
        }
      }
    }

    // Record rest pose in clone-local / parent-world frame so world-space Euler deltas work on any bone roll
    this.group.updateMatrixWorld(true);
    const invRootQ = this.group.getWorldQuaternion(new THREE.Quaternion()).invert();
    // Three.js GLTFLoader strips dots from node names (e.g. 'UpperArm.L' -> 'UpperArmL').
    // Normalize by removing '.' and '_' so lookups work reliably across all Quaternius rigs.
    const wanted = new Set([
      'FootL', 'FootR', 'HandL', 'HandR', 'Neck',
      'Torso',
      'Chest',
      'Head',
      'UpperArmL',
      'LowerArmL',
      'UpperArmR',
      'LowerArmR',
      'UpperLegL',
      'LowerLegL',
      'UpperLegR',
      'LowerLegR',
    ]);
    clone.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        const clean = obj.name.replace(/[:._]/g, '');
        if (/^(mixamorig)?(head|leftarm|rightarm|upperarml|upperarmr)$/i.test(clean)) {
          this.fpHiddenBones.push(bone);
        }
        if (/^(mixamorig)?(righthand|handr)$/i.test(clean)) {
          this.rightHandBone = bone;
        }
        const key = obj.name.replace(/[._]/g, '');
        const finger = /^(Index|Middle|Ring|Pinky|Thumb)[1-4]([LR])$/.exec(key);
        if (!wanted.has(key) && !finger) return;
        const restWorldQ = invRootQ.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
        const parentWorldQ = bone.parent
          ? invRootQ.clone().multiply(bone.parent.getWorldQuaternion(new THREE.Quaternion()))
          : new THREE.Quaternion();
        if (finger) {
          const side = finger[2] === 'R' ? -1 : 1;
          const digit = ['Index','Middle','Ring','Pinky','Thumb'].indexOf(finger[1]);
          // Count from the palm: the two skeleton families start at 1 and 2.
          let joint = 0;
          for (let parent = bone.parent; parent?.name.startsWith(finger[1]); parent = parent.parent) joint++;
          const inverse = parentWorldQ.invert();
          const bind = (pitch: number, yaw: number, roll: number) =>
            inverse.clone().multiply(new THREE.Quaternion().setFromEuler(
              new THREE.Euler(pitch, side*yaw, side*roll, 'YXZ')
            )).multiply(restWorldQ);
          if (digit === 4) {
            // The thumb crosses the palm instead of following the other fingers.
            const weight = joint === 0 ? .62 : joint === 1 ? .31 : .12;
            this.fingers.push({ bone, side, delay: .15,
              open: bind(0, -.1*weight, .07*weight),
              relaxed: bind(.27*weight, .46*weight, -.12*weight),
              closed: bind(.78*weight, 1.12*weight, -.38*weight) });
          } else {
            const spread = joint === 0 ? (digit - 1.3)*.073 : 0;
            const ease = [.24, .39, .21][joint] * (.72 + digit*.2);
            this.fingers.push({ bone, side, delay: digit*.23 + joint*.08,
              open: bind(0, spread, -.035),
              relaxed: bind(0, -.25*spread, -ease),
              closed: bind(0, -.46*spread, -[1.18, 1.48, .91][joint]) });
          }
          return;
        }
        this.bones.set(key, {
          bone,
          restWorldQ,
          parentInvWorldQ: parentWorldQ.invert(),
        });
      }
    });

    if (template.isMixamo && template.clips.length > 0) {
      this.useMixer = true;
      this.mixer = new THREE.AnimationMixer(clone);
      const findClip = (names: string[]) => {
        for (const n of names) {
          const hit = template.clips.find((c) => c.name.trim().toLowerCase() === n);
          if (hit) return hit;
        }
        return undefined;
      };
      const poseAliases: Record<HumanPose, string[]> = {
        ...Object.fromEntries(Object.keys(gestures).map(key=>[key,[key]])) as Record<Gesture,string[]>,
        idle: ['idle', 'breathing_idle', 'happy_idle'],
        walk: ['walk', 'walking'],
        run: ['run', 'running', 'jogging'],
        wave: ['wave', 'waving'],
        seated: ['seated', 'sitting', 'sitting_idle', 'idle'],
        crouch: ['crouch', 'crouching', 'crouch_idle', 'idle'],
        crouch_walk: ['crouch_walk', 'crouched_walking', 'crouch', 'walk'],
        jump: ['jump', 'jumping', 'idle'],
      };
      for (const p of Object.keys(poseAliases) as HumanPose[]) {
        const clip = findClip(poseAliases[p]) || template.clips[0];
        if (clip) {
          const act = this.mixer.clipAction(clip);
          if (p === 'jump') {
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
          }
          this.actions[p] = act;
        }
      }
      if (this.actions.idle) {
        this.actions.idle.play();
        this.activeAction = this.actions.idle;
        this.activePose = 'idle';
      }
      this.update(0, 'idle');
      return;
    }

    // Measure the scaled skeleton before posing. The six rigs have different
    // segment lengths and the knees are already slightly bent at bind time.
    if (this.bones.has('UpperLegL') && this.bones.has('LowerLegL') && this.bones.has('FootL') && this.bones.has('UpperArmL')) {
      const joint = (name: string) => this.bones.get(name)!.bone.getWorldPosition(new THREE.Vector3());
      const hip = joint('UpperLegL'), knee = joint('LowerLegL'), foot = joint('FootL');
      this.hipHeight = hip.y;
      // Calibrate reach to the common bicycle grip with shoulders measured relative to the seat.
      const shoulder = joint('UpperArmL');
      const shoulderHeight = shoulder.y - hip.y;
      this.reachPitch = THREE.MathUtils.clamp(1.24 - shoulderHeight, .78, .94);
      this.reachRoll = THREE.MathUtils.clamp(.37 - 2*shoulder.x, .06, .18);
      this.thigh = hip.distanceTo(knee);
      this.shin = knee.distanceTo(foot);
      this.thighRest = Math.atan2(hip.z - knee.z, hip.y - knee.y);
      this.shinRest = Math.atan2(knee.z - foot.z, knee.y - foot.y);
    }
    this.update(0, 'idle');
  }

  // Apply in bind-space axes so the forearm can bend around Y even after
  // the upper arm has been lowered from the horizontal bind pose.
  private rotate(name: string, pitch: number, yaw = 0, roll = 0, order: THREE.EulerOrder = 'YXZ') {
    const b = this.bones.get(name);
    if (!b) return;
    this.delta.setFromEuler(this.angles.set(pitch, yaw, roll, order));
    b.bone.quaternion.copy(b.parentInvWorldQ).multiply(this.delta).multiply(b.restWorldQ);
  }

  private leg(side: string, forward: number, down: number, pitch: number) {
    const a = this.thigh, b = this.shin;
    const bend = Math.acos(THREE.MathUtils.clamp((forward*forward + down*down - a*a - b*b) / (2*a*b), -1, 1));
    const upper = -Math.atan2(forward, down) - Math.atan2(b*Math.sin(bend), a + b*Math.cos(bend));
    this.rotate('UpperLeg' + side, upper - this.thighRest);
    this.rotate('LowerLeg' + side, bend - this.shinRest + this.thighRest);
    this.rotate('Foot' + side, pitch - upper - bend + this.shinRest);
  }

  update(dt: number, pose: HumanPose, speed?: number, elapsed?:number) {
    this.showStool(pose==='sit_talk'||(pose==='seated'&&elapsed!==undefined));
    if (this.useMixer && this.mixer) {
      const target = this.actions[pose] || this.actions.idle;
      if (target && pose !== this.activePose) {
        const fade = pose === 'jump' ? 0.12 : 0.22;
        if (this.activeAction && this.activeAction !== target) {
          target.reset().setEffectiveWeight(1).play();
          this.activeAction.crossFadeTo(target, fade, false);
        } else {
          target.reset().setEffectiveWeight(1).play();
        }
        this.activeAction = target;
        this.activePose = pose;
      }
      if (this.activeAction) {
        if (pose === 'walk' && speed !== undefined) {
          this.activeAction.timeScale = THREE.MathUtils.clamp(speed / 1.55, 0.65, 1.85);
        } else if (pose === 'run' && speed !== undefined) {
          this.activeAction.timeScale = THREE.MathUtils.clamp(speed / 3.9, 0.75, 1.65);
        } else if (pose === 'crouch_walk' && speed !== undefined) {
          this.activeAction.timeScale = THREE.MathUtils.clamp(speed / 1.05, 0.6, 1.6);
        } else {
          this.activeAction.timeScale = 1.0;
        }
      }
      this.model.position.set(0, this.floor, 0);
      if(elapsed!==undefined&&target)target.time=Math.max(0,elapsed)%target.getClip().duration;
      this.mixer.update(dt);
      this.applyFirstPersonBoneMask();
      return;
    }
    if (!this.bones.has('UpperLegL')) return;

    const blend = 1 - Math.exp(-14 * dt);
    const isCrouch = pose === 'crouch' || pose === 'crouch_walk';
    const isJump = pose === 'jump';
    const moving = pose === 'walk' || pose === 'run' || pose === 'crouch_walk';
    const effSpeed = speed !== undefined ? Math.max(0, speed) : pose === 'run' ? 4.2 : pose === 'crouch_walk' ? 1.2 : moving ? 1.8 : 0;
    const speedRunBias = !isCrouch && moving && speed !== undefined ? THREE.MathUtils.clamp((effSpeed - 3.6) / 3.4, 0, 1) : 0;
    const targetRun = pose === 'run' ? 1 : speedRunBias;
    this.travel += (Number(moving) - this.travel) * blend;
    this.running += (targetRun - this.running) * blend;
    this.greeting += (Number(pose === 'wave') - this.greeting) * blend;
    this.riding += (Number(pose === 'seated') - this.riding) * blend;
    this.crouching += (Number(isCrouch) - this.crouching) * (1 - Math.exp(-12 * dt));
    this.jumping += (Number(isJump) - this.jumping) * (1 - Math.exp(-16 * dt));
    const gait = this.travel, run = this.running, wave = this.greeting, ride = this.riding;
    const crouch = this.crouching, jump = this.jumping;
    // Match stride length and cadence smoothly to actual ground speed so feet plant without sliding
    const baseStride = speed !== undefined
      ? THREE.MathUtils.clamp(0.29 + effSpeed * 0.048, 0.30, 0.56)
      : 0.32 + 0.14 * run;
    const stride = baseStride * (1 - 0.30 * crouch);
    const pace = speed === undefined
      ? (1.03 + 0.57 * run) * (1 - 0.22 * crouch)
      : THREE.MathUtils.clamp(effSpeed / (4 * stride), 0.72, 2.35);
    this.phase += dt * Math.PI * 2 * (ride > .5 ? (speed===undefined ? .94 : Math.min(1.55,effSpeed*.19)) : pace * gait * (1 - 0.75 * jump));
    this.time += dt;
    const t = this.time, cycle = this.phase, swing = Math.cos(cycle);
    const idle = Math.max(0, 1 - gait - ride - jump);
    const shift = Math.sin(t*1.17) * idle * (1 - 0.6 * crouch);
    const breath = Math.sin(t*2.2) * .013;
    const lean = .055*gait + .12*run + .43*ride + .34*crouch + .14*jump;
    const twist = swing * (.095*gait + .055*run) * (1 - 0.35*crouch) * (1 - jump);
    // Sink slightly at double support, rise over the planted leg; drop pelvis cleanly when crouching.
    const bob = gait * (1 - jump) * (-.068*swing*swing + run*(.085 - .06*swing*swing));
    const crouchDrop = 0.34 * crouch * (1 - jump);
    const seat = .98 - this.hipHeight;
    this.model.position.y = this.floor + bob - crouchDrop + seat*ride;
    this.model.position.x = .018*shift + .028*gait*(1 - jump)*Math.sin(cycle) + .008*ride*swing;
    this.rotate('Torso', lean + breath, -twist, -.025*shift + .028*gait*(1 - jump)*Math.sin(cycle) - .046*wave);
    this.rotate('Chest', -.012 + breath*.5 - .06*crouch, -twist*.35 + .07*wave, .02*ride*swing);
    this.rotate('Neck', -.38*lean, .48*twist);
    const glance = Math.sin(.86*t) * (.5 + .5*Math.cos(.48*t));
    this.rotate('Head', -.46*lean + .028*Math.sin(1.8*t) + .045*wave*Math.sin(t*5),
      .75*twist + idle*.34*glance, .034*shift);

    const grip = .76*run + .95*ride + .35*jump + .25*crouch;
    for (const f of this.fingers) {
      const flutter = .065*gait*Math.sin(cycle - f.delay)*f.side + .042*idle*Math.sin(1.7*t - f.delay);
      const curl = this.holdingUmbrella && f.side<0 ? .88 : grip + flutter - (f.side < 0 ? wave : 0);
      f.bone.quaternion.copy(f.relaxed).slerp(curl < 0 ? f.open : f.closed, Math.min(1, Math.abs(curl)));
    }
    for (let sign = 1; sign >= -1; sign -= 2) {
      const side = sign === 1 ? 'L' : 'R';
      const phase = cycle + (sign === 1 ? 0 : Math.PI);
      const stridePhase = (phase / Math.PI) % 2;
      const air = Math.max(0, -Math.sin(phase));
      // Linear travel during stance, curved recovery with heel pickup.
      const step = stridePhase <= 1 ? 1 - 2*stridePhase : Math.cos(phase);
      const walkZ = gait*(stride*step - run*.14*air);
      const jumpZ = (sign === 1 ? 0.14 : -0.10) * jump;
      const z = walkZ*(1 - jump) + jumpZ + ride*(.115 + .145*Math.sin(phase)) + (sign === 1 ? 0.04 : -0.04) * crouch * (1 - gait);
      const lift = gait*(1 - jump)*air*(.105 + .26*run) + run*(1 - jump)*.085*swing*swing + (sign === 1 ? 0.28 : 0.20) * jump;
      const reach = Math.max(0.22, this.thigh + this.shin - .006 + bob - crouchDrop - lift);
      const footPitch = gait*(1 - jump)*(.38*air - .15*Math.max(0,step)) + .14*ride*Math.sin(phase) + .26*jump;
      this.leg(side, z, THREE.MathUtils.lerp(reach, .98 - .37 - .145*Math.cos(phase), ride), footPitch);

      if(this.holdingUmbrella&&sign<0){
        this.rotate('UpperArmR',-.22,0,1.31);
        this.rotate('LowerArmR',-.28,1.39,-.12);
        this.rotate('HandR',0,0,0);
        continue;
      }
      const arm = swing * sign * gait * (1 - jump);
      const waveSide = sign < 0 ? wave : 0;
      const relax = .025*Math.sin(1.7*t + sign)*idle;
      const pitch = arm*(.34 + .24*run) + relax + .08*run + .22*crouch - .38*jump - this.reachPitch*ride;
      this.rotate('UpperArm' + side, THREE.MathUtils.lerp(pitch, -.45, waveSide), 0,
        -sign*(1.43 - .075*run - .14*crouch - .32*jump - this.reachRoll*ride + relax - 1.58*waveSide));
      const elbow = .19 + .94*run + .16*gait + .42*crouch + .68*jump - .105*arm + .33*ride;
      // Roll the forearm about its long axis, then add a smaller delayed wrist motion.
      const trail = sign*Math.cos(cycle - .52)*gait*(1 - jump);
      const twistArm = sign*(.12*idle + .16*gait + .12*trail + 1.16*ride) - .63*waveSide;
      this.rotate('LowerArm' + side, twistArm, -sign*elbow*(1-waveSide),
        waveSide*(-1.25 + .32*Math.sin(t*10)), 'ZYX');
      this.rotate('Hand' + side, sign*(.19*ride + .07*trail) - .55*waveSide,
        -sign*(.11*trail + .05*run + relax), -.055*sign*(1-ride) + waveSide*.24*Math.sin(t*10 - .7));
    }
    this.applyFirstPersonBoneMask();
  }
}

export async function createRealisticHuman(
  variant: HumanVariant,
  appearanceOrTint?: string | HumanAppearanceOptions,
  startPhase = 0
): Promise<RealisticHuman> {
  const style = typeof appearanceOrTint === 'object' ? appearanceOrTint.hairStyle : undefined;
  const [tpl, fit] = await Promise.all([loadHumanTemplate(variant), hairFit(variant, style)]);
  return new RealisticHuman(tpl, appearanceOrTint, startPhase, fit);
}
