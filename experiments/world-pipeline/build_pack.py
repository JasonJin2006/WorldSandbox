"""Rebuild a local metre-scale demo pack from the bundled unmodified source pages."""
from pathlib import Path
import sys,json,hashlib
sys.path.insert(0,'.deps')
import mapbox_earcut as ear
import numpy as np
from shapely import geometry as geo,make_valid,union_all
from shapely.affinity import translate
from shapely.ops import nearest_points
from collections import Counter
root=Path(__file__).resolve().parent
raw=root/(sys.argv[1] if len(sys.argv)>1 else 'raw')
out=root/'public'/'ams'
out.mkdir(parents=True,exist_ok=True)
def dump(name,data):
 (out/name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')
def load(name):return json.loads((raw/(name+'.json')).read_bytes())
X,Y=map(int,(raw/'origin.txt').read_text().split()) if raw.name!='raw' else (121100,487100)
def triangulate(rings):
 points=np.concatenate(rings)
 normal=np.cross(rings[0],np.roll(rings[0],-1,axis=0)).sum(axis=0)
 if np.linalg.norm(normal)<1e-8:return np.empty((0,3,3))
 flat=np.delete(points,abs(normal).argmax(),axis=1)
 faces=ear.triangulate_float64(flat,np.cumsum(list(map(len,rings)),dtype=np.uint32)).reshape(-1,3)
 if not len(faces):return np.empty((0,3,3))
 tri=points[faces]
 bad=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])@normal<0
 tri[bad]=tri[bad,::-1]
 return tri
pages=[load(p.stem) for p in sorted(raw.glob('bag*.json'))]
features={}
for page in pages:
 tr=page['metadata']['transform']
 for f in page['features']:
  xyz=np.asarray(f['vertices'])*tr['scale']+tr['translate']
  xyz[:,0]-=X;xyz[:,1]-=Y
  features[f['id']]=(f,xyz)
assert len(features)==pages[0]['numberMatched'] > 0
buffers={'2.2':[],'1.2':[]}
records=[]
for fid,(f,v) in sorted(features.items()):
 obj=f['CityObjects'][fid];attrs=obj['attributes']
 footprints=[]
 for g in obj['geometry']:
  for face in g['boundaries']:
   rings=[v[r,:2] for r in face]
   footprints.append(make_valid(geo.Polygon(rings[0],rings[1:])))
 fp=union_all(footprints)
 base=attrs['b3_h_maaiveld']
 center=fp.representative_point()
 rec=dict(id=fid,parts=[],year=attrs.get('oorspronkelijkbouwjaar'),base=round(base,3),area=round(fp.area,1),
          anchor=[round(center.x,3),0,round(-center.y,3)],lod={})
 local=np.stack([v[:,0],v[:,2]-base,-v[:,1]],axis=1)
 for k,o in f['CityObjects'].items():
  if o['type']!='BuildingPart':continue
  rec['parts'].append(k)
  for g in o['geometry']:
   lod=g['lod']
   if lod not in buffers:continue
   sem=g['semantics']
   for shell,types in zip(g['boundaries'],sem['values'],strict=True):
    for face,idx in zip(shell,types,strict=True):
     typ=sem['surfaces'][idx]['type']
     rec.setdefault('_'+lod,{}).setdefault(typ,[]).append(triangulate([local[r] for r in face]))
 for lod,buf in buffers.items():
  groups=rec.pop('_'+lod)
  ranges=[]
  for typ in ['WallSurface','RoofSurface','GroundSurface']:
   faces=groups.pop(typ);rec['degenerate']=rec.get('degenerate',0)+sum(not len(t) for t in faces);tri=np.concatenate(faces).reshape(-1,3)
   ranges.append(len(tri));buf.extend(tri)
  assert not groups
  rec['lod'][lod]=ranges
 records.append(rec)
for k,b in buffers.items():
 arr=np.array(b,dtype='<f4')
 assert np.isfinite(arr).all()
 arr.tofile(out/(k+'.bin'))
 print(k,len(b)//3,'triangles',arr.min(axis=0),arr.max(axis=0))
assert all('2.2' in r['lod'] for r in records)
clip=geo.box(-127,-127,127,127)
ground={};trees=[];counts=Counter();streets=[]
def add_poly(g,key):
 if not g.is_empty and g.geom_type=='Polygon' and g.area>0.002:
  rings=[np.array([(a,0,-b) for a,b in r.coords[:-1]]) for r in [g.exterior,*g.interiors]]
  ground.setdefault(key,[]).extend(triangulate(rings).reshape(-1,3))
 elif hasattr(g,'geoms'):
  for p in g.geoms:add_poly(p,key)
for name in ['waterdeel','begroeidterreindeel','ondersteunendwegdeel','overbruggingsdeel','wegdeel','vegetatieobject_punt']:
 page=load(name)
 assert not any(l['rel']=='next' for l in page['links'])
 for f in page['features']:
  a=f['properties']
  if a.get('eind_registratie') or a.get('termination_date'):continue
  g=translate(geo.shape(f['geometry']),-X,-Y).intersection(clip)
  if g.is_empty:continue
  counts[name]+=1
  if name=='vegetatieobject_punt':
   trees.append([round(g.x,2),round(-g.y,2)]);continue
  key=a.get('functie') if name=='wegdeel' else name
  if key in ['voetpad','rijbaan lokale weg']:streets.append(g)
  add_poly(g.simplify(.035),key)
paths=union_all(streets)
point=nearest_points(geo.Point(-21,-29),paths)[1] if not paths.is_empty else geo.Point(0,0)
dump('surface.json',dict(triangles={k:np.round(v,3).tolist() for k,v in ground.items()},trees=trees))
dump('manifest.json',dict(pack=f'nl-{X}-{Y}',bbox=[X-100,Y-100,X+100,Y+100],crs='EPSG:7415',origin=[X,Y],
 axes='east, height above local building ground, south',buildings=records,counts=dict(counts),
 spawn=[point.x,1.65,-point.y],sources=[dict(file=p.name,url=json.loads(p.read_bytes())['links'][0]['href'],sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in sorted(raw.glob('*.json'))]))
print(counts,len(trees),point)


