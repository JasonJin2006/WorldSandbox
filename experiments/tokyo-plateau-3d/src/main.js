import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TilesRenderer } from '3d-tiles-renderer';
import { ReorientationPlugin, GLTFExtensionsPlugin } from '3d-tiles-renderer/plugins';

const TILESET_URL =
  'https://assets.cms.plateau.reearth.io/assets/2f/d4f9a7-13ad-43cb-b984-033803199eab/13104_shinjuku-ku_pref_2025_citygml_1_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json';

// ---------- Style & Time presets ----------
const STYLE_PRESETS = {
  clay: {
    name: '微缩建筑',
    pixel: false,
    outlines: false,
    buildingColor: '#ede8df',
    outlineColor: '#3a3430',
    groundColor: '#c7c9bf',
    roughness: 0.88,
    metalness: 0.04,
    emissive: '#000000',
    emissiveInt: 0,
    useToon: false,
    defaultTime: null,
  },
  toon: {
    name: '柔和卡通',
    pixel: false,
    outlines: true,
    buildingColor: '#f7ece0',
    outlineColor: '#312838',
    groundColor: '#b7d7b4',
    roughness: 1.0,
    metalness: 0.0,
    emissive: '#000000',
    emissiveInt: 0,
    useToon: true,
    defaultTime: null,
  },
  cyber: {
    name: '赛博朋克',
    pixel: false,
    outlines: true,
    buildingColor: '#1b2136',
    outlineColor: '#2de2e6',
    groundColor: '#0e1120',
    roughness: 0.45,
    metalness: 0.35,
    emissive: '#101836',
    emissiveInt: 0.4,
    useToon: false,
    useCyberShader: true,
    defaultTime: 'night',
  },
  pixel: {
    name: '复古像素',
    pixel: true,
    outlines: true,
    buildingColor: '#d4cab6',
    outlineColor: '#38302e',
    groundColor: '#8d967c',
    roughness: 0.92,
    metalness: 0.0,
    emissive: '#000000',
    emissiveInt: 0,
    useToon: true,
    defaultTime: 'dusk',
  },
};

const TIME_PRESETS = {
  morning: { sky: '#cfe3f5', fog: '#d7e6f2', fogD: 0.00014, hemiSky: '#e4f2ff', hemiGround: '#877f70', hemiInt: 0.95, sunCol: '#ffe6c2', sunInt: 1.9, sunPos: [600, 420, 450] },
  noon:    { sky: '#a9cef2', fog: '#c7dff5', fogD: 0.00012, hemiSky: '#edf6ff', hemiGround: '#8a8d82', hemiInt: 0.95, sunCol: '#fff9ed', sunInt: 2.3, sunPos: [420, 950, 500] },
  dusk:    { sky: '#e6a57c', fog: '#d69c7e', fogD: 0.00018, hemiSky: '#ffd2b2', hemiGround: '#4a4152', hemiInt: 0.72, sunCol: '#ff9654', sunInt: 1.85, sunPos: [-750, 240, 320] },
  night:   { sky: '#0c1122', fog: '#111830', fogD: 0.00022, hemiSky: '#3b4e82', hemiGround: '#0d1020', hemiInt: 0.65, sunCol: '#7ca8ff', sunInt: 0.85, sunPos: [-400, 620, -400] },
};

// ---------- Renderer / Scene / Camera ----------
const canvas = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 2, 18000);
camera.position.set(540, 320, 620);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 40;
controls.maxDistance = 12000;
controls.target.set(0, 60, 0);

// Lights
const hemiLight = new THREE.HemisphereLight('#edf6ff', '#8a8d82', 0.95);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff9ed', 2.25);
sunLight.position.set(420, 950, 500);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 50;
sunLight.shadow.camera.far = 3600;
const sb = 1100;
sunLight.shadow.camera.left = -sb;
sunLight.shadow.camera.right = sb;
sunLight.shadow.camera.top = sb;
sunLight.shadow.camera.bottom = -sb;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// Ground plane (clean urban base under the buildings)
const groundMat = new THREE.MeshStandardMaterial({ color: '#c7c9bf', roughness: 0.96, side: THREE.DoubleSide });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -2;
ground.receiveShadow = true;
scene.add(ground);

// Subtle street grid helper for cyberpunk/scale reading
const gridHelper = new THREE.GridHelper(4000, 80, '#2de2e6', '#1e2742');
gridHelper.position.y = -1.2;
gridHelper.visible = false;
scene.add(gridHelper);

