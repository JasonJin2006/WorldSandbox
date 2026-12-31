"""Pinned non-textured PLATEAU B3DM -> private local preview. Run with python -I."""
import hashlib, json, math, site, struct, sys
from pathlib import Path
sys.path.append(site.getusersitepackages())
import DracoPy
import numpy as np
from pyproj import Transformer
from shapely import Polygon, union_all, get_parts

HERE=Path(__file__).resolve().parent
cfg=json.loads((HERE/'shibuya.json').read_bytes())
source=(HERE/'shibuya-503/data503.b3dm').read_bytes()
if hashlib.sha256(source).hexdigest()!=cfg['sha256']: raise ValueError('Review changed PLATEAU source')
sys.path.insert(0,str(HERE))
from b3dm import decode
props,mesh,batch,local,count,lon,lat,h=decode(source,cfg['origin'])
root=json.loads((HERE/'shibuya-catalog/tileset.json').read_bytes())['root']
def region(node):
    if node.get('content',{}).get('uri')=='data/data503.b3dm': return node['content']['boundingVolume']['region']
    for child in node.get('children',[]):
        result=region(child)
        if result: return result
bounds=region(root)
actual=[np.radians(lon.min()),np.radians(lat.min()),np.radians(lon.max()),np.radians(lat.max()),h.min(),h.max()]
print('bounds delta',np.array(actual)-bounds)
assert np.allclose(actual,bounds,rtol=0,atol=[1e-7]*4+[.02]*2)
items=[]; positions=[]
for i in range(count):
    faces=mesh.faces[batch[mesh.faces[:,0]]==i]
    tri=local[faces].copy(); base=tri[:,:,1].min(); tri[:,:,1]-=base
    uid=props['uro:BuildingIDAttribute_uro:buildingID'][i] or props['gml_id'][i]
    seed=int(hashlib.sha256((cfg['rules']+':'+uid).encode()).hexdigest()[:8],16)
    outlines=union_all([Polygon(t[:,[0,2]]) for t in tri],grid_size=.02)
    rings=[list(p.exterior.simplify(.08).coords) for p in get_parts(outlines) if p.geom_type=='Polygon' and p.area>1]
    items.append(dict(id=uid,gml=props['gml_id'][i],baseEllipsoid=float(base),color=cfg['palette'][seed%len(cfg['palette'])],
                      first=len(positions)//9,count=len(faces),rings=rings))
    positions.extend(tri.ravel().tolist())
assert len(set(i['id'] for i in items))==count and len(positions)==mesh.faces.size*3
out=HERE/'generated'/'shibuya';out.mkdir(parents=True,exist_ok=True)
(out/'mesh.bin').write_bytes(np.array(positions,dtype='<f4').tobytes())
(out/'manifest.json').write_text(json.dumps(dict(**cfg,items=items),allow_nan=False,separators=(',',':')),encoding='utf8')
print(count,len(positions)//9,len([i for i in items if i['rings']]))
