"""Build a local, non-distributable six-zone model from the teammate package."""
import sys, site, struct, hashlib, json, re
from pathlib import Path
from collections import defaultdict
sys.path.append(site.getusersitepackages())
import numpy as np
import shapely as sh
import DracoPy

root = Path(__file__).resolve().parents[2]
base = root/'apps/web/public/regions/cn-bj-tsinghua'
source = Path(sys.argv[1])
out = Path(sys.argv[2]).resolve()
if out.is_relative_to(root/'apps') or out.suffix != '.thu':
    raise ValueError('Keep .thu outside the client and deployment directories')
raw = (base/'tsinghua_pos.bin').read_bytes()
key = hashlib.sha256(raw).hexdigest()
# Offsets below belong to this exact export only.
assert key == '6213c04a28c5616ad7486c9a0f48404fdeb875f163106d2cbddaca8f566a88a4'
a = np.frombuffer(raw,'<f4').reshape(-1,3,3)
s = np.fromfile(base/'tsinghua_sem.bin','u1')[::3]
boxes = np.array(json.loads((base/'tsinghua_meta.json').read_bytes())['buildingBoxes'])[:,[0,2,1,3]]
textures = {}
groups = defaultdict(list)
objects = defaultdict(list)

def chunk(view):
    v = doc['bufferViews'][view]
    start = length + 28 + v.get('byteOffset',0)
    return data[start:start+v['byteLength']]

for zone in ['West','East','Teach','Life','Avenue','Southeast']:
    data = (source/(zone+'.glb')).read_bytes()
    magic,version,size,length,kind = struct.unpack_from('<4sIII4s',data)
    assert (magic,version,size,kind)==(b'glTF',2,len(data),b'JSON')
    doc = json.loads(data[20:20+length])
    for node in doc['nodes']:
        name = node['name']
        if not re.search(r'_Block_|_Hero|^EA_Tower$|^WL_(Hall_|WestGate|Linyi|Calligraphy)|^AV_TingPortal$',name):
            continue
        # Exact duplicate of the named east gym in Avenue (including footprint and height).
        if name.endswith('_way_1341534349'): continue
        assert set(node)=={'mesh','name'} and 'Context' not in name
        building = 'WL_Hall' if name.startswith(('WL_Hall','WL_Calligraphy')) else name.split('.')[0]
        for part in doc['meshes'][node['mesh']]['primitives']:
            mesh = DracoPy.decode(chunk(part['extensions']['KHR_draco_mesh_compression']['bufferView']))
            tri = mesh.points[mesh.faces]
            assert np.isfinite(tri).all()
            objects[zone,building].append(tri)
            mat = doc['materials'][part['material']]['pbrMetallicRoughness']
            tex = mat.get('baseColorTexture')
            uv = np.zeros((*tri.shape[:2],2),'f')
            image = ''
            if tex:
                src = doc['images'][doc['textures'][tex['index']]['source']]
                assert src['mimeType'] in ('image/jpeg','image/png')
                jpg = chunk(src['bufferView'])
                image = hashlib.sha256(jpg).hexdigest()
                textures[image] = jpg
                uv = mesh.tex_coord[mesh.faces]
            rgb = np.broadcast_to(mat.get('baseColorFactor',[1,1,1])[:3],tri.shape)
            groups[image].append(np.concatenate((tri,uv,rgb),axis=2).astype('<f4'))

# Cross-section at waist height: preserve arcades and open courtyards.
def section(t,h):
    y=t[:,:,1]
    t=t[(y.min(1)<h)&(y.max(1)>h)]
    b=np.roll(t,1,axis=1)
    hit=(t[:,:,1]<h)!=(b[:,:,1]<h)
    u,v=t[hit],b[hit]
    p=u+(v-u)*((h-u[:,1])/(v[:,1]-u[:,1]))[:,None]
    lines=sh.linestrings(p[:,::2].reshape(-1,2,2))
    return sh.get_parts(sh.polygonize(sh.set_precision(lines,.01)))

