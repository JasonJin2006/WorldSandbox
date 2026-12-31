"""python -I tools/world-builder/tsinghua-core.py path/to/Core.glb
Read only glTF metadata. Export only selections of WorldSandbox's own vertices.
"""
import json, struct, sys, hashlib
from pathlib import Path

root = Path(__file__).resolve().parents[2] / 'apps/web'
base = root / 'public/regions/cn-bj-tsinghua'
with Path(sys.argv[1]).open('rb') as f:
    magic, version, size, length, kind = struct.unpack('<4sIII4s', f.read(20))
    assert (magic,version,kind)==(b'glTF',2,b'JSON') and length < 8000000
    doc = json.loads(f.read(length))
assert all('children' not in n for n in doc['nodes'])

def bounds(prefix):
    parts=[]
    for node in doc['nodes']:
        if node['name'].startswith(prefix):
            assert set(node)=={'name','mesh'}
            for prim in doc['meshes'][node['mesh']]['primitives']:
                parts.append(doc['accessors'][prim['attributes']['POSITION']])
    lo=[min(p['min'][i] for p in parts) for i in range(3)]
    hi=[max(p['max'][i] for p in parts) for i in range(3)]
    print(prefix, [round(x,3) for x in lo+hi])
    return lo,hi

pos=(base/'tsinghua_pos.bin').read_bytes()
col=(base/'tsinghua_col.bin').read_bytes()
sem=(base/'tsinghua_sem.bin').read_bytes()
assert len(pos)==len(col)*4==len(sem)*12
meta=json.loads((base/'tsinghua_meta.json').read_bytes())
for prefix,ident in [('EX_Gate_','ErXiaoMen'),('NA_Hall_','02_'),('HC_03_','03_')]:
    lo,hi=bounds(prefix)
    lm=next(l for l in meta['landmarks'] if l['id'].startswith('HERO_'+ident))
    assert abs(lo[1])<.01 and abs((lo[0]+hi[0])/2-lm['x'])<1 and abs((lo[2]+hi[2])/2-lm['z'])<1
    points=[(x,y,z) for x,y,z in struct.iter_unpack('<fff',pos) if lm['minX']-.1<x<lm['maxX']+.1 and lm['minZ']-.1<z<lm['maxZ']+.1]
    print('local y',min(y for _,y,_ in points),max(y for _,y,_ in points))
    assert abs(max(y for _,y,_ in points)-hi[1])<.1
bounds('NA_Hall_CopperDome')
bounds('HC_03_Plaque')
# Only neutral wall triangles in brick extents, never trim, glass or stone bases.
runs=[]
for name in ['NA_Hall_RedBrick','HC_03_Brick']:
    lo,hi=bounds(name)
    selected=[]
    for v in range(0,len(sem),3):
        if sem[v]!=0 or col[v*3:v*3+3] not in (bytes([188,187,185]),bytes([183,183,181])): continue
        tri=struct.unpack_from('<9f',pos,v*12)
        if all(lo[i%3]-.001<=x<=hi[i%3]+.001 for i,x in enumerate(tri)):
            selected.append(v)
            if runs and runs[-1][1]==v: runs[-1][1]+=3
            else: runs.append([v,v+3])
    print(name,len(selected),'triangles')
    for axis in (0,2):
        values=[struct.unpack_from('<f',pos,12*(v+j)+axis*4)[0] for v in selected for j in range(3)]
        assert abs(min(values)-lo[axis])<.01 and abs(max(values)-hi[axis])<.01
# Fingerprint protects against reordered vertex streams of the same length.
result={'positionSHA256':hashlib.sha256(pos).hexdigest(),'brickRuns':runs}
(root/'src/regions/tsinghua-core.json').write_text(json.dumps(result,separators=(',',':'))+'\n',encoding='utf8')
