"""Bake mutually exclusive surfaces and conservative street-level access from existing OSM."""
from hk_streets import OUT,CACHE,HERE,load,union,polygons,rings
import json,math
import numpy as np
from shapely import (Polygon,LineString,Point,box,constrained_delaunay_triangles,
                     get_parts,make_valid,prepare,STRtree)
from shapely.ops import nearest_points

area=box(-435,-325,435,325)
domains=load(OUT/'domains.json')
solid=union(Polygon(s,h) for s,*h in domains['collision'])
roads=load(OUT.parent/'cn-hk-mongkok-osm.json')['roads']
ways=[w for w in load(CACHE/'mongkok_overpass.json')['elements'] if w['type']=='way' and w['tags'].get('highway')]
widths=dict(primary=13.5,secondary=11,tertiary=8.5,residential=6.2,unclassified=5.5,service=4.5,pedestrian=6.5,footway=2.2)
car=[];side=[]; crossing=[]; lanes=[]; records=[]; lines=[]
for r,w in zip(roads,ways,strict=True):
    tags=w['tags'];kind=r['type'];assert kind==tags['highway'] and len(w['nodes'])==len(r['pts'])
    n=int(tags.get('lanes',0)); width=n*3.15+.55 if n else widths[kind]
    grade=tags.get('layer','0')!='0' or 'bridge' in tags or tags.get('tunnel')=='yes'
    records.append(dict(id=w['id'],width=width,layer=tags.get('layer'),bridge=tags.get('bridge'),tunnel=tags.get('tunnel'),oneway=tags.get('oneway'),lanes=n,ground=not grade))
    if grade: continue
    line=LineString(r['pts']); hw=width/2
    if not area.intersects(line.buffer(hw+3)): continue
    if tags.get('footway')=='crossing':
        crossing.append(line);continue
    if kind in ('footway','pedestrian'):
        side.append(line.buffer(hw,quad_segs=3));continue
    car.append(line.buffer(hw,quad_segs=3))
    if kind in ('primary','secondary','tertiary','residential'):
        side.append(line.buffer(hw+2.35,quad_segs=3))
    if n>1:
        for j in range(1,n):
            track=line.offset_curve(width*(j/n-.5))
            for part in get_parts(track):
                for d in np.arange(4,part.length-4,6):
                    lanes.append(LineString([part.interpolate(d),part.interpolate(d+2.5)]).buffer(.065,cap_style=2))
    lines.append(line)
road=union(car).intersection(area).difference(solid).simplify(.025)
cross=union(l.buffer(1.55,cap_style=2) for l in crossing).intersection(area).difference(solid)
foot=union(side).intersection(area).difference(solid).difference(road).simplify(.025).difference(road).difference(solid)
road=road.difference(solid)
# Connect only visible panel thresholds to nearby footways through clear pedestrian space.
prepare(foot);prepare(solid);prepare(road)
links=[]; aprons=[]; thresholds=[]; footparts=list(polygons(foot)); tree=STRtree(footparts)
for f in domains['features']:
    for x,y,z,nx,nz in f['doors']:
        p=Point(x,z)
        if solid.contains(p) or road.contains(p):continue
        q=nearest_points(p,footparts[tree.nearest(p)])[1]
        distance=p.distance(q)
        if distance>5:continue
        if distance>.03:
            path=LineString([p,q]);
            if solid.intersects(path) or road.intersects(path):continue
            aprons.append(path.buffer(.88,cap_style=3))
        links.append([f['id'],x,y,z,round(q.x,3),round(q.y,3)])
        if y>.205:
            for sign in (1,-1):
                normal=np.array([nx,nz])*sign
                at=np.array([x,z]); probe=Point(at-normal*.2)
                if solid.contains(probe):
                    thresholds.append((at,normal,y,f['id']))
                    break
apron=union(aprons).intersection(area).difference(solid).difference(road).difference(foot)
# Drop curbs at mapped crossings. Other corners get a continuous stone riser.
walk=union([foot,apron]); curb=walk.boundary.difference(cross.buffer(.2))
# A mapped crossing gets a dropped landing, not a vertical step at the road edge.
landing=walk.intersection(cross).intersection(road.buffer(1.4))
foot=foot.difference(landing); apron=apron.difference(landing)
paint=[]
for l in crossing:
    for d in np.arange(.25,l.length,.85):
        a=l.interpolate(d);b=l.interpolate(min(l.length,d+.43))
        if a.distance(b)>.1:paint.append(LineString([a,b]).buffer(1.25,cap_style=2))
