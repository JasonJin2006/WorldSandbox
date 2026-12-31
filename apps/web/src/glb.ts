import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export interface ParsedGlbGeometry {
  positions: Float32Array;
  colors?: Float32Array; // linear RGB per vertex (harmonized to WorldSandbox palette)
  tris: number;
  hasVertexColors: boolean;
}

export interface BuildingConstraint {
  id: string;
  anchor: [number, number, number];
  parts: string[];
  originalPositions: Float32Array;
}

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VERTS = 60000; // 20,000 tris

/**
 * Gently wash arbitrary linear RGB vertex color into WorldSandbox's cohesive low-poly gamut:
 * prevents neon/oversaturated uploads while preserving architectural contrast (brick, cream trim, dark glass, roof).
 */
function washColorLinear(r: number, g: number, b: number): [number, number, number] {
  const cr = Math.max(0.015, Math.min(0.95, r));
  const cg = Math.max(0.015, Math.min(0.95, g));
  const cb = Math.max(0.015, Math.min(0.95, b));
  const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
  // Slightly tame saturation (0.85x) and blend 6% warm daylight harmony
  const sat = 0.88;
  const nr = lum + (cr - lum) * sat;
  const ng = lum + (cg - lum) * sat;
  const nb = lum + (cb - lum) * sat;
  return [
    Math.min(0.95, nr * 0.96 + 0.032),
    Math.min(0.95, ng * 0.96 + 0.028),
    Math.min(0.95, nb * 0.96 + 0.024),
  ];
}

export async function exportBuildingGlb(
  b: { id: string; anchor: [number, number, number]; parts: string[] },
  geometry: THREE.BufferGeometry
) {
  const clone = geometry.clone();
  clone.deleteAttribute('facade');
  clone.deleteAttribute('sem');
  const mesh = new THREE.Mesh(clone, new THREE.MeshStandardMaterial({ vertexColors: !!clone.attributes.color }));
  mesh.name = b.id;
  mesh.userData = {
    id: b.id,
    anchor: b.anchor,
    parts: b.parts,
    source: '© 3DBAG by tudelft3d and 3DGI (CC BY 4.0) | WorldSandbox export',
  };
  const bytes = (await new GLTFExporter().parseAsync(mesh, { binary: true })) as ArrayBuffer;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
  link.download = `${b.id}.glb`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  clone.dispose();
  (mesh.material as THREE.Material).dispose();
}

/**
 * Strictly parses an uncompressed embedded GLB 2.0 buffer.
 * Reads POSITION + optional COLOR_0 (f32 / u16 / u8 normalized RGB or RGBA),
 * validates bounds/grounding/ID, and washes vertex colors to match WorldSandbox aesthetics.
 */
