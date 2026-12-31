import * as THREE from 'three';
import type { PlayerAvatarConfig } from '@worldsandbox/world-schema';
import {
  ALL_HUMAN_VARIANTS,
  createRealisticHuman,
  type HumanVariant,
  type RealisticHuman,
} from './human-rig';

export type WorkbenchCameraMode = 'full' | 'portrait';
export type OutfitThumbCrop = 'set' | 'top' | 'bottom';

/**
 * Dedicated interactive 3D Minimal Cyclorama Character Studio (Plan A).
 * Seamless warm-neutral studio lighting, natural contact shadow, 360-degree drag rotation,
 * smooth scroll-wheel zoom, left-of-center framing, and live appearance rebuilds.
 */
export class CharacterWorkbenchStage {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private turntable = new THREE.Group();
  private humanSlot = new THREE.Group();
  private human: RealisticHuman | null = null;
  private buildSeq = 0;
  private rafId = 0;
  private running = false;
  private lastT = 0;

  private yaw = 0.24;
  private targetYaw = 0.24;
  private dragging = false;
  private lastPtrX = 0;

  private zoomOffset = 0;
  private targetZoomOffset = 0;

  private camMode: WorkbenchCameraMode = 'full';
  private curCamPos = new THREE.Vector3(0.60, 1.08, 4.15);
  private curLookAt = new THREE.Vector3(0.42, 0.92, 0);

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 30);
    this.camera.position.copy(this.curCamPos);

    // Soft, bright minimalist cyclorama studio 3-point lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d3c8, 1.38);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffcf6, 1.48);
    keyLight.position.set(2.4, 4.8, 3.6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.radius = 4;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -2.2;
    keyLight.shadow.camera.right = 2.2;
    keyLight.shadow.camera.top = 2.6;
    keyLight.shadow.camera.bottom = -1.2;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.36);
    fillLight.position.set(-2.2, 1.8, 3.0);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xf3f6fc, 0.72);
    rimLight.position.set(-3.0, 3.0, -2.5);
    this.scene.add(rimLight);

    // Invisible shadow-catcher floor for natural soft studio contact shadows
    const floorGeo = new THREE.PlaneGeometry(12, 12);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({
      opacity: 0.17,
      color: 0x26231e,
    });
    const shadowFloor = new THREE.Mesh(floorGeo, floorMat);
    shadowFloor.position.y = 0;
    shadowFloor.receiveShadow = true;
    this.scene.add(shadowFloor);

    this.turntable.add(this.humanSlot);
    this.scene.add(this.turntable);

    this.bindPointerEvents();
  }

  private bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtrX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtrX;
      this.lastPtrX = e.clientX;
      this.targetYaw += dx * 0.011;
    });
    const endDrag = () => {
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = Math.sign(e.deltaY) * 0.22;
        this.targetZoomOffset = Math.max(-1.45, Math.min(0.65, this.targetZoomOffset + delta));
      },
      { passive: false }
    );
  }

  setCameraMode(mode: WorkbenchCameraMode) {
    this.camMode = mode;
    this.targetZoomOffset = 0;
    if (mode === 'portrait') {
      this.targetYaw = 0.08;
    }
  }

  getCameraMode(): WorkbenchCameraMode {
    return this.camMode;
  }

  resetRotation() {
    this.targetYaw = 0.24;
    this.targetZoomOffset = 0;
  }

  private currentVariant: HumanVariant | null = null;

  previewAppearanceLive(avatar: PlayerAvatarConfig) {
    if (!this.human || this.currentVariant !== avatar.variant) return;
    this.human.applyAppearanceLive({
      tint: avatar.tint,
      bottomTint: avatar.bottomTint,
      skinTone: avatar.skinTone,
      hairColor: avatar.hairColor,
      browStyle: avatar.browStyle,
      eyeColor: avatar.eyeColor,
      shoesTint: avatar.shoesTint,
      hairStyle: avatar.hairStyle,
      topStyle: avatar.topStyle,
      bottomStyle: avatar.bottomStyle,
      shoeStyle: avatar.shoeStyle,
      accessory: avatar.accessory,
      morphs: avatar.morphs,
    });
    this.humanSlot.scale.setScalar(avatar.heightScale || 1);
  }

  async setAppearance(avatar: PlayerAvatarConfig) {
    const safeVariant: HumanVariant = (ALL_HUMAN_VARIANTS as readonly string[]).includes(avatar.variant)
      ? (avatar.variant as HumanVariant)
      : 'man_casual';
    const seq = ++this.buildSeq;
    const h = await createRealisticHuman(safeVariant, {
      tint: avatar.tint,
      bottomTint: avatar.bottomTint,
      skinTone: avatar.skinTone,
      hairColor: avatar.hairColor,
      browStyle: avatar.browStyle,
      eyeColor: avatar.eyeColor,
      shoesTint: avatar.shoesTint,
      hairStyle: avatar.hairStyle,
      topStyle: avatar.topStyle,
      bottomStyle: avatar.bottomStyle,
      shoeStyle: avatar.shoeStyle,
      accessory: avatar.accessory,
      morphs: avatar.morphs,
    });
    if (seq !== this.buildSeq) return;
    h.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    this.human = h;
    this.currentVariant = safeVariant;
    this.humanSlot.clear();
    this.humanSlot.add(h.group);
    this.humanSlot.scale.setScalar(avatar.heightScale || 1);
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect?.width || window.innerWidth || 1280));
    const h = Math.max(1, Math.floor(rect?.height || window.innerHeight || 720));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    this.lastT = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
      this.lastT = now;

      this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 10);
      this.zoomOffset += (this.targetZoomOffset - this.zoomOffset) * Math.min(1, dt * 9);
      this.turntable.rotation.y = this.yaw;

      // Frame character slightly left of center on desktop so right-side UI floats cleanly
      const wide = this.canvas.clientWidth > 760;
      const baseZ = this.camMode === 'portrait' ? 1.36 : 4.15 * Math.max(1, this.humanSlot.scale.y);
      const z = Math.max(0.95, baseZ + this.zoomOffset);
      const zoomRatio = Math.max(0, Math.min(1, (4.15 - z) / 2.65));
      // Keep the model clear of the editing rail at every zoom level.
      const xShift = wide ? z * this.camera.aspect * 0.094 : 0;
      const yCam =
        this.camMode === 'portrait' ? 1.54 * this.humanSlot.scale.y : 1.06 + zoomRatio * 0.34;
      const yLook =
        this.camMode === 'portrait' ? 1.51 * this.humanSlot.scale.y : .85 * this.humanSlot.scale.y + zoomRatio * .4;

      const desiredPos = new THREE.Vector3(xShift, yCam, z);
      const desiredLook = new THREE.Vector3(xShift, yLook, 0);

      const alpha = Math.min(1, dt * 8);
      this.curCamPos.lerp(desiredPos, alpha);
      this.curLookAt.lerp(desiredLook, alpha);
      this.camera.position.copy(this.curCamPos);
      this.camera.lookAt(this.curLookAt);

      this.human?.update(dt, 'idle', 0);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}

