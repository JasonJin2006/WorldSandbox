"""Offline ground-level Mong Kok geometry. Source caches and refined buffers are read-only."""
from pathlib import Path
from collections import Counter
import json,math,hashlib
import numpy as np
from shapely import (Polygon,LineString,Point,box,union_all,make_valid,polygonize,get_parts,
                     constrained_delaunay_triangles,STRtree,set_precision)
HERE=Path(__file__).resolve().parent
CACHE=HERE/'.cache'
OUT=HERE.parents[1]/'apps/web/public/regions/cn-hk-mongkok'
load=lambda p:json.loads(p.read_bytes())
manifest=load(CACHE/'hk-mongkok-pack/manifest.json')
raw=np.fromfile(CACHE/'hk-mongkok-pack/raw.bin','<f4').reshape(-1,3)

def polygons(g):
    if g.geom_type=='Polygon':
        if g.area>.0001:yield g
    elif hasattr(g,'geoms'):
        for part in g.geoms:yield from polygons(part)

def union(parts):
    return union_all(list(parts),grid_size=.005)

def rings(g):
    return [[[list(p) for p in ring.coords] for ring in [poly.exterior,*poly.interiors]] for poly in polygons(g)]

def section(t,y):
    # Intersect the wall soup at torso height: roof overhangs are not solid walls.
    edges=[]
    for tri in t[(t[:,:,1].min(axis=1)<y)&(t[:,:,1].max(axis=1)>y)]:
        hit=[]
        for a,b in zip(tri,np.roll(tri,1,axis=0)):
            if (a[1]<y)!=(b[1]<y):
                p=a+(b-a)*((y-a[1])/(b[1]-a[1]));hit.append((round(float(p[0]),3),round(float(p[2]),3)))
        if len(hit)==2 and hit[0]!=hit[1]:edges.append(LineString(hit))
    if not edges:return Polygon()
    cells=polygonize(get_parts(union_all(edges,grid_size=.005)))
    solids=[]
    for poly in polygons(cells):
        q=poly.representative_point(); inside=False
        for edge in edges:
            (a,b),(c,d)=edge.coords
            if (b>q.y)!=(d>q.y) and q.x<a+(q.y-b)*(c-a)/(d-b):inside=not inside
        if inside:solids.append(poly)
    return union(solids).simplify(.015)

def domains():
    features=[]; bases=[]; roofs=[]
    for b in manifest['buildings']:
        tri=raw[b['vertOffset']:b['vertOffset']+b['vertCount']].reshape(-1,3,3).astype(float)
        low=tri[:,:,1].min();high=tri[:,:,1].max();y=min(high-.015,max(1.47,low+.12))
        g=section(tri,y)
        n=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        upper=tri[n[:,1]>.001]
        fallback=g.area<.1
        if fallback:g=union(Polygon(t[:,[0,2]]) for t in upper)
        if g.is_empty:raise ValueError(b['id'])
        for t in upper:roofs.append((b['id'],Polygon(t[:,[0,2]]),float(t[:,1].mean())))
        features.append(dict(id=b['id'],low=round(float(low),4),high=round(float(high),4),fallback=fallback,polygons=rings(g)))
        bases.append(g)
    index=STRtree([r[1] for r in roofs]); elevated=Counter()
    for f,g in zip(features,bases):
        if f['low']<2:continue
        supports=Counter()
        for j in index.query(g):
            uid,roof,h=roofs[j]
            if uid==f['id'] or h<f['low']-.15:continue
            area=roof.intersection(g).area
            if area>.01:supports[uid]+=area
        f['supportCandidates']=[uid for uid,_ in supports.most_common()]
        elevated['withOverlap' if supports else 'unresolved']+=1
    print('domains',len(features),'fallback',sum(b['fallback'] for b in features),elevated)
    return features,bases

def attach_ranges(features):
    stage=CACHE/'hk-index-v1'
    for kind in ('pos','col','sem'):
        name=f'mongkok_{kind}.bin'
        if (stage/name).read_bytes()!=(OUT/name).read_bytes():raise ValueError('Blender geometry mismatch '+name)
    ranges=load(stage/'mongkok_meta.json')['ranges']
    xyz=np.fromfile(OUT/'mongkok_pos.bin','<f4').reshape(-1,3,3)
    sem=np.fromfile(OUT/'mongkok_sem.bin','u1').reshape(-1,3)
    cursor=0
    for item,r in zip(features,ranges,strict=True):
        assert r['id']==item['id'] and r['first']==cursor
        item.update(r);cursor+=r['count']
        t=xyz[r['first']:cursor]; codes=sem[r['first']:cursor,0]
        doors=[]
        for face in t[(codes==5)&(t[:,:,1].min(axis=1)<1.5)&(np.ptp(t[:,:,1],axis=1)>1.7)]:
            bottom=face[face[:,1]<face[:,1].min()+.01]
            if len(bottom)==2 and np.linalg.norm(bottom[0]-bottom[1])>.7:
                delta=(bottom[1]-bottom[0])[[0,2]].astype(float)
                normal=delta[::-1]*[1,-1]/np.linalg.norm(delta)
                doors.append([*np.round(bottom.mean(axis=0).astype(float),3).tolist(),*normal.tolist()])
        item['doors']=doors
    assert cursor==len(xyz)

if __name__=='__main__':
    features,bases=domains()
    attach_ranges(features)
    buildings=union(g for f,g in zip(features,bases) if f['low']<2 and f['high']>.1)
    print('building area',buildings.area,'spawn clearance',buildings.distance(Point(0,80)))
    print('door panels',sum(len(f['doors']) for f in features))
    payload=dict(features=features,collision=rings(buildings),origin=manifest['origin'])
    (OUT/'domains.json').write_text(json.dumps(payload,separators=(',',':'),allow_nan=False),encoding='utf8')