// ---------- Shared Materials ----------
function buildCyberMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color('#161c30') },
      uCyan: { value: new THREE.Color('#2de2e6') },
      uPink: { value: new THREE.Color('#ff3e9e') },
      uWarm: { value: new THREE.Color('#ffd166') },
      uFogColor: { value: new THREE.Color('#111830') },
      uFogDensity: { value: 0.00055 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uCyan;
      uniform vec3 uPink;
      uniform vec3 uWarm;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        float isSide = 1.0 - abs(n.y);
        float light = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.4, 0.9, 0.3))), 0.0);
        vec3 col = uBaseColor * light;

        // Procedural glowing window grid on vertical faces
        if (isSide > 0.35) {
          float u = abs(n.x) > abs(n.z) ? vWorldPos.z : vWorldPos.x;
          vec2 cell = vec2(u / 4.2, vWorldPos.y / 3.8);
          vec2 f = fract(cell);
          vec2 id = floor(cell);
          float h = hash(id);
          float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.24, f.y) * step(f.y, 0.78);
          if (win > 0.5 && h > 0.56) {
            vec3 glow = h > 0.86 ? uPink : (h > 0.7 ? uCyan : uWarm);
            col += glow * (0.55 + 0.55 * step(0.8, h));
          }
        } else if (vWorldPos.y > 45.0) {
          // Slight glowing rooftop accent on tall towers
          col += uCyan * 0.14;
        }

        // Exponential fog
        float dist = length(vWorldPos - cameraPosition);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

let currentStyleKey = 'clay';
let currentTimeKey = 'noon';
const managedMeshes = new Set(); // tracked tile meshes
const cyberMat = buildCyberMaterial();

function makeBuildingMaterial(styleKey) {
  const st = STYLE_PRESETS[styleKey];
  if (st.useCyberShader) return cyberMat;
  if (st.useToon) {
    return new THREE.MeshToonMaterial({ color: st.buildingColor });
  }
  return new THREE.MeshStandardMaterial({
    color: st.buildingColor,
    roughness: st.roughness,
    metalness: st.metalness,
    emissive: st.emissive,
    emissiveIntensity: st.emissiveInt,
  });
}

let sharedBuildingMat = makeBuildingMaterial(currentStyleKey);
let sharedOutlineMat = new THREE.LineBasicMaterial({
  color: STYLE_PRESETS[currentStyleKey].outlineColor,
  transparent: true,
  opacity: 0.55,
});

function styleMesh(mesh) {
  mesh.material = sharedBuildingMat;
  mesh.castShadow = !STYLE_PRESETS[currentStyleKey].useCyberShader;
  mesh.receiveShadow = true;

  let outline = mesh.userData._outline;
  if (STYLE_PRESETS[currentStyleKey].outlines) {
    if (!outline) {
      const edges = new THREE.EdgesGeometry(mesh.geometry, 24);
      outline = new THREE.LineSegments(edges, sharedOutlineMat);
      mesh.add(outline);
      mesh.userData._outline = outline;
    }
    outline.material = sharedOutlineMat;
    outline.visible = true;
  } else if (outline) {
    outline.visible = false;
  }
}

function updateRendererResolution() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isPixel = STYLE_PRESETS[currentStyleKey].pixel;
  canvas.classList.toggle('pixelated', isPixel);
  if (isPixel) {
    renderer.setPixelRatio(1);
    renderer.setSize(Math.max(320, Math.round(w / 2.6)), Math.max(180, Math.round(h / 2.6)), false);
  } else {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
  }
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function applyStyle(styleKey) {
  currentStyleKey = styleKey;
  const st = STYLE_PRESETS[styleKey];
  sharedBuildingMat = makeBuildingMaterial(styleKey);
  sharedOutlineMat = new THREE.LineBasicMaterial({
    color: st.outlineColor,
    transparent: true,
    opacity: st.useCyberShader ? 0.72 : 0.58,
  });
  groundMat.color.set(st.groundColor);
  gridHelper.visible = Boolean(st.useCyberShader);
  updateRendererResolution();

  managedMeshes.forEach(styleMesh);

  if (st.defaultTime) {
    setActiveBtn('time-btns', 'time', st.defaultTime);
    applyTime(st.defaultTime);
  }
}

