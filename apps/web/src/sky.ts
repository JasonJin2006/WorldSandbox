import * as THREE from 'three';

export interface SkyPalette {
  zenith: string;
  midSky: string;
  horizon: string;
  warmHorizon: string;
  ground: string;
  fog: string;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  exposure: number;
  envIntensity: number;
  cloudTop: string;
  cloudBottom: string;
}

export const SKY_PALETTES: Record<'default' | 'amsterdam' | 'tsinghua' | 'mongkok' | 'global', SkyPalette> = {
  default: {
    zenith: '#2c68c9',
    midSky: '#6fa9ec',
    horizon: '#d8eaf8',
    warmHorizon: '#ffebd0',
    ground: '#cdd9e3',
    fog: '#d8eaf8',
    sunColor: '#fff0d2',
    sunIntensity: 2.55,
    hemiSky: '#a8d3ff',
    hemiGround: '#c6b09a',
    hemiIntensity: 0.94,
    exposure: 1.06,
    envIntensity: 0.6,
    cloudTop: '#fffdf7',
    cloudBottom: '#c2d8f0',
  },
  amsterdam: {
    zenith: '#2661be',
    midSky: '#67a2e4',
    horizon: '#dae8f0',
    warmHorizon: '#ffe4c4',
    ground: '#c8d6df',
    fog: '#dae8f0',
    sunColor: '#ffe3ba',
    sunIntensity: 2.85,
    hemiSky: '#c3dcff',
    hemiGround: '#dbb59d',
    hemiIntensity: 1.12,
    exposure: 1.02,
    envIntensity: 0.38,
    cloudTop: '#fffbf2',
    cloudBottom: '#c7d9ea',
  },
  tsinghua: {
    zenith: '#2a66c8',
    midSky: '#6ba8ee',
    horizon: '#dcecf8',
    warmHorizon: '#ffecd1',
    ground: '#cfd9df',
    fog: '#dcecf8',
    sunColor: '#ffefd0',
    sunIntensity: 2.6,
    hemiSky: '#b2d8ff',
    hemiGround: '#c8b49c',
    hemiIntensity: 0.96,
    exposure: 1.05,
    envIntensity: 0.56,
    cloudTop: '#fffef8',
    cloudBottom: '#c4dbf2',
  },
  mongkok: {
    zenith: '#2e6bc9',
    midSky: '#74afea',
    horizon: '#ddebf5',
    warmHorizon: '#ffebd4',
    ground: '#cfd8df',
    fog: '#ddebf5',
    sunColor: '#ffeed2',
    sunIntensity: 2.55,
    hemiSky: '#b4d8ff',
    hemiGround: '#cbb6a0',
    hemiIntensity: 0.95,
    exposure: 1.05,
    envIntensity: 0.55,
    cloudTop: '#fffdf7',
    cloudBottom: '#c8dcef',
  },
  global: {
    zenith: '#2b67c6',
    midSky: '#70aae9',
    horizon: '#dceaf6',
    warmHorizon: '#ffecd2',
    ground: '#cfd8e0',
    fog: '#dceaf6',
    sunColor: '#ffefd2',
    sunIntensity: 2.5,
    hemiSky: '#add4ff',
    hemiGround: '#c4b19c',
    hemiIntensity: 0.92,
    exposure: 1.06,
    envIntensity: 0.58,
    cloudTop: '#fffdf8',
    cloudBottom: '#c5dbf0',
  },
};

function buildSmoothSkyGeometry(radius: number): THREE.BufferGeometry {
  return new THREE.SphereGeometry(radius, 48, 32);
}