export function parseAndValidateGlb(buf: ArrayBuffer, b: BuildingConstraint): ParsedGlbGeometry {
  const fail = (msg: string): never => {
    throw new Error(msg);
  };
  if (buf.byteLength > MAX_BYTES) fail('GLB 上限 4 MB');
  if (buf.byteLength < 28) fail('GLB 文件不完整');

  const d = new DataView(buf);
  const u = (i: number) => d.getUint32(i, true);
  if (u(0) !== 0x46546c67 || u(4) !== 2 || u(8) !== buf.byteLength || u(16) !== 0x4e4f534a) {
    fail('请使用标准 GLB 2.0 格式');
  }

  const jsonLen = u(12);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binStart = 28 + jsonLen;
  if (u(binStart - 4) !== 0x004e4942 || json.buffers?.[0]?.uri || json.extensionsRequired?.length) {
    fail('仅支持内嵌、无压缩的静态 GLB');
  }

  function makePosReader(accIdx: number) {
    const a = json.accessors[accIdx];
    const v = json.bufferViews[a.bufferView];
    if (!a || !v || a.sparse || v.buffer !== 0 || a.componentType !== 5126 || a.type !== 'VEC3' || a.count > MAX_VERTS) {
      fail('不支持的 POSITION 顶点数据');
    }
    const stride = v.byteStride || 12;
    const offset = binStart + (v.byteOffset || 0) + (a.byteOffset || 0);
    return (j: number) => {
      if (j >= a.count) fail('顶点索引越界');
      const o = offset + j * stride;
      return [d.getFloat32(o, true), d.getFloat32(o + 4, true), d.getFloat32(o + 8, true)] as [number, number, number];
    };
  }

  function makeIndexReader(accIdx: number) {
    const a = json.accessors[accIdx];
    const v = json.bufferViews[a.bufferView];
    const ct = a.componentType;
    if (!a || !v || a.sparse || v.buffer !== 0 || a.type !== 'SCALAR' || ![5125, 5123, 5121].includes(ct)) {
      fail('不支持的索引格式');
    }
    const elemSize = ct === 5125 ? 4 : ct === 5123 ? 2 : 1;
    const stride = v.byteStride || elemSize;
    const offset = binStart + (v.byteOffset || 0) + (a.byteOffset || 0);
    return (j: number) => {
      if (j >= a.count) fail('索引越界');
      const o = offset + j * stride;
      if (ct === 5125) return d.getUint32(o, true);
      if (ct === 5123) return d.getUint16(o, true);
      return d.getUint8(o);
    };
  }

  function makeColorReader(accIdx: number | undefined): ((j: number) => [number, number, number]) | null {
    if (accIdx === undefined) return null;
    const a = json.accessors[accIdx];
    const v = json.bufferViews[a.bufferView];
    if (!a || !v || a.sparse || v.buffer !== 0) return null;
    const comps = a.type === 'VEC4' ? 4 : a.type === 'VEC3' ? 3 : 0;
    if (!comps) return null;
    const ct = a.componentType;
    const elemSize = ct === 5126 ? 4 : ct === 5123 ? 2 : ct === 5121 ? 1 : 0;
    if (!elemSize) return null;
    const stride = v.byteStride || comps * elemSize;
    const offset = binStart + (v.byteOffset || 0) + (a.byteOffset || 0);
    return (j: number) => {
      if (j >= a.count) return [0.72, 0.56, 0.45];
      const o = offset + j * stride;
      if (ct === 5126) {
        return washColorLinear(d.getFloat32(o, true), d.getFloat32(o + 4, true), d.getFloat32(o + 8, true));
      }
      const div = ct === 5123 ? 65535 : 255;
      const getv = (k: number) => (ct === 5123 ? d.getUint16(o + k * 2, true) : d.getUint8(o + k)) / div;
      return washColorLinear(getv(0), getv(1), getv(2));
    };
  }

  const posOut: number[] = [];
  const colOut: number[] = [];
  let anyVertexColors = false;
  const seen = new Set<number>();
  const pt = new THREE.Vector3();

  function visit(nodeIdx: number, parent: THREE.Matrix4) {
    if (seen.has(nodeIdx) || seen.size > 256) fail('节点结构异常');
    seen.add(nodeIdx);
    const node = json.nodes[nodeIdx];
    if (node.extras?.id && String(node.extras.id) !== b.id) {
      fail('模型 ID 与所选建筑不一致');
    }
    const local = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3(...(node.translation || [0, 0, 0])),
          new THREE.Quaternion(...(node.rotation || [0, 0, 0, 1])),
          new THREE.Vector3(...(node.scale || [1, 1, 1]))
        );
    const matrix = parent.clone().multiply(local);

    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives || []) {
        if ((prim.mode ?? 4) !== 4) fail('仅支持三角面网格');
        const readPos = makePosReader(prim.attributes.POSITION);
        const readIdx = prim.indices === undefined ? null : makeIndexReader(prim.indices);
        const readCol = makeColorReader(prim.attributes.COLOR_0);
        if (readCol) anyVertexColors = true;
        const count = json.accessors[prim.indices ?? prim.attributes.POSITION].count;
        if (count % 3 !== 0 || posOut.length / 3 + count > MAX_VERTS) {
          fail('三角面上限 20,000 面');
        }
        for (let j = 0; j < count; j++) {
          const vi = readIdx ? readIdx(j) : j;
          const [x, y, z] = readPos(vi);
          pt.set(x, y, z).applyMatrix4(matrix);
          posOut.push(pt.x + b.anchor[0], pt.y, pt.z + b.anchor[2]);
          if (readCol) {
            const [r, g, bl] = readCol(vi);
            colOut.push(r, g, bl);
          } else {
            colOut.push(-1, -1, -1); // sentinel for normal-based fallback
          }
        }
      }
    }
    for (const child of node.children || []) visit(child, matrix);
  }

  const sceneDef = json.scenes?.[json.scene ?? 0];
  for (const rootIdx of sceneDef?.nodes || []) visit(rootIdx, new THREE.Matrix4());

  if (!posOut.length || !posOut.every(Number.isFinite)) fail('无有效几何');

  const origBox = new THREE.Box3().setFromArray(b.originalPositions);
  const box = new THREE.Box3().setFromArray(posOut);
  const limit = origBox.clone().expandByScalar(1.5);
  limit.max.y = Math.max(origBox.max.y * 1.4, origBox.max.y + 4);
  if (!limit.containsBox(box) || box.min.y > 1 || box.max.y < 1) {
    fail('超出建筑包围盒、高度或贴地范围，请检查原点与比例');
  }

  return {
    positions: new Float32Array(posOut),
    colors: anyVertexColors ? new Float32Array(colOut) : undefined,
    tris: posOut.length / 9,
    hasVertexColors: anyVertexColors,
  };
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