removed={599}  # second identical east gym domain; preserve its ID in the editor
footprints=[]
colliders=[]
report=[]
teach_parts=[]
bridges=[]
for (zone,name),parts in objects.items():
    t=np.concatenate(parts)
    lo,hi=t.min((0,1)),t.max((0,1))
    bounds=np.r_[lo[::2],hi[::2]]
    diff=abs(boxes-bounds).max(1)
    match=int(diff.argmin())
    if diff[match]<5 or name in ('SE_HeroStadium','LF_Hero07','WL_Linyi'):
        removed.add(match)
    if name=='SE_HeroGate': removed.update([518,519])
    if name=='WL_WestGate': removed.add(627)
    # Union of low vertical solids, not roof overhangs. Ignore tiny trim.
    if lo[1] > .1:
        assert zone=='Teach' and name.startswith('TQ_Block_未命名建筑')
        bridges.append((name,t))
    elif name.startswith(('TQ_Hero06','TQ_Block_HERO_')):
        teach_parts.append(t)
    faces=section(t,1.013)
    solid=sh.union_all(faces[sh.area(faces)>.035])
    if lo[1] < .1 and solid.area < .08 * np.prod((hi-lo)[::2]):
        # Thin/open wall shells: use projected vertical faces, not a convex hull.
        y=t[:,:,1]
        walls=t[(y.min(1)<1.013)&(y.max(1)>1.013)][:,:,[0,2]]
        strips=sh.buffer(sh.linestrings(walls),.06,quad_segs=2)
        solid=solid.union(sh.union_all(strips))
    if solid.is_empty:
        print('open section',name)
    else:
        footprints.append(solid)
        for poly in sh.get_parts(solid.simplify(.045)):
            if poly.area>.035:
                colliders.append([list(poly.bounds),[list(r.coords) for r in [poly.exterior,*poly.interiors]]])
    report.append([zone,name,round(float(lo[1]),3),round(float(hi[1]),2),round(solid.area,2)])
    print(zone,name[:22],report[-1][2:])

# Test elevated spans against the adjacent building cross-section, not just its box.
support=sh.union_all(section(np.concatenate(teach_parts),5.03))
for name,t in bridges:
    span=sh.union_all(section(t,5.03))
    print('elevated',name,span.area,span.intersection(support).area,span.distance(support))
# Map the two halves of Blender's triangulated plinths back to stable domain IDs.
drop=np.zeros(len(a),bool)
starts=np.where((s==3)&(a[:,:,1]==0).all(1))[0]
assert len(starts)==840
adjust=[]
for start,end in zip(starts,np.r_[starts[1:],len(a)]):
    b=np.r_[a[start].min(0)[::2],a[start].max(0)[::2]]
    d=abs(boxes-b).max(1)
    assert d.min()<.11
    idx=int(d.argmin())
    # Procedural neighbour west of the history museum: inset only the old box.
    if idx==268: adjust.append([int(start),int(end)])
    if idx in removed: drop[start:end]=True
# Original plain OSM meshes have contiguous vertex-connected triangles, including
# leftover floor-only faces under the later procedural replacements.
plain=a[:10709]
for idx in removed:
    x,z,X,Z=boxes[idx]
    inside=((plain[:,:,0]>=x-.08)&(plain[:,:,0]<=X+.08)&(plain[:,:,2]>=z-.08)&(plain[:,:,2]<=Z+.08)).all(1)
    drop[:len(plain)] |= inside
# Main, sixth teaching, Taoli, Zijing, humanities library.
assert {813,814,815,816,818}.issubset(removed)
drop[149784:267792]=True
drop[283894:323508]=True

# Road triangles clipped against occupied solids; keep islands and narrow alleys.
mask=sh.union_all(footprints).buffer(.025)
road_ids=np.where(s==2)[0]
roads=sh.polygons(a[road_ids][:,:,[0,2]])
ids=np.where(sh.intersects(roads,mask)&(sh.area(roads)>.00001))[0]
cut=[]
sh.prepare(mask)
for i in ids:
    g=roads[i]
    if not g.is_valid: continue
    rem=g.difference(mask)
    if g.area-rem.area<.00001: continue
    drop[road_ids[i]]=True
    for tri in sh.get_parts(sh.constrained_delaunay_triangles(rem)):
        if tri.area>.000001:
            cut.append(list(tri.exterior.coords)[:3])
print('replaced boxes',len(removed),'removed tris',drop.sum(),'roads',len(ids),len(cut))
boxes[268,2]=365.0
print('retained overlaps',[(i,round(sh.box(*b).intersection(mask).area,1)) for i,b in enumerate(boxes) if i not in removed and sh.box(*b).intersection(mask).area>4])
remaining=sh.polygons(np.array(cut).round(5))
print('post-clip intrusion m2',sum(g.intersection(mask).area for g in remaining if g.is_valid))
print('road area removed',sh.area(roads[ids]).sum()-sh.area(sh.polygons(cut)).sum())
# y=0 is the shared datum. Continuous slab under buildings, no raised duplicate roads.
header=dict(adjust=adjust,key=key,removed=sorted(removed),runs=np.flatnonzero(np.diff(np.r_[False,drop,False])).tolist(),
            roads=np.array(cut).round(5).reshape(-1).tolist(),colliders=colliders,objects=report,batches=[])
blobs=[]
for image,parts in groups.items():
    jpg=textures.get(image,b'')
    vertex=np.concatenate(parts).tobytes()
    header['batches'].append([len(jpg),len(vertex)])
    blobs.extend([jpg,vertex])
meta=json.dumps(header,separators=(',',':'),ensure_ascii=False).encode()
out.parent.mkdir(parents=True,exist_ok=True)
with out.open('wb') as f:
    f.write(struct.pack('<I',len(meta)));f.write(meta)
    for blob in blobs:f.write(blob)
print(len(objects),'objects',len(groups),'batches',out.stat().st_size,'bytes')
