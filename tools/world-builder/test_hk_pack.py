"""Validate every split mesh range against original geometry; no running server required."""
from hk_streets import OUT,manifest,raw,load
import hashlib,numpy as np
from shapely import Polygon,Point,union_all

original={b['id']:b for b in manifest['buildings']}
features={b['id']:b for b in load(OUT/'domains.json')['features']}
assert original.keys()==features.keys()
refined=np.fromfile(OUT/'mongkok_pos.bin','<f4').reshape(-1,3)
seen=set()
for tile in load(OUT/'tiles/index.json'):
    for lod,idx in [('far',1),('near',2)]:
        f=tile[lod];data=(OUT/'tiles'/f['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest()[:12] in f['file'] and len(data)==f['bytes']
        xyz=np.frombuffer(data,dtype='<f4',count=len(data)//16*3).reshape(-1,3)
        start=0
        for row in tile['ranges']:
            uid=row[0];end=row[idx]*3
            if lod=='near':
                assert uid not in seen
                seen.add(uid); b=features[uid];a=b['first']*3
                expected=refined[a:a+b['count']*3]
            else:
                b=original[uid];a=b['vertOffset'];expected=raw[a:a+b['vertCount']]
            assert np.array_equal(xyz[start:end],expected),uid
            start=end
        assert start==len(xyz)
assert seen==set(original)
for uid,b in features.items():
    if b['low']>=2:
        assert any(features[k]['low']<b['low'] and features[k]['high']>=b['low']-.15 for k in b['supportCandidates']),uid
paving=load(OUT/'paving.json');v=np.fromfile(OUT/'paving.bin','<f4').reshape(-1,3)
assert np.isfinite(v).all()
surfaces={}
for layer in paving['groups']:
    name=layer['name'];i=layer['first']
    if name in ('curb','steps','lane','crossing'):continue
    surfaces[name]=union_all([Polygon(tri[:,[0,2]]) for tri in v[i:i+layer['count']].reshape(-1,3,3)])
walk=union_all([surfaces[k] for k in ('walk','ramp','apron')])
for a,b in [(walk,surfaces['solid']),(walk,surfaces['asphalt']),(surfaces['solid'],surfaces['asphalt'])]:
    overlap=a.intersection(b).area
    print('overlap m2',overlap)
    assert overlap<.1
print('Validated',len(seen),'building IDs at both LODs')
