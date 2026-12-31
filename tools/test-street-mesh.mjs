// Node 24: exercise the actual client triangulator on the shipped BGT layers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StreetField } from '../apps/web/src/regions/street-field.ts';
const json = name => JSON.parse(readFileSync(new URL(`../apps/web/public/regions/nl-amsterdam/${name}.json`, import.meta.url)));
const field = new StreetField();
const fetch0 = globalThis.fetch;
try {
  globalThis.fetch = async () => Response.json(json('street'));
  await field.load();
} finally { globalThis.fetch = fetch0; }
const errors = [];
let bytes = 0, expanded = 0, triangles = 0;
for (const [name,points] of Object.entries(json('surface').triangles)) {
  if (name === 'waterdeel') continue;
  const g = field.drape(points);
  const p = g.getAttribute('position'), index = g.index.array;
  const stride = name.includes('terreindeel') || name==='ondersteunendwegdeel' ? 24 : 32;
  expanded += index.length*stride;
  bytes += p.count*stride + index.byteLength;
  triangles += index.length/3;
  let area=0, original=0;
  const cross = (a,b,c) => (b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2]);
  for (let i=0;i<points.length;i+=3) original += Math.abs(cross(points[i],points[i+1],points[i+2]));
  for (let i=0;i<index.length;i+=3) {
    const [a,b,c] = Array.from(index.subarray(i,i+3),j=>[p.getX(j),p.getY(j),p.getZ(j)]);
    area += Math.abs(cross(a,b,c));
    for(const [u,v,w] of [[1/3,1/3,1/3],[.5,.5,0],[.5,0,.5],[0,.5,.5]]) {
      const at = k=>a[k]*u+b[k]*v+c[k]*w;
      errors.push(Math.abs(at(1)-field.height(at(0),at(2))));
    }
  }
  assert.ok(Math.abs(area-original)/original<.0001,name);
  g.dispose();
}
errors.sort((a,b)=>a-b);
const max = errors.at(-1), p99 = errors[Math.floor(.99*errors.length)];
console.log({triangles,bytes,expanded,samples:errors.length,p99,max});
assert.ok(bytes<expanded && p99<.02 && max<.05);
