import * as THREE from 'three';
import type { HumanAppearanceOptions, HumanPose, HumanVariant } from './human-rig';

const DEFAULT_SLEEVE: Record<HumanVariant, string> = {
  man_casual: '#5b6f86',
  man_casual2: '#7b5e4b',
  man_suit: '#363d48',
  woman_casual: '#8c5a52',
  woman_formal: '#485466',
  woman_suit: '#3a404a',
};

/**
 * Low-poly stylized first-person forearms & hands viewmodel synced to the player's
 * current outfit sleeve color, skin tone, movement gait, crouch, jump, wave, and look sway.
 */
export class FirstPersonHands {
  handPose?:import('./hand-actions').HandPose;
  readonly group = new THREE.Group();
  private leftPivot = new THREE.Group();
  private rightPivot = new THREE.Group();
  private sleeveMat: THREE.MeshStandardMaterial;
  private cuffMat: THREE.MeshStandardMaterial;
  private skinMat: THREE.MeshStandardMaterial;
  private time = 0;
  private walkPhase = 0;
  private walkBlend = 0;
  private runBlend = 0;
  private crouchBlend = 0;
  private waveBlend = 0;
  private swayX = 0;
  private swayY = 0;

  constructor() {
    this.group.visible = false;
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: '#5b6f86',
      roughness: 0.86,
      metalness: 0.0,
      flatShading: true,
    });
    this.cuffMat = new THREE.MeshStandardMaterial({
      color: '#dce2e8',
      roughness: 0.88,
      metalness: 0.0,
      flatShading: true,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#d9a984',
      roughness: 0.84,
      metalness: 0.0,
      flatShading: true,
    });

    this.leftPivot.add(this.buildArm(-1));
    this.rightPivot.add(this.buildArm(1));
    this.group.add(this.leftPivot, this.rightPivot);
  }

  private buildArm(side: -1 | 1): THREE.Group {
    const root = new THREE.Group();
    // Forearm sleeve (angled forward from lower-outer edge toward lower-center)
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.34, 7), this.sleeveMat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);
    root.add(sleeve);

    // Sleeve cuff ring
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.039, 0.028, 7), this.cuffMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, 0, -0.025);
    root.add(cuff);

    // Wrist bridge
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.033, 0.05, 7), this.skinMat);
    wrist.rotation.x = Math.PI / 2;
    wrist.position.set(0, -0.002, -0.055);
    root.add(wrist);

    // Palm
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.028, 0.088), this.skinMat);
    palm.position.set(0, -0.004, -0.115);
    palm.rotation.z = side * -0.22;
    root.add(palm);

    // Four softly curled fingers
    const fingerSpecs = [
      { ox: -0.024, len: 0.056, drop: 0.012 },
      { ox: -0.008, len: 0.064, drop: 0.014 },
      { ox: 0.008, len: 0.060, drop: 0.015 },
      { ox: 0.024, len: 0.048, drop: 0.016 },
    ];
    for (const f of fingerSpecs) {
      const fGroup = new THREE.Group();
      fGroup.position.set(f.ox * side, -0.004, -0.156);
      fGroup.rotation.x = -0.34;
      const seg1 = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.014, f.len * 0.6), this.skinMat);
      seg1.position.set(0, 0, -f.len * 0.28);
      fGroup.add(seg1);
      const seg2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.013, f.len * 0.45), this.skinMat);
      seg2.position.set(0, -f.drop * 0.55, -f.len * 0.68);
      seg2.rotation.x = -0.45;
      fGroup.add(seg2);
      palm.add(fGroup);
      fGroup.position.set(f.ox * side, 0.0, -0.044);
    }

    // Thumb angled inward
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.052), this.skinMat);
    thumb.position.set(-side * 0.041, 0.002, -0.014);
    thumb.rotation.y = side * 0.52;
    thumb.rotation.x = -0.16;
    palm.add(thumb);

    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = false;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return root;
  }

  setAppearance(variant: HumanVariant, app: HumanAppearanceOptions) {
    const sleeveHex = app.tint || DEFAULT_SLEEVE[variant] || '#5b6f86';
    this.sleeveMat.color.set(sleeveHex);
    const cuffCol = new THREE.Color(sleeveHex).lerp(new THREE.Color('#eef2f6'), 0.28);
    this.cuffMat.color.copy(cuffCol);
    this.skinMat.color.set(app.skinTone || '#d9a984');
  }

  setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  update(
    dt: number,
    camera: THREE.Camera,
    pose: HumanPose,
    moveSpeed: number,
    crouchAmount: number,
    jumpY: number,
    lookDeltaYaw = 0,
    lookDeltaPitch = 0
  ) {
    if (!this.group.visible) return;
    const step = Math.min(0.05, Math.max(0.001, dt));
    this.time += step;

    const moving = pose === 'walk' || pose === 'run' || pose === 'crouch_walk';
    const running = pose === 'run';
    const waving = pose === 'wave';

    const b = 1 - Math.exp(-10 * step);
    this.walkBlend += ((moving ? 1 : 0) - this.walkBlend) * b;
    this.runBlend += ((running ? 1 : 0) - this.runBlend) * b;
    this.crouchBlend += (crouchAmount - this.crouchBlend) * b;
    this.waveBlend += ((waving ? 1 : 0) - this.waveBlend) * (1 - Math.exp(-9 * step));

    const cadence = running ? 9.8 : THREE.MathUtils.clamp(moveSpeed * 2.45, 4.5, 8.5);
    this.walkPhase += step * cadence * this.walkBlend;

    // Smooth inertial camera-turn sway
    const targetSwayX = THREE.MathUtils.clamp(-lookDeltaYaw * 0.45, -0.045, 0.045);
    const targetSwayY = THREE.MathUtils.clamp(-lookDeltaPitch * 0.35, -0.035, 0.035);
    this.swayX += (targetSwayX - this.swayX) * (1 - Math.exp(-12 * step));
    this.swayY += (targetSwayY - this.swayY) * (1 - Math.exp(-12 * step));

    const breath = Math.sin(this.time * 2.15) * 0.007;
    const swing = Math.sin(this.walkPhase);
    const bobY = Math.abs(Math.cos(this.walkPhase)) * (0.016 + 0.014 * this.runBlend) * this.walkBlend;
    const jumpDip = THREE.MathUtils.clamp(-jumpY * 0.035, -0.05, 0.02);
    const crouchDrop = -0.032 * this.crouchBlend;

    // Left forearm/hand (lower-left viewport)
    this.leftPivot.position.set(
      -0.235 + this.swayX - 0.012 * this.crouchBlend,
      -0.245 + breath + bobY + jumpDip + crouchDrop + this.swayY + swing * 0.022 * this.walkBlend,
      -0.31 - swing * (0.042 + 0.035 * this.runBlend) * this.walkBlend
    );
    this.leftPivot.rotation.set(
      0.24 + swing * (0.14 + 0.12 * this.runBlend) * this.walkBlend,
      -0.24,
      0.16
    );

    // Right forearm/hand (lower-right viewport, smoothly lifts up to wave on G)
    const baseRX = 0.235 + this.swayX + 0.012 * this.crouchBlend;
    const baseRY = -0.245 + breath + bobY + jumpDip + crouchDrop + this.swayY - swing * 0.022 * this.walkBlend;
    const baseRZ = -0.31 + swing * (0.042 + 0.035 * this.runBlend) * this.walkBlend;

    const waveOsc = Math.sin(this.time * 10.5);
    const waveX = 0.165 + waveOsc * 0.038;
    const waveY = -0.085 + Math.cos(this.time * 10.5) * 0.012;
    const waveZ = -0.34;

    this.rightPivot.position.set(
      THREE.MathUtils.lerp(baseRX, waveX, this.waveBlend),
      THREE.MathUtils.lerp(baseRY, waveY, this.waveBlend),
      THREE.MathUtils.lerp(baseRZ, waveZ, this.waveBlend)
    );
    this.rightPivot.rotation.set(
      THREE.MathUtils.lerp(0.24 - swing * (0.14 + 0.12 * this.runBlend) * this.walkBlend, 0.92, this.waveBlend),
      THREE.MathUtils.lerp(0.24, 0.12, this.waveBlend),
      THREE.MathUtils.lerp(-0.16, -0.28 + waveOsc * 0.34, this.waveBlend)
    );

    const hands=this.handPose;
    if(hands&&(hands.guard||hands.hold||hands.push)){
      for(const [arm,sign] of [[this.leftPivot,-1],[this.rightPivot,1]] as const){
        const wide=hands.hold==='box';
        arm.position.set(sign*(wide?.32:.18),hands.guard?-.125:-.225,hands.guard?-.31:-.43-hands.push*.22);
        arm.rotation.set(hands.guard?.92:.25,sign*.3,-sign*.24);
      }
    }
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);
  }
}