function applyTime(timeKey) {
  currentTimeKey = timeKey;
  const tp = TIME_PRESETS[timeKey];
  scene.background = new THREE.Color(tp.sky);
  scene.fog = new THREE.FogExp2(tp.fog, tp.fogD);
  hemiLight.color.set(tp.hemiSky);
  hemiLight.groundColor.set(tp.hemiGround);
  hemiLight.intensity = tp.hemiInt;
  sunLight.color.set(tp.sunCol);
  sunLight.intensity = tp.sunInt;
  sunLight.position.set(...tp.sunPos);
  cyberMat.uniforms.uFogColor.value.set(tp.fog);
  cyberMat.uniforms.uFogDensity.value = tp.fogD;
}

// ---------- PLATEAU 3D Tiles ----------
const statusEl = document.getElementById('status');
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');

const tiles = new TilesRenderer(TILESET_URL);
tiles.errorTarget = 8; // good balance of crisp LOD2 detail vs fast load
tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader }));
// Pin Nishi-Shinjuku (Tokyo Metropolitan Government Building) directly to (0, 0, 0) with +Y strictly up
tiles.registerPlugin(new ReorientationPlugin({
  lat: THREE.MathUtils.degToRad(35.6896),
  lon: THREE.MathUtils.degToRad(139.6917),
  height: 55,
  recenter: true,
}));
tiles.setCamera(camera);
tiles.setResolutionFromRenderer(camera, renderer);
scene.add(tiles.group);

let loadedTiles = 0;

function setViewPreset(v) {
  if (v === 'street') {
    camera.position.set(220, 110, 290);
    controls.target.set(0, 45, 0);
  } else if (v === 'hero') {
    camera.position.set(540, 320, 620);
    controls.target.set(0, 60, 0);
  } else if (v === 'aerial') {
    camera.position.set(220, 1150, 920);
    controls.target.set(0, 10, 0);
  }
  controls.update();
}

tiles.addEventListener('load-model', ({ scene: modelScene }) => {
  loadedTiles += 1;
  modelScene.traverse((obj) => {
    if (obj.isMesh) {
      managedMeshes.add(obj);
      styleMesh(obj);
    }
  });
  statusEl.textContent = `新宿 LOD2 · 已加载 ${loadedTiles} 个瓦片（${managedMeshes.size} 个建筑块）`;
});

tiles.addEventListener('dispose-model', ({ scene: modelScene }) => {
  modelScene.traverse((obj) => {
    if (obj.isMesh) {
      managedMeshes.delete(obj);
    }
  });
});

// Center on a nice ground offset once the first bounding sphere is ready
let centeredOnce = false;
tiles.addEventListener('load-tile-set', () => {
  if (!centeredOnce) {
    centeredOnce = true;
    statusEl.textContent = '已连接 PLATEAU，正在流式加载新宿 LOD2 建筑…';
  }
});

// ---------- UI helpers ----------
function setActiveBtn(containerId, attr, value) {
  const el = document.getElementById(containerId);
  el.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('active', b.dataset[attr] === value);
  });
}

function bindButtons(containerId, attr, onSelect) {
  const el = document.getElementById(containerId);
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    setActiveBtn(containerId, attr, btn.dataset[attr]);
    onSelect(btn.dataset[attr]);
  });
}

bindButtons('style-btns', 'style', applyStyle);
bindButtons('time-btns', 'time', applyTime);
bindButtons('view-btns', 'view', setViewPreset);

const hud = document.getElementById('hud');
const toggleBtn = document.getElementById('toggle-hud');
toggleBtn.addEventListener('click', () => {
  const hidden = hud.classList.toggle('hidden');
  toggleBtn.textContent = hidden ? '显示面板' : '隐藏面板';
});

window.addEventListener('resize', () => {
  updateRendererResolution();
  tiles.setResolutionFromRenderer(camera, renderer);
});

// Init
applyTime('noon');
applyStyle('clay');

// ---------- Loop ----------
const fpsEl = document.getElementById('fps');
let last = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  controls.update();
  camera.updateMatrixWorld();
  tiles.setResolutionFromRenderer(camera, renderer);
  tiles.update();

  renderer.render(scene, camera);

  fpsAcc += dt;
  fpsFrames += 1;
  if (fpsAcc >= 0.4) {
    fpsEl.textContent = `${Math.round(fpsFrames / fpsAcc)} fps`;
    fpsAcc = 0;
    fpsFrames = 0;
  }
}

requestAnimationFrame(animate);
