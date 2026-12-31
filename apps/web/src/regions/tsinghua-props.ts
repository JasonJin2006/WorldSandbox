import * as THREE from 'three';
import { Shapes } from './ams-shapes';
import { bike } from './amsterdam-props';

export type ThuBuildingBox = [number, number, number, number, number]; // minX, maxX, minZ, maxZ, isHero

function hitsAnyBuilding(x: number, z: number, boxes: ThuBuildingBox[], pad = 1.6): boolean {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x >= b[0] - pad && x <= b[1] + pad && z >= b[2] - pad && z <= b[3] + pad) {
      return true;
    }
  }
  return false;
}

/**
 * Iconic Tsinghua Sundial ("行胜于言" 日晷) on the central axis south of Grand Auditorium.
 */
function buildTsinghuaSundial(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const s = new Shapes();
  // 3-tier circular stone base
  const tierMat1 = new THREE.MeshStandardMaterial({ color: '#d6d0c4', roughness: 0.82, flatShading: true });
  const tierMat2 = new THREE.MeshStandardMaterial({ color: '#dfd9ce', roughness: 0.80, flatShading: true });
  const tierMat3 = new THREE.MeshStandardMaterial({ color: '#e8e2d6', roughness: 0.78, flatShading: true });
  const t1 = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.95, 0.28, 12), tierMat1);
  t1.position.y = 0.14; t1.receiveShadow = true; t1.castShadow = true;
  const t2 = new THREE.Mesh(new THREE.CylinderGeometry(2.20, 2.38, 0.24, 12), tierMat2);
  t2.position.y = 0.40; t2.receiveShadow = true; t2.castShadow = true;
  const t3 = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.82, 0.24, 12), tierMat3);
  t3.position.y = 0.64; t3.receiveShadow = true; t3.castShadow = true;
  g.add(t1, t2, t3);
  // Carved octagonal stone pedestal ("行胜于言" plinth)
  s.box('#e6dfd2', 0, 1.24, 0, 1.05, 0.96, 1.05);
  s.box('#d5cec0', 0, 1.76, 0, 1.22, 0.16, 1.22);
  // Support cradle
  s.box('#cfc7b8', 0, 2.02, 0, 0.56, 0.42, 0.72);
  g.add(s.mesh(true));

  // Tilted stone dial disc (Beijing latitude ~40°N) + bronze gnomon needle
  const dialGroup = new THREE.Group();
  dialGroup.position.set(0, 2.34, 0);
  dialGroup.rotation.x = THREE.MathUtils.degToRad(50);

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.68, 0.12, 16),
    new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.72, flatShading: true })
  );
  disc.castShadow = true;
  disc.receiveShadow = true;
  dialGroup.add(disc);

  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.58, 0.14, 16),
    new THREE.MeshStandardMaterial({ color: '#8f6c42', roughness: 0.42, metalness: 0.55, flatShading: true })
  );
  dialGroup.add(ring);

  const gnomon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.032, 0.92, 6),
    new THREE.MeshStandardMaterial({ color: '#7a5a32', roughness: 0.36, metalness: 0.7 })
  );
  gnomon.castShadow = true;
  dialGroup.add(gnomon);

  g.add(dialGroup);
  g.position.set(x, 0, z);
  return g;
}

/**
 * White-marble arched stone bridge & carved balustrades over 校河 (万泉河) south of 二校门.
 */
function buildXiaoHeBridge(x: number, z: number, spanZ = 11.5, widthX = 11.0): THREE.Group {
  const g = new THREE.Group();
  const s = new Shapes();
  // Granite bridge deck slightly arched above river
  s.box('#d8d2c6', 0, 0.18, 0, widthX, 0.36, spanZ);
  s.box('#cbc4b7', 0, 0.38, 0, widthX - 0.6, 0.08, spanZ - 0.4);
  // White-marble balustrades on East & West sides
  for (const side of [-1, 1]) {
    const bx = side * (widthX * 0.5 - 0.34);
    // Top & bottom rails
    s.box('#ece8df', bx, 0.52, 0, 0.34, 0.22, spanZ);
    s.box('#f2eee6', bx, 1.16, 0, 0.30, 0.16, spanZ);
    // Carved stone infill panels
    s.box('#e6e1d6', bx, 0.84, 0, 0.18, 0.46, spanZ - 0.6);
    // Lotus-cap bridge posts
    const posts = 6;
    for (let i = 0; i <= posts; i++) {
      const pz = -spanZ * 0.5 + (i / posts) * spanZ;
      s.box('#f2eee6', bx, 0.92, pz, 0.42, 1.08, 0.42);
      s.box('#faf7f0', bx, 1.54, pz, 0.28, 0.22, 0.28);
    }
  }
  g.add(s.mesh(true));
  g.position.set(x, 0, z);
  return g;
}

