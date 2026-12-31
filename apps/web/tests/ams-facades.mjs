// Node 24, no browser or Blender required. Run against the actual shipped batch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finishFacades } from '../src/regions/amsterdam-facades.ts';

const read = name => readFileSync(new URL(`../public/regions/nl-amsterdam/processed_${name}.bin`, import.meta.url));
const sem = read('sem');
const source = new Float32Array(new Uint8Array(read('pos')).buffer);
const pos = source.slice();
const uv = finishFacades(pos, sem, read('col'));
let sill = Infinity, glass = Infinity, plinth = 0, entries = 0, panes = 0, skylights = 0;
for (let v = 0; v < sem.length; v += 3) {
  const k = v * 3;
  const top = Math.max(source[k+1], source[k+4], source[k+7]);
  const low = Math.min(source[k+1], source[k+4], source[k+7]);
  if (sem[v] === 3 && low > .17) sill = Math.min(sill, low);
  if (sem[v] >= 6 && top < 1.2) plinth = Math.max(plinth, pos[k+1], pos[k+4], pos[k+7]);
  if (sem[v] === 5 && low < .2) {
    for (let j=k; j<k+9; j+=3) {
      const shift = Math.hypot(pos[j]-source[j],pos[j+2]-source[j+2]);
      assert.ok(Math.abs(shift-.028) < .00002, `incorrect entrance depth at vertex ${v}`);
    }
    entries++;
  }
  if (sem[v] !== 4) continue;
  glass = Math.min(glass,low);
  // Roof lights aren't vertical rectangles: project onto XZ to distinguish them.
  const areaXZ = (pos[k+3]-pos[k])*(pos[k+8]-pos[k+2]) - (pos[k+6]-pos[k])*(pos[k+5]-pos[k+2]);
  if (Math.abs(areaXZ) > .0001) { skylights++; continue; }
  const [a,b,c,d,e,f] = uv.subarray(v*2,v*2+6);
  assert.equal(Math.abs((c-a)*(f-b)-(d-b)*(e-a)), 1, `collapsed facade UV at ${v}`);
  panes++;
}
assert.ok(entries && panes && plinth > .3 && plinth+.075 < sill && sill < glass);
console.log({ entries: entries/2, panes: panes/2, skylights: skylights/2, plinth, sill, glass });
