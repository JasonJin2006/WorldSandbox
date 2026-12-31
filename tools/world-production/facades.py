"""Offline, non-distributable LoD1 shell and frontage preview for the pinned Shibuya patch."""
import json,sys,site,hashlib,math
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.append(site.getusersitepackages());sys.path.insert(0,str(HERE))
import numpy as np
from scipy.ndimage import map_coordinates
from shapely import Polygon, LineString, union_all, get_parts, make_valid, box, constrained_delaunay_triangles
from shapely.geometry.polygon import orient
from b3dm import decode

OUT=HERE/'generated/shibuya'
load=lambda p:json.loads(p.read_bytes())
style=load(HERE/'tokyo-facades.json'); meta=load(OUT/'manifest.json'); street=load(OUT/'street.json')
source=(HERE/'shibuya-151/data151.b3dm').read_bytes()
if hashlib.sha256(source).hexdigest()!=style['sha256']:raise ValueError('LoD1 snapshot mismatch')
tags,mesh,batch,xyz,count,*_=decode(source,meta['origin'])
field=np.array(street['gridMM'],float).reshape(129,129)/1000

def ground(points):
    x,z=np.asarray(points).T
    return map_coordinates(field,[(z+128)/2,(x+128)/2],order=1)

roads=union_all([Polygon(t[:,[0,2]]) for t in np.array(street['road']).reshape(-1,3,3)])
occupied={b['id']:union_all([make_valid(Polygon(r)) for r in b['rings']]) for b in meta['items']}
selected={}
for i in range(count):
    uid=tags['uro:BuildingIDAttribute_uro:buildingID'][i] or tags['gml_id'][i]
    if uid in occupied:continue
    tris=xyz[mesh.faces[batch[mesh.faces[:,0]]==i]]
    shape=union_all([Polygon(t[:,[0,2]]) for t in tris],grid_size=.01)
    if shape.geom_type!='Polygon' or shape.area<18 or not box(-111,-111,111,111).contains(shape):continue
    if any(other.intersection(shape).area>.1 for other in occupied.values()):continue
    if roads.intersection(shape).area>shape.area*.05:continue
    selected[uid]=(i,orient(shape,sign=1),float(np.ptp(tris[:,:,1])))
    occupied[uid]=shape
print('selected',len(selected))

vertices=[]; objects=[]
def emit(points,color):
    rgb=[(int(color[k:k+2],16)/255)**2.2 for k in (0,2,4)]
    for i in ([0,1,2] if len(points)==3 else [0,1,2,0,2,3]): vertices.append([*points[i],*rgb])

for uid,(i,poly,model_height) in sorted(selected.items()):
    seed=int(hashlib.sha256((style['version']+':'+uid).encode()).hexdigest()[:8],16)
    use=tags['bldg:usage'][i]; retail=use in style['retail']
    height=model_height
    floors=min(max(1,round(height/2.5)),max(1,int(tags['bldg:storeysAboveGround'][i] or round(height/style['floorM']))))
    floor=height/floors
    base=float(ground(poly.exterior.segmentize(.5).coords).max())+.025
    wall=style['wall'][seed%len(style['wall'])]; accent=style['accent'][seed%len(style['accent'])]
    others=union_all([v for k,v in occupied.items() if k!=uid])
    first=len(vertices)//3; candidates=[]; blocked=0
    for ring in [poly.exterior,*poly.interiors]:
        coords=np.array(ring.coords)
        for a,b in zip(coords,coords[1:]):
            length=np.linalg.norm(b-a)
            if length<.005:continue
            along=(b-a)/length; normal=along[::-1]*[1,-1]
            emit([(a[0],base,a[1]),(b[0],base,b[1]),(b[0],base+height,b[1]),(a[0],base+height,a[1])],wall)
            for c,d in zip((samples:=np.linspace(a,b,math.ceil(length)+1)),samples[1:]):
                y,k=ground([c,d]);emit([(c[0],y-.18,c[1]),(d[0],k-.18,d[1]),(d[0],base,d[1]),(c[0],base,c[1])],style['base'])
            if ring!=poly.exterior or length<2.2:continue
            strip=Polygon([a+along*.2,b-along*.2,b-along*.2+normal*.65,a+along*.2+normal*.65])
            if strip.intersects(others):blocked+=1;continue
            center=(a+b)/2
            ray=LineString([center,center+normal*16])
            hit=roads.intersection(ray)
            distance=ray.project(hit.representative_point()) if not hit.is_empty else 99
            if distance<99 and LineString([center,center+normal*distance]).intersects(others):distance=99
            candidates.append((distance,a,along,normal,length))
    for t in constrained_delaunay_triangles(poly).geoms:
        emit([(x,base+height,z) for x,z in list(t.exterior.coords)[:3]],style['roof'])
    bodyEnd=len(vertices)//3
    door=None; windows=0
    for dist,start,along,normal,length in sorted(candidates,key=lambda c:c[0]):
        def pt(u,y,d):
            x,z=start+u*along+d*normal
            return (x,base+y,z)
        def panel(u,y,w,h,d,color):
            emit([pt(u,y,d),pt(u+w,y,d),pt(u+w,y+h,d),pt(u,y+h,d)],color)
        n=max(1,int(length/style['bayM'])); bay=length/n
        entrance=door is None and dist<99 and floor>=2.2
        for j in range(n):
            u=(j+.5)*bay
            for level in range(min(floors,32)):
                if level==0 and entrance and j==n//2:
                    door=pt(u,0,.045);panel(u-.63,0,1.26,2.15,.045,style['glass'])
                    panel(u-.6,1,.08,.35,.055,style['trim'])
                    continue
                shop=level==0 and retail and dist<99
                w=min(2.6 if shop else 1.65,bay*.74); sill=.25 if shop else .84
                panel(u-w/2,level*floor+sill,w,min(2.05 if shop else 1.55,floor-sill-.15),.038,style['glass']);windows+=1
                if level and use in style['residential'] and dist<99:
                    panel(u-w/2,level*floor,w,.45,.46,style['trim'])
                    emit([pt(u-w/2,level*floor,0),pt(u+w/2,level*floor,0),pt(u+w/2,level*floor,.46),pt(u-w/2,level*floor,.46)],wall)
                elif level and j==0 and (seed+level)%3==0:
                    panel(.12,level*floor+.1,.7,.45,.13,style['base'])
        if retail and dist<99 and floor>2.8:
            panel(.1,2.32,length-.2,.42,.07,accent)
            emit([pt(.1,2.32,.05),pt(length-.1,2.32,.05),pt(length-.1,2.2,.6),pt(.1,2.2,.6)],accent)
    objects.append(dict(id=uid,gml=tags['gml_id'][i],use=use,seed=seed,base=base,height=height,floors=floors,
                        rings=[list(poly.exterior.coords)],door=door,blocked=blocked,windows=windows,first=first,bodyEnd=bodyEnd,end=len(vertices)//3))
assert objects and np.isfinite(vertices).all()
(OUT/'facades.bin').write_bytes(np.array(vertices,dtype='<f4').tobytes())
(OUT/'facades.json').write_text(json.dumps(dict(items=objects,source=style['source'],rules=style['version']),allow_nan=False,separators=(',',':')),encoding='utf8')
print(len(vertices)//3,sum(o['windows'] for o in objects),sum(o['door'] is not None for o in objects),sum(o['blocked'] for o in objects))
