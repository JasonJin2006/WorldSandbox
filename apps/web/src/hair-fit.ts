import * as THREE from 'three';
import { isHaircut } from '@worldsandbox/world-schema';
import type { HumanVariant } from './human-rig';

interface Fit {
  count: number;
  shifts: Float32Array;
  keep: Uint16Array;
  hair: THREE.BufferGeometry;
  skin?: THREE.BufferGeometry;
}
const cache = new Map<string, Promise<Fit>>();
const material = new THREE.MeshStandardMaterial({ name: 'Hair', color: '#51302a', flatShading: true, side: THREE.DoubleSide, roughness: .86 });

async function loadFit(url: string): Promise<Fit> {
  const response = await fetch(url);
  if (!response.ok) throw Error(`Hair asset: ${response.status}`);
  const data = await response.arrayBuffer();
  const [count, n, s, k] = new Uint32Array(data, 0, 4);
  const offset = 16 + 4 * (n + s);
  const keep = new Uint16Array(data, offset, k);
  const hair = new THREE.BufferGeometry();
  hair.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data, 16, n), 3));
  hair.setIndex(new THREE.BufferAttribute(new Uint16Array(data, offset + k * 2), 1));
  hair.computeVertexNormals();
  return {count, shifts: new Float32Array(data, 16 + 4 * n, s), keep, hair};
}

export function hairFit(variant: HumanVariant, style?: string) {
  if (!isHaircut(style) || style === 'default') return;
  const url = `/models/humans/hair/${variant}/${style}.bin`;
  let pending = cache.get(url);
  if (!pending) {
    pending = loadFit(url);
    cache.set(url, pending);
  }
  return pending.catch(error => {
    cache.delete(url);
    console.warn('发型加载失败，保留套装原发型', error);
    return undefined;
  });
}

// Called on a fresh skeleton clone before normalization and the first mixer tick.
export function attachHair(root: THREE.Object3D, fit: Fit) {
  root.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(o => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && o.parent?.name.endsWith('_Head')) meshes.push(o as THREE.SkinnedMesh);
  });
  const find = (pattern: RegExp) => meshes.find(m => !Array.isArray(m.material) && pattern.test(m.material.name));
  const skin = find(/^Skin$/), original = find(/^(Hair|Hair_Blond|Red)$/);
  const head = skin?.skeleton.bones.find(b => b.name === 'mixamorigHead');
  if (!skin || !original || !head || skin.geometry.attributes.position.count !== fit.count) {
    console.warn('发型与头部版本不匹配，保留套装原发型');
    return;
  }
  if (!fit.skin) {
    const clipped = skin.geometry.clone();
    clipped.setIndex(new THREE.BufferAttribute(fit.keep, 1));
    const a = fit.shifts;
    for (let i=0; i<a.length; i+=4) clipped.attributes.position.setXYZ(a[i],a[i+1],a[i+2],a[i+3]);
    fit.skin = clipped;
    // Use the GLB's inverse bind matrix, not the imported node transform:
    // these Mixamo files carry a scaled and rotated Armature parent.
    const n = fit.hair.attributes.position.count;
    const indices = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
    const joint = skin.skeleton.bones.indexOf(head);
    for (let i = 0; i < n; i++) {
      indices[4 * i] = joint;
      weights[4 * i] = 1;
    }
    fit.hair.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    fit.hair.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  }
  skin.geometry = fit.skin;
  original.visible = false;
  const mesh = new THREE.SkinnedMesh(fit.hair, material);
  mesh.name = 'FittedHair';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.bind(skin.skeleton, skin.bindMatrix);
  skin.parent!.add(mesh);
}