/**
 * Classic Tsinghua double-globe cast-iron campus lamp post.
 */
function addTsinghuaLamp(s: Shapes, x: number, z: number, yaw = 0) {
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  s.bar('#2d3339', [x, 0, z], [x, 0.64, z], 0.24);
  s.bar('#353c44', [x, 0.6, z], [x, 3.95, z], 0.095);
  // Crossbar arm
  s.box('#2d3339', x, 3.92, z, Math.abs(c) > 0.5 ? 1.12 : 0.12, 0.08, Math.abs(c) > 0.5 ? 0.12 : 1.12);
  // Twin warm-white lantern globes
  for (const side of [-0.52, 0.52]) {
    const gx = x + c * side;
    const gz = z + sn * side;
    s.box('#fff3d4', gx, 4.16, gz, 0.30, 0.34, 0.30);
    s.box('#2d3339', gx, 4.38, gz, 0.36, 0.08, 0.36);
  }
}

/**
 * Campus timber-and-cast-iron bench.
 */
function addCampusBench(s: Shapes, x: number, z: number, facingX: boolean) {
  if (facingX) {
    s.box('#8d5d3c', x, 0.48, z, 0.52, 0.09, 1.85);
    s.box('#7d5033', x + 0.22, 0.78, z, 0.09, 0.46, 1.85);
    s.box('#2f353b', x, 0.24, z - 0.72, 0.48, 0.44, 0.10);
    s.box('#2f353b', x, 0.24, z + 0.72, 0.48, 0.44, 0.10);
  } else {
    s.box('#8d5d3c', x, 0.48, z, 1.85, 0.09, 0.52);
    s.box('#7d5033', x, 0.78, z + 0.22, 1.85, 0.46, 0.09);
    s.box('#2f353b', x - 0.72, 0.24, z, 0.10, 0.44, 0.48);
    s.box('#2f353b', x + 0.72, 0.24, z, 0.10, 0.44, 0.48);
  }
}

/**
 * Tsinghua purple-accented campus wayfinding sign / noticeboard.
 */
function addCampusBoard(s: Shapes, x: number, z: number, alongZ = false) {
  const w = alongZ ? 0.16 : 2.3;
  const d = alongZ ? 2.3 : 0.16;
  const pw = alongZ ? 0.22 : 2.55;
  const pd = alongZ ? 2.55 : 0.22;
  // Legs
  s.box('#3b3f46', x - (alongZ ? 0 : 0.95), 0.75, z - (alongZ ? 0.95 : 0), 0.12, 1.5, 0.12);
  s.box('#3b3f46', x + (alongZ ? 0 : 0.95), 0.75, z + (alongZ ? 0.95 : 0), 0.12, 1.5, 0.12);
  // Board frame & glass poster panel
  s.box('#5a2666', x, 1.75, z, w + 0.08, 1.25, d + 0.08);
  s.box('#f2eee6', x, 1.75, z, w + 0.12, 1.02, d + 0.12);
  // Little eaves canopy
  s.box('#4a2055', x, 2.48, z, pw, 0.16, pd);
}

/**
 * Build Amsterdam-grade Tsinghua campus streetscape:
 *   - Tsinghua Sundial (日晷) & 校河 white-marble bridge
 *   - Double-globe campus lamp posts, benches, noticeboards, stone bollards, flowerbeds
 *   - Parked campus bicycle racks & bikes outside major halls
 *   - Multi-species instanced campus flora (Ginkgo, Pine/Cypress, Weeping Willow, Broadleaf Shade)
 */