stripes=union(paint).intersection(road)
dashes=union(lanes).intersection(road.buffer(-.22)).difference(cross.buffer(1))
# Top surfaces and curb faces use the same source coordinates as the client point queries.
verts=[];groups=[]
def emit(name,g,y):
    first=len(verts)
    for poly in polygons(g):
        for tri in constrained_delaunay_triangles(poly).geoms:
            verts.extend((x,y,z) for x,z in list(tri.exterior.coords)[:3])
    groups.append(dict(name=name,first=first,count=len(verts)-first))
emit('asphalt',road,.025);emit('walk',foot,.145);emit('apron',apron,.145)
emit('crossing',stripes,.032);emit('lane',dashes,.031)
start=len(verts)
for poly in polygons(landing):
    for t in constrained_delaunay_triangles(poly.segmentize(.4)).geoms:
        for x,z in list(t.exterior.coords)[:3]:
            verts.append((x,.025+.12*min(1,Point(x,z).distance(road)/1.4),z))
groups.append(dict(name='ramp',first=start,count=len(verts)-start))
start=len(verts)
for line in get_parts(curb):
    if line.geom_type!='LineString':continue
    for (x,z),(u,v) in zip(line.coords,line.coords[1:]):
        verts.extend([(x,-.035,z),(u,-.035,v),(u,.145,v),(x,-.035,z),(u,.145,v),(x,.145,z)])
groups.append(dict(name='curb',first=start,count=len(verts)-start))
# Steps are inferred only on unobstructed paved strips. Keep a pedestrian bypass.
start=len(verts); step_paths=[]; reserved=[]
prepare(walk)
for at,normal,y,uid in thresholds:
    width=.59; tangent=normal[::-1]*[1,-1]*width
    n=math.ceil((y-.145)/.17); depth=.28*n+.065
    def pad(d): return at+normal*d
    strip=Polygon([pad(.04)-tangent,pad(.04)+tangent,pad(depth)+tangent,pad(depth)-tangent])
    if not walk.covers(strip) or any(strip.intersects(r) for r in reserved):continue
    bypass=LineString([pad(depth+.45)-tangent,pad(depth+.45)+tangent])
    if not walk.covers(bypass): continue
    reserved.append(strip);step_paths.append([uid,*at,*normal,n])
    def point(d,h,side):
        x,z=pad(d)+side*tangent
        return (x,h,z)
    def quad(a,b,c,d):verts.extend((a,b,c,a,c,d))
    for k in range(n):
        lo=.06 if k==0 else .065+k*.28; hi=(k+1)*.28+.065; top=.145+(y-.145)*(1-k/n)
        lower=.145+(y-.145)*(1-(k+1)/n)
        quad(point(lo,top,-1),point(lo,top,1),point(hi,top,1),point(hi,top,-1))
        quad(point(hi,top,-1),point(hi,top,1),point(hi,lower,1),point(hi,lower,-1))
        for side in (-1,1):quad(point(lo,top,side),point(hi,top,side),point(hi,.144,side),point(lo,.144,side))
groups.append(dict(name='steps',first=start,count=len(verts)-start))
print('steps',len(step_paths),'of',len(thresholds))
emit('solid',solid,0)
print('areas',road.area,foot.area,apron.area,'links',len(links),'triangles',len(verts)//3,'groups',groups)
print('overlap',road.intersection(foot).area,solid.intersection(road).area,solid.intersection(foot).area)
assert road.intersection(foot).area<.1 and solid.intersection(road).area<.1 and solid.intersection(foot).area<.1
# Keep source points for provenance; snap only gameplay destinations to clear paving.
spots={}
clear=foot.buffer(-.7).difference(union(reserved).buffer(.65))
for marker in load(OUT.parent/'cn-hk-mongkok-osm.json')['stations']+[dict(id='mk-laichikok',x=122,z=-38),dict(id='mk-boundary',x=-50,z=-88)]:
    pos=Point(marker['x'],marker['z']); snap=nearest_points(pos,clear)[1]
    spots[marker['id']]=[round(snap.x,3),round(snap.y,3)]
    assert snap.distance(solid)>.55
print('travel',spots)
(OUT/'paving.bin').write_bytes(np.array(verts,dtype='<f4').tobytes())
(OUT/'paving.json').write_text(json.dumps(dict(attribution='© OpenStreetMap contributors, ODbL 1.0',roads=records,groups=groups,links=links,steps=step_paths,spots=spots),separators=(',',':')),encoding='utf8')