function buildLowPolyCloudsGeometry(topHex: string, bottomHex: string): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const topCol = new THREE.Color(topHex);
  const botCol = new THREE.Color(bottomHex);
  const tmpCol = new THREE.Color();

  let seed = 4099;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const puffBase = new THREE.IcosahedronGeometry(1, 1);
  const puffNonIndexed = puffBase.index ? puffBase.toNonIndexed() : puffBase;
  if (puffBase !== puffNonIndexed) puffBase.dispose();
  puffNonIndexed.computeVertexNormals();
  const basePos = puffNonIndexed.getAttribute('position');

  const cloudCount = 34;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const offset = new THREE.Vector3();

  for (let c = 0; c < cloudCount; c++) {
    const angle = (c / cloudCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const band = c % 2;
    const dist = (band === 0 ? 520 : 1080) + rand() * (band === 0 ? 520 : 760);
    const baseY = (band === 0 ? 310 : 450) + rand() * 145;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const cloudYaw = rand() * Math.PI * 2;
    const cloudScale = (band === 0 ? 1.0 : 1.45) * (0.85 + rand() * 0.65);

    const puffCount = 4 + Math.floor(rand() * 3);
    for (let p = 0; p < puffCount; p++) {
      const t = puffCount > 1 ? p / (puffCount - 1) - 0.5 : 0;
      const rx = (28 + rand() * 24) * cloudScale * (1 - Math.abs(t) * 0.35);
      const ry = (11 + rand() * 10) * cloudScale * (1 - Math.abs(t) * 0.45);
      const rz = (20 + rand() * 18) * cloudScale * (1 - Math.abs(t) * 0.3);

      const localX = t * 88 * cloudScale + (rand() - 0.5) * 18 * cloudScale;
      const localY = (1 - Math.abs(t) * 1.35) * 10 * cloudScale + (rand() - 0.5) * 5;
      const localZ = (rand() - 0.5) * 26 * cloudScale;

      const cosY = Math.cos(cloudYaw);
      const sinY = Math.sin(cloudYaw);
      offset.set(
        cx + localX * cosY - localZ * sinY,
        baseY + localY,
        cz + localX * sinY + localZ * cosY
      );
      quat.setFromEuler(new THREE.Euler(rand() * 0.35, rand() * Math.PI * 2, rand() * 0.35));
      scale.set(rx, ry, rz);
      mat.compose(offset, quat, scale);

      for (let i = 0; i < basePos.count; i += 3) {
        vA.fromBufferAttribute(basePos, i).applyMatrix4(mat);
        vB.fromBufferAttribute(basePos, i + 1).applyMatrix4(mat);
        vC.fromBufferAttribute(basePos, i + 2).applyMatrix4(mat);

        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        faceN.crossVectors(e1, e2).normalize();

        // Low-poly sunlit cloud shading: bright warm cream top, soft cool sky underside
        const upFactor = THREE.MathUtils.clamp(faceN.y * 0.55 + 0.52, 0, 1);
        tmpCol.copy(botCol).lerp(topCol, upFactor);

        positions.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
        normals.push(faceN.x, faceN.y, faceN.z, faceN.x, faceN.y, faceN.z, faceN.x, faceN.y, faceN.z);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }
  }

  puffNonIndexed.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

const dusk = [0x07112b,0x17294b,0x525071,0x955063].map(c=>new THREE.Color(c));
export class LowPolySky {
  readonly group = new THREE.Group();
  readonly domeMesh: THREE.Mesh;
  readonly domeMaterial: THREE.ShaderMaterial;
  private readonly cloudGroup = new THREE.Group();
  private readonly cloudMesh: THREE.Mesh;
  private readonly sunGroup = new THREE.Group();
  private readonly sunDir = new THREE.Vector3(-140, 185, 110).normalize();

  constructor() {
    const pal = SKY_PALETTES.default;
    const skyGeo = buildSmoothSkyGeometry(2650);
    this.domeMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uDay: {value:1},
        uZenith: { value: new THREE.Color(pal.zenith) },
        uMidSky: { value: new THREE.Color(pal.midSky) },
        uHorizon: { value: new THREE.Color(pal.horizon) },
        uWarmHorizon: { value: new THREE.Color(pal.warmHorizon) },
        uGround: { value: new THREE.Color(pal.ground) },
        uSunDir: { value: this.sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uDay;
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uWarmHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);

          vec3 horiz = mix(uHorizon, uWarmHorizon, pow(sunAmt, 2.6) * 0.56);
          vec3 skyUpper = mix(horiz, uMidSky, smoothstep(0.0, 0.34, h));
          skyUpper = mix(skyUpper, uZenith, smoothstep(0.22, 0.86, h));

          vec3 col = h >= 0.0
            ? skyUpper
            : mix(horiz, uGround, clamp(-h * 4.2, 0.0, 1.0));

          // Soft atmospheric Mie solar glow around the low-poly sun
          col += uDay * vec3(1.0, 0.91, 0.74) * (pow(sunAmt, 7.0) * 0.16 + pow(sunAmt, 42.0) * 0.22);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.domeMesh = new THREE.Mesh(skyGeo, this.domeMaterial);
    this.domeMesh.renderOrder = -10;
    this.domeMesh.frustumCulled = false;
    this.group.add(this.domeMesh);

    // Low-poly stylized faceted sun + warm outer halo
    const sunCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(58, 1),
      new THREE.MeshBasicMaterial({ color: '#fff8e2', fog: false, depthWrite: false })
    );
    const sunHalo = new THREE.Mesh(
      new THREE.IcosahedronGeometry(118, 1),
      new THREE.MeshBasicMaterial({
        color: '#ffe3ad',
        fog: false,
        depthWrite: false,
        transparent: true,
        opacity: 0.22,
      })
    );
    sunCore.renderOrder = -9;
    sunHalo.renderOrder = -9;
    this.sunGroup.add(sunHalo, sunCore);
    this.group.add(this.sunGroup);
    this.setSunDirection(this.sunDir);

    // Single-draw-call merged low-poly cloud ring
    const cloudGeo = buildLowPolyCloudsGeometry(pal.cloudTop, pal.cloudBottom);
    const cloudMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      fog: true,
      transparent: true,
      opacity: 0.93,
    });
    this.cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    this.cloudMesh.frustumCulled = false;
    this.cloudGroup.add(this.cloudMesh);
    this.group.add(this.cloudGroup);
  }

  setDusk(amount:number) {
    const u = this.domeMaterial.uniforms;
    const day = SKY_PALETTES.mongkok;
    u.uZenith.value.set(day.zenith).lerp(dusk[0], amount);
    u.uMidSky.value.set(day.midSky).lerp(dusk[1], amount);
    u.uHorizon.value.set(day.horizon).lerp(dusk[2], amount);
    u.uWarmHorizon.value.set(day.warmHorizon).lerp(dusk[3], amount);
    u.uGround.value.set(day.ground).lerp(dusk[2], amount);
    this.sunGroup.visible = amount < .35;
    this.cloudGroup.visible = amount < .6;
    u.uDay.value = 1-amount;
  }

  setPalette(pal: SkyPalette) {
    this.setDusk(0);
    this.domeMaterial.uniforms.uZenith.value.set(pal.zenith);
    this.domeMaterial.uniforms.uMidSky.value.set(pal.midSky);
    this.domeMaterial.uniforms.uHorizon.value.set(pal.horizon);
    this.domeMaterial.uniforms.uWarmHorizon.value.set(pal.warmHorizon);
    this.domeMaterial.uniforms.uGround.value.set(pal.ground);
  }

  setSunDirection(dir: THREE.Vector3) {
    this.sunDir.copy(dir).normalize();
    this.domeMaterial.uniforms.uSunDir.value.copy(this.sunDir);
    this.sunGroup.position.copy(this.sunDir).multiplyScalar(2250);
  }

  bakeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 24, 16);
    const envMat = this.domeMaterial.clone();
    envScene.add(new THREE.Mesh(envGeo, envMat));
    const tex = pmrem.fromScene(envScene, 0.035).texture;
    envGeo.dispose();
    envMat.dispose();
    pmrem.dispose();
    return tex;
  }

  update(dt: number, cameraPos: THREE.Vector3) {
    // Keep the sky dome and cloud ring centered horizontally on the camera
    this.group.position.set(cameraPos.x, 0, cameraPos.z);
    this.cloudGroup.rotation.y += dt * 0.0024;
  }
}