// ---------- Offscreen 3D Studio Garment / Outfit Thumbnail Renderer ----------
let thumbRenderer: THREE.WebGLRenderer | null = null;
let thumbScene: THREE.Scene | null = null;
let thumbCamera: THREE.PerspectiveCamera | null = null;
const thumbCache = new Map<string, string>();
let thumbQueue: Promise<void> = Promise.resolve();

function ensureThumbStudio() {
  if (thumbRenderer && thumbScene && thumbCamera) return;
  thumbRenderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'default',
  });
  thumbRenderer.setSize(220, 220, false);
  thumbRenderer.setPixelRatio(1);
  thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
  thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  thumbRenderer.toneMappingExposure = 1.06;

  thumbScene = new THREE.Scene();
  thumbCamera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 1.45);
  thumbScene.add(hemi);
  const key = new THREE.DirectionalLight(0xfffcf6, 1.45);
  key.position.set(2.2, 3.6, 3.4);
  thumbScene.add(key);
  const rim = new THREE.DirectionalLight(0xf0f4fb, 0.72);
  rim.position.set(-2.5, 2.4, -2.0);
  thumbScene.add(rim);
}

/**
 * Renders a transparent-background 3D low-poly garment / outfit preview thumbnail
 * using the real WorldSandbox character model and current color palette.
 */
export function renderOutfitThumbnail(
  variant: HumanVariant,
  opts: {
    tint: string;
    bottomTint: string;
    skinTone: string;
    hairColor: string;
    hairStyle?: string;
    browStyle: PlayerAvatarConfig['browStyle'];
    crop: OutfitThumbCrop;
  }
): Promise<string> {
  const key = `${variant}|${opts.crop}|${opts.tint}|${opts.bottomTint}|${opts.skinTone}|${opts.hairColor}|${opts.hairStyle}|${opts.browStyle}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);

  let resolveUrl!: (url: string) => void;
  const resultPromise = new Promise<string>((resolve) => {
    resolveUrl = resolve;
  });

  thumbQueue = thumbQueue.then(async () => {
    const hit = thumbCache.get(key);
    if (hit) {
      resolveUrl(hit);
      return;
    }
    try {
      ensureThumbStudio();
      const h = await createRealisticHuman(variant, {
        tint: opts.tint,
        bottomTint: opts.bottomTint,
        skinTone: opts.skinTone,
        hairColor: opts.hairColor,
        hairStyle: opts.hairStyle,
        browStyle: opts.browStyle,
      });
      h.update(0.016, 'idle', 0);

      // The current GLBs divide garments by body region and material.
      // Isolate the actual cloth in this thumbnail clone; leave the avatar intact.
      if (opts.crop !== 'set') {
        const region = opts.crop === 'top' ? /_Body/i : /_Legs/i;
        h.group.traverse(obj => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          obj.visible = region.test(obj.name) && !mats.every(m => /^skin/i.test(m.name));
        });
      }
      const pivot = new THREE.Group();
      pivot.add(h.group);
      pivot.rotation.y = opts.crop === 'top' ? 0.2 : 0.26;
      thumbScene!.add(pivot);

      if (opts.crop === 'top') {
        thumbCamera!.position.set(0, 1.28, 1.78);
        thumbCamera!.lookAt(0, 1.25, 0);
      } else if (opts.crop === 'bottom') {
        thumbCamera!.position.set(0, 0.64, 2.52);
        thumbCamera!.lookAt(0, 0.59, 0);
      } else {
        thumbCamera!.position.set(0, 0.96, 4.05);
        thumbCamera!.lookAt(0, 0.88, 0);
      }

      thumbRenderer!.clear();
      thumbRenderer!.render(thumbScene!, thumbCamera!);
      const dataUrl = thumbRenderer!.domElement.toDataURL('image/png');
      thumbScene!.remove(pivot);
      thumbCache.set(key, dataUrl);
      resolveUrl(dataUrl);
    } catch {
      resolveUrl('');
    }
  });

  return resultPromise;
}