export function buildTsinghuaStreetscape(buildingBoxes: ThuBuildingBox[]): THREE.Group {
  const group = new THREE.Group();
  let seed = 202604;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // 1. Hero Campus Micro-Landmarks: 日晷 (Sundial) + 二校门校河石桥 (Bridge)
  group.add(buildTsinghuaSundial(0, -242));
  group.add(buildXiaoHeBridge(0, 31, 11.5, 11.5));
  // Secondary footbridge east toward 清华学堂
  group.add(buildXiaoHeBridge(64, 19, 9.5, 6.2));

  // 2. Street Furniture (merged static Shapes mesh for 1 draw call!)
  const props = new Shapes();

  // Central Axis (二校门 -> 大礼堂) double-globe lamp posts, benches & flowerbeds
  for (let z = 22; z >= -268; z -= 22) {
    if (Math.abs(z) < 10) continue;
    addTsinghuaLamp(props, -11.5, z, 0);
    addTsinghuaLamp(props, 11.5, z, 0);
    if (z < -40 && z > -240 && Math.abs(z) % 44 < 22) {
      addCampusBench(props, -13.2, z + 6, true);
      addCampusBench(props, 13.2, z + 6, true);
    }
  }

  // Tsinghua Road (清华路, z ≈ -4, East-West from x = -110 to x = 620)
  for (let x = -100; x <= 620; x += 28) {
    if (Math.abs(x) < 16) continue;
    if (!hitsAnyBuilding(x, -10.5, buildingBoxes, 1.5)) addTsinghuaLamp(props, x, -10.5, Math.PI * 0.5);
    if (!hitsAnyBuilding(x, 4.5, buildingBoxes, 1.5)) addTsinghuaLamp(props, x, 4.5, Math.PI * 0.5);
  }

  // Xuetang Road (学堂路, x ≈ 296, North-South from z = 30 to z = -1050)
  for (let z = 20; z >= -980; z -= 34) {
    if (!hitsAnyBuilding(286, z, buildingBoxes, 1.5)) addTsinghuaLamp(props, 286, z, 0);
    if (!hitsAnyBuilding(308, z, buildingBoxes, 1.5)) addTsinghuaLamp(props, 308, z, 0);
  }

  // Stone bollards & flowerbeds flanking 二校门 plaza
  for (const sx of [-9.2, -7.4, 7.4, 9.2]) {
    props.bar('#dfd9ce', [sx, 0, 6.2], [sx, 0.84, 6.2], 0.24);
    props.bar('#dfd9ce', [sx, 0, -6.2], [sx, 0.84, -6.2], 0.24);
  }
  // Low manicured boxwood/bauhinia hedges framing the Grand Auditorium lawn
  for (let z = -110; z >= -230; z -= 18) {
    props.box('#4e7d47', -16.5, 0.42, z, 1.1, 0.84, 10.5);
    props.box('#4e7d47', 16.5, 0.42, z, 1.1, 0.84, 10.5);
  }
  // Campus noticeboards near major junctions
  const boards: Array<[number, number, boolean]> = [
    [16.5, -24, true],
    [-16.5, -148, true],
    [40, -130, false],
    [282, -92, true],
    [390, -126, false],
    [622, -78, true],
  ];
  for (const [bx, bz, alongZ] of boards) {
    if (!hitsAnyBuilding(bx, bz, buildingBoxes, 1.2)) addCampusBoard(props, bx, bz, alongZ);
  }

  group.add(props.mesh(true));

  // 3. Parked Campus Bicycles (iconic Tsinghua bike clusters outside teaching halls & libraries!)
  const bikeZones: Array<{ x: number; z: number; count: number; yaw: number; stepX: number; stepZ: number }> = [
    { x: 35, z: -130, count: 9, yaw: 0, stepX: 1.05, stepZ: 0 }, // 清华学堂南侧
    { x: -30, z: -168, count: 8, yaw: Math.PI * 0.5, stepX: 0, stepZ: -1.05 }, // 科学馆东侧
    { x: 24, z: -312, count: 8, yaw: Math.PI * 0.5, stepX: 0, stepZ: -1.05 }, // 大礼堂东侧
    { x: -12, z: -342, count: 9, yaw: 0, stepX: 1.05, stepZ: 0 }, // 老馆南侧
    { x: 422, z: -146, count: 10, yaw: 0, stepX: 1.05, stepZ: 0 }, // 六教南广场
    { x: 378, z: -34, count: 8, yaw: 0, stepX: 1.05, stepZ: 0 }, // 新清华学堂前
    { x: 306, z: -322, count: 9, yaw: 0, stepX: 1.05, stepZ: 0 }, // 人文社科图书馆
    { x: 626, z: -98, count: 10, yaw: Math.PI * 0.5, stepX: 0, stepZ: -1.05 }, // 主楼西侧
  ];
  const bikePalette = ['#e6b800', '#2b7de9', '#4aa854', '#d64545', '#3d4550', '#7b3fa0', '#e07a38'];
  const bikeShapes = new Shapes();
  for (const bz of bikeZones) {
    for (let i = 0; i < bz.count; i++) {
      const px = bz.x + bz.stepX * i;
      const pz = bz.z + bz.stepZ * i;
      if (hitsAnyBuilding(px, pz, buildingBoxes, 0.8)) continue;
      const b = new Shapes();
      bike(b, bikePalette[(i + Math.floor(rand() * 7)) % bikePalette.length]);
      const mesh = b.mesh(false);
      mesh.position.set(px, 0.04, pz);
      mesh.rotation.y = bz.yaw + (rand() - 0.5) * 0.16;
      group.add(mesh);
    }
    // Simple metal rack rail under each zone
    const len = bz.count * 1.05;
    bikeShapes.box(
      '#6d737a',
      bz.x + bz.stepX * (bz.count - 1) * 0.5,
      0.08,
      bz.z + bz.stepZ * (bz.count - 1) * 0.5,
      bz.stepX !== 0 ? len : 0.16,
      0.12,
      bz.stepZ !== 0 ? len : 0.16
    );
  }
  group.add(bikeShapes.mesh(false));

  // 4. Multi-Species Campus Vegetation (Ginkgo, Ancient Pines, Weeping Willows, Broadleaf Shade Trees)
  type TreeKind = 'ginkgo' | 'pine' | 'willow' | 'shade';
  const trees: Array<{ x: number; z: number; sc: number; kind: TreeKind; rot: number }> = [];

  const pushTree = (x: number, z: number, sc: number, kind: TreeKind) => {
    if (hitsAnyBuilding(x, z, buildingBoxes, 2.8)) return;
    trees.push({ x, z, sc, kind, rot: rand() * Math.PI * 2 });
  };

  // (a) Iconic Tsinghua Ginkgo Avenue (银杏大道) flanking 二校门 -> 大礼堂 & 清华路
  for (let z = 54; z >= -262; z -= 13.5) {
    if (Math.abs(z) < 9 || (z > 22 && z < 40)) continue;
    const kind: TreeKind = z > -95 ? 'ginkgo' : z % 27 < 14 ? 'ginkgo' : 'shade';
    pushTree(-15.2 + (rand() - 0.5) * 1.2, z, 0.95 + rand() * 0.32, kind);
    pushTree(15.2 + (rand() - 0.5) * 1.2, z, 0.95 + rand() * 0.32, kind);
  }
  for (let x = -95; x <= 610; x += 17) {
    if (Math.abs(x) < 18) continue;
    pushTree(x, -14.5 + (rand() - 0.5) * 1.2, 0.9 + rand() * 0.35, x < 240 ? 'ginkgo' : 'shade');
    pushTree(x, 9.5 + (rand() - 0.5) * 1.2, 0.9 + rand() * 0.35, x < 240 ? 'ginkgo' : 'shade');
  }
  // Xuetang Road (学堂路) broadleaf shade avenue
  for (let z = 25; z >= -1020; z -= 20) {
    pushTree(281, z, 0.95 + rand() * 0.35, 'shade');
    pushTree(314, z, 0.95 + rand() * 0.35, 'shade');
  }

  // (b) Ancient Pines & Cypresses (苍松古柏) framing 二校门, 科学馆, 清华学堂, 大礼堂 & 老馆
  const pineSpots: Array<[number, number, number]> = [
    [-11, -7, 1.15], [11, -7, 1.15], [-12, 8, 1.05], [12, 8, 1.05],
    [-22, -264, 1.3], [22, -264, 1.3], [-24, -305, 1.25], [24, -305, 1.25],
    [34, -150, 1.15], [34, -176, 1.2], [-26, -196, 1.15], [-26, -218, 1.1],
    [-52, -370, 1.2], [118, -370, 1.2],
  ];
  for (const [x, z, sc] of pineSpots) pushTree(x, z, sc, 'pine');

  // (c) Weeping Willows (校河垂柳) along 万泉河 riverbanks
  const willowSpots: Array<[number, number]> = [
    [-76, 60], [-56, 48], [-38, 39], [-20, 34], [18, 28], [36, 25],
    [52, 22], [78, 18], [98, 15], [118, 12], [-44, 52], [-18, 25],
  ];
  for (const [x, z] of willowSpots) pushTree(x, z, 1.0 + rand() * 0.3, 'willow');

  // (d) Campus woodland groves filling parks and courtyards
  for (let i = 0; i < 240; i++) {
    const tx = -420 + rand() * 1450;
    const tz = 190 - rand() * 1350;
    if (Math.abs(tx) < 20 && tz < 60 && tz > -320) continue;
    const r = rand();
    const kind: TreeKind = r < 0.25 ? 'ginkgo' : r < 0.42 ? 'pine' : 'shade';
    pushTree(tx, tz, 0.85 + rand() * 0.52, kind);
  }

  // Build instanced multi-tier trunks & canopies per species
  const tmp = new THREE.Object3D();
  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.30, 4.6, 6),
    new THREE.MeshLambertMaterial(),
    trees.length
  );
  const pineList = trees.filter((t) => t.kind === 'pine');
  const broadList = trees.filter((t) => t.kind !== 'pine');

  trees.forEach((t, i) => {
    tmp.position.set(t.x, 2.0 * t.sc, t.z);
    tmp.scale.set(t.sc, t.sc, t.sc);
    tmp.rotation.set(0, t.rot, 0);
    tmp.updateMatrix();
    trunkMesh.setMatrixAt(i, tmp.matrix);
    trunkMesh.setColorAt(i, new THREE.Color(t.kind === 'pine' ? '#5c463b' : '#735847'));
  });
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  group.add(trunkMesh);

  // Broadleaf / Ginkgo / Willow: 2 stacked organic faceted foliage clusters for rich silhouette!
  const lowerCrown = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(2.65, 0),
    new THREE.MeshLambertMaterial(),
    broadList.length
  );
  const upperCrown = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1.95, 0),
    new THREE.MeshLambertMaterial(),
    broadList.length
  );
  const ginkgoPal = ['#e2b842', '#d7a836', '#c9b445', '#d9bc4a'];
  const shadePal = ['#6a944c', '#5c8747', '#789e52', '#557d48'];
  const willowPal = ['#87ad5c', '#79a154', '#94b665'];

  broadList.forEach((t, i) => {
    const pal = t.kind === 'ginkgo' ? ginkgoPal : t.kind === 'willow' ? willowPal : shadePal;
    const baseCol = new THREE.Color(pal[i % pal.length]);
    const topCol = baseCol.clone().offsetHSL(0, 0.03, 0.06);
    const yMul = t.kind === 'willow' ? 0.92 : 1.15;

    tmp.position.set(t.x, 5.1 * t.sc, t.z);
    tmp.scale.set(t.sc * 1.12, t.sc * yMul, t.sc * 1.08);
    tmp.rotation.set(0.1, t.rot, 0.06);
    tmp.updateMatrix();
    lowerCrown.setMatrixAt(i, tmp.matrix);
    lowerCrown.setColorAt(i, baseCol);

    tmp.position.set(t.x + Math.cos(t.rot) * 0.45 * t.sc, 6.8 * t.sc, t.z + Math.sin(t.rot) * 0.45 * t.sc);
    tmp.scale.set(t.sc * 0.92, t.sc * (t.kind === 'willow' ? 0.85 : 1.05), t.sc * 0.92);
    tmp.rotation.set(-0.08, t.rot + 1.2, 0.05);
    tmp.updateMatrix();
    upperCrown.setMatrixAt(i, tmp.matrix);
    upperCrown.setColorAt(i, topCol);
  });
  lowerCrown.castShadow = true;
  lowerCrown.receiveShadow = true;
  upperCrown.castShadow = true;
  upperCrown.receiveShadow = true;
  group.add(lowerCrown, upperCrown);

  // Ancient Pines: 2-tier faceted cones in deep evergreen
  if (pineList.length > 0) {
    const pineBot = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.5, 4.6, 7),
      new THREE.MeshLambertMaterial(),
      pineList.length
    );
    const pineTop = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.85, 3.8, 7),
      new THREE.MeshLambertMaterial(),
      pineList.length
    );
    const pineCol1 = new THREE.Color('#395c3c');
    const pineCol2 = new THREE.Color('#446b46');
    pineList.forEach((t, i) => {
      tmp.position.set(t.x, 4.8 * t.sc, t.z);
      tmp.scale.set(t.sc, t.sc, t.sc);
      tmp.rotation.set(0, t.rot, 0);
      tmp.updateMatrix();
      pineBot.setMatrixAt(i, tmp.matrix);
      pineBot.setColorAt(i, pineCol1);

      tmp.position.set(t.x, 7.2 * t.sc, t.z);
      tmp.scale.set(t.sc, t.sc, t.sc);
      tmp.rotation.set(0, t.rot + 0.5, 0);
      tmp.updateMatrix();
      pineTop.setMatrixAt(i, tmp.matrix);
      pineTop.setColorAt(i, pineCol2);
    });
    pineBot.castShadow = true;
    pineBot.receiveShadow = true;
    pineTop.castShadow = true;
    pineTop.receiveShadow = true;
    group.add(pineBot, pineTop);
  }

  return group;
}
