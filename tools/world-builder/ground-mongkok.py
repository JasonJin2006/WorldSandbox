"""Attach low wall edges to the flat preview floor, never lower a tower onto its podium."""
from pathlib import Path
from scipy.spatial import cKDTree
import json, hashlib
import numpy as np

HERE=Path(__file__).resolve().parent
SOURCE=HERE/'.cache/hk-mongkok-pack'
OUT=HERE.parents[1]/'apps/web/public/regions/cn-hk-mongkok'
meta=json.loads((OUT/'mongkok_meta.json').read_bytes())
source=json.loads((SOURCE/'manifest.json').read_bytes())
raw=np.fromfile(SOURCE/'raw.bin','<f4').reshape(-1,3)
if len(raw)!=source['totalVerts'] or source['origin']!=meta['origin'] or len(source['buildings'])!=meta['buildingCount']:
    raise ValueError('Mismatched source and refined package')
# Upper tower sections begin above 2 m in this snapshot. Do not seal elevated passages.
wall=[]; records=[]; floor=-.02
for b,bounds in zip(source['buildings'],meta['buildingBoxes'],strict=True):
    if not np.allclose(np.array(b['bbox'])[[0,3,2,5]],bounds[:4],atol=.006):raise ValueError(b['id'])
    t=raw[b['vertOffset']:b['vertOffset']+b['vertCount']].reshape(-1,3,3)
    low=float(t[:,:,1].min()); first=len(wall)//3
    reason='elevated-review' if low>=2 else 'below-floor' if low<=floor else 'skirt'
    if reason=='skirt':
        normal=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0])
        vertical=t[abs(normal[:,1])<.05*np.linalg.norm(normal,axis=1)]
        edges=set()
        for face in vertical:
            for i in range(3):
                a,c=face[i],face[(i+1)%3]
                if max(a[1],c[1])>low+.08 or np.linalg.norm(a-c)<.02:continue
                key=tuple(sorted((tuple(a),tuple(c))))
                if key in edges:continue
                edges.add(key)
                # Extend inside the wall by 25 mm to cover Blender's 5 mm vertex weld.
                p,q=a.copy(),c.copy();p[1]+=.025;q[1]+=.025
                u,v=a.copy(),c.copy();u[1]=v[1]=floor-.12
                wall.extend([u,v,q,u,q,p])
        if len(edges)<3: raise ValueError('Missing low edge '+b['id'])
    records.append(dict(id=b['id'],sourceMinY=low,reason=reason,first=first,count=len(wall)//3-first))
vertices=np.array(wall,dtype='<f4')
assert np.isfinite(vertices).all() and len(vertices)>0
# Check the attachment against the actual refined wall vertices, not only the input.
refined=np.fromfile(OUT/'mongkok_pos.bin','<f4').reshape(-1,3)
semantic=np.fromfile(OUT/'mongkok_sem.bin','u1')
ends=vertices.reshape(-1,6,3)[:,[2,5]].reshape(-1,3).copy()
ends[:,1]-=.025
gap=float(cKDTree(refined[semantic==0]).query(ends)[0].max())
if gap>.005: raise ValueError(f'New pack does not match source wall edges: {gap} m')
report=dict(maxEndpointErrorM=gap,sourceHash=hashlib.sha256(raw.tobytes()).hexdigest(),floor=floor,records=records)
(OUT/'mongkok_foundations.bin').write_bytes(vertices.tobytes())
(HERE/'mongkok-grounding.json').write_text(json.dumps(report,separators=(',',':')),encoding='utf8')
print({key:sum(r['reason']==key for r in records) for key in ['skirt','below-floor','elevated-review']},len(wall)//3)
