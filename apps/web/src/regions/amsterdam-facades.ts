import * as THREE from 'three';

// The shipped Blender batch is non-indexed, with one semantic per triangle.
// Keep the source, face order and vertex offsets intact. Only adjust the client's
// private, freshly fetched buffer, once (before selection, scaling or GLB export).
const TRIM = 3, GLASS = 4, WOOD = 5, BRICK = 6, IRON = 7;

export function finishFacades(pos: Float32Array, sem: Uint8Array, colors: Uint8Array) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const paneUV = new Float32Array(sem.length * 2);
  for (let i = 0; i < sem.length; i += 3) {
    const kind = sem[i];
    if (kind < TRIM) continue;
    const k = i * 3;
    a.fromArray(pos, k); b.fromArray(pos, k + 3); c.fromArray(pos, k + 6);
    const top = Math.max(a.y, b.y, c.y), bottom = Math.min(a.y, b.y, c.y);
    // Plinth front, returns AND top cap. Old depth was exactly the shop
    // glazing depth (55 mm), and the door at 42 mm was behind both. The
    // lowest sill underside is 570 mm; leave clear masonry below it.
    if ((kind === BRICK || kind === IRON) && top > 0.3 && top < 1.2) {
      for (let j = k; j < k + 9; j += 3) {
        pos[j + 1] = Math.min(pos[j + 1], 0.49);
        const shade = kind === IRON ? 0.8 : 1;
        colors[j] = 108 * shade; colors[j + 1] = 103 * shade; colors[j + 2] = 98 * shade;
      }
      continue;
    }
    THREE.Triangle.getNormal(a, b, c, normal);
    if (Math.abs(normal.y) > 0.001) continue;
    // Only the entry panel, not the higher painted shutters. Stay behind
    // the 85 mm door jambs. Offset horizontal muntins off vertical ones.
    const isDoor = kind === WOOD && bottom < 0.2 && top > 1.9;
    const isRail = kind === TRIM && Math.abs(top - bottom - 0.064) < 0.001;
    if (isDoor || isRail) {
      const shift = isDoor ? 0.028 : 0.009;
      for (let j = k; j < k + 9; j += 3) {
        pos[j] += normal.x * shift; pos[j + 2] += normal.z * shift;
      }
    }
    if (kind !== GLASS && kind !== WOOD) continue;
    // Both triangles of a rectangular opening span its full local UV range,
    // even though Blender did not store their faces consecutively.
    const u = (v: THREE.Vector3) => v.x * normal.z - v.z * normal.x;
    const left = Math.min(u(a), u(b), u(c)), width = Math.max(u(a), u(b), u(c)) - left;
    if (width < 0.01 || top - bottom < 0.01) continue;
    let j = 2 * i;
    for (const v of [a, b, c]) {
      paneUV[j++] = Math.round((u(v) - left) / width);
      paneUV[j++] = Math.round((v.y - bottom) / (top - bottom));
    }
  }
  return paneUV;
}
