/// <reference types="vite/client" />
import * as THREE from 'three';

type Box = [number,number,number,number];
type Ring = [number,number][];
interface Pack {
  key: string;
  removed: number[];
  adjust: [number,number][];
  runs: number[];
  roads: number[];
  colliders: [Box,Ring[]][];
  batches: [number,number][];
}

// Explicit local file selection: no model URL, server upload or build-time import.
export async function selectCampusPreview(key: string) {
  if (!import.meta.env.DEV || !location.search.includes('thuPreview=1')) return;
  const dialog = document.createElement('dialog');
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.thu';
  const cancel = document.createElement('button');
  cancel.textContent = '使用原版';
  dialog.append('清华园 · 选择本机六区预览包（仅本机读取） ',input,cancel);
  document.body.append(dialog);
  const file = await new Promise<File | undefined>(resolve => {
    input.onchange = () => resolve(input.files?.[0]);
    cancel.onclick = dialog.oncancel = () => resolve(undefined);
    dialog.showModal();
  });
  dialog.remove();
  if (!file) return;
  try {
    const data = await file.arrayBuffer();
    let offset = 4 + new DataView(data).getUint32(0,true);
    const pack: Pack = JSON.parse(new TextDecoder().decode(data.slice(4,offset)));
    if (pack.key !== key) throw new Error('预览包与校园基线不符');
    const group = new THREE.Group();
    group.name = 'TsinghuaLocalSix';
    for (const [bytes,size] of pack.batches) {
      const material = new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:true,roughness:.85});
      if (bytes) {
        const image = await createImageBitmap(file.slice(offset,offset+bytes));
        const map = new THREE.Texture(image);
        map.colorSpace = THREE.SRGBColorSpace;
        map.flipY = false;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = 4;
        map.needsUpdate = true;
        material.map = map;
        offset += bytes;
      }
      const buffer = new THREE.InterleavedBuffer(new Float32Array(data.slice(offset,offset+size)),8);
      offset += size;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.InterleavedBufferAttribute(buffer,3,0));
      geo.setAttribute('uv',new THREE.InterleavedBufferAttribute(buffer,2,3));
      geo.setAttribute('color',new THREE.InterleavedBufferAttribute(buffer,3,5));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo,material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    if (offset !== data.byteLength) throw new Error('预览包长度错误');
    const skip = new Uint8Array(pack.runs.at(-1) ?? 0);
    for (let i=0;i<pack.runs.length;i+=2) skip.fill(1,pack.runs[i],pack.runs[i+1]);
    return {group,skip,adjust:pack.adjust,roads:pack.roads,removed:new Set(pack.removed),colliders:pack.colliders};
  } catch (error) {
    console.error('清华园预览加载失败，保留原版',error);
    return;
  }
}

export function touchesBuilding(x:number,z:number,r:number,colliders:Pack['colliders']) {
  for (const [[left,top,right,bottom],rings] of colliders) {
    if (x+r<left || x-r>right || z+r<top || z-r>bottom) continue;
    let inside=false;
    for (const ring of rings) for (let i=1;i<ring.length;i++) {
      const [ax,az]=ring[i-1], [bx,bz]=ring[i];
      const dx=bx-ax,dz=bz-az;
      const t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz || 1),0,1);
      if ((x-ax-t*dx)**2+(z-az-t*dz)**2<r*r) return true;
      if ((az>z)!==(bz>z) && x<ax+dx*(z-az)/dz) inside=!inside;
    }
    if (inside) return true;
  }
  return false;
}
