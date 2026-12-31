"""Run after plateau.py. Decode pinned GSI PNG and MLIT road MVT in local Web Mercator metres."""
import sys, site, math, json, hashlib
from pathlib import Path
sys.path.append(site.getusersitepackages())
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
import mapbox_vector_tile
from shapely import (box, Polygon, LineString, get_parts, union_all, make_valid,
                     constrained_delaunay_triangles, transform, geometry)

HERE=Path(__file__).resolve().parent
OUT=HERE/'generated/shibuya'
meta=json.loads((OUT/'manifest.json').read_bytes())
lon,lat=meta['origin']; phi=math.radians(lat)
world=40075016.68557849*math.cos(phi)
u=(lon+180)/360; v=(1-math.asinh(math.tan(phi))/math.pi)/2
sources=[]

def read(path, url, digest):
    raw=(HERE/path).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=digest: raise ValueError(path)
    sources.append(dict(file=path,url=url,sha256=digest))
    return raw

images=[]
for x,sha in enumerate(['127fd29e627062b0ab88e31919e0ccfa7c2fc6b0e39953c9011a1bee0b658460','d8a3aeacc0968bee4528751a19ef3972847048704efa3149bf87e61a2a6e642f'],14549):
    path=f'gsi-{x}/6452.png'
    read(path,f'https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/14/{x}/6452.png',sha)
    with Image.open(HERE/path) as image:
        assert image.size==(256,256) and image.mode=='RGB'
        images.append(np.array(image).astype(int)@[65536,256,1])
raw=np.hstack(images)
raw=np.where(raw==2**23,np.nan,np.where(raw>2**23,raw-2**24,raw))/100
z,x=np.mgrid[-128:129:2,-128:129:2]
coords=[((v+z/world)*2**14-6452)*256-.5, ((u+x/world)*2**14-14549)*256-.5]
dem=map_coordinates(raw,coords,order=1,cval=np.nan)
assert np.isfinite(dem).all()
# Transition to the flat global background only in the 16 m perimeter strip.
datum=math.floor(dem.min())-1
field=np.rint((dem-datum)*1000*np.clip((128-np.maximum(abs(x),abs(z)))/16,0,1))
def elevation(points):
    return map_coordinates(field,[(np.array(points)[:,1]+128)/2,(np.array(points)[:,0]+128)/2],order=1)/1000

roads=[]; ids=set(); patch=box(-120,-120,120,120)
for tx,sha in enumerate(['74f533d11e89b018a807e5286011e21df7660f2d3c023d5a925c4278ea354f69','3eb06cf0154a2e174d36727de9c08c9e88d8f3b41cb0073a3bb60d0fb9039a9f'],58199):
    url=f'https://assets.cms.plateau.reearth.io/assets/a9/127c8d-6901-4ddb-9ee0-29866ac80669/13113_shibuya-ku_pref_2025_citygml_1_op_tran_mvt_lod1/16/{tx}/25811.mvt'
    layer=mapbox_vector_tile.decode(read(f'tran-{tx}/25811.mvt',url,sha),default_options={'y_coord_down':True})['Road']
    def local(p):return ((p/layer['extent']+[tx,25811])/65536-[u,v])*world
    corner=local(np.array([[0,0],[layer['extent']]*2])).ravel()
    clip=patch.intersection(box(*corner))
    for f in layer['features']:
        g=make_valid(transform(geometry.shape(f['geometry']),local)).intersection(clip)
        if g.area>.01:
            roads.append(g); ids.add(f['properties']['gml_id'])
network=union_all(roads,grid_size=.01)
road=[]
for poly in get_parts(network):
    if poly.geom_type!='Polygon':continue
    for t in constrained_delaunay_triangles(poly).geoms:
        road.extend([[float(a),0,float(b)] for a,b in list(t.exterior.coords)[:3]])
assert road
# Only the pinned LoD2 sample has been checked for this bottom-face height band.
from collections import Counter
triangles=np.fromfile(OUT/'mesh.bin',dtype='<f4').reshape(-1,3,3).astype(float)
walls=[]; bases={}; footprints=[]; seams={}
for item in meta['items']:
    uid=item['id']
    for path in item['rings']: footprints.append(make_valid(Polygon(path)))
    t=triangles[item['first']:item['first']+item['count']]
    normal=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0])
    bottom=t[(normal[:,1]<-.001)&(t[:,:,1].max(axis=1)<2)]
    edges=Counter(tuple(sorted((tuple(face[i]),tuple(face[(i+1)%3])))) for face in bottom for i in range(3))
    boundary=[np.array(edge) for edge,n in edges.items() if n==1]
    if not boundary or max(edges.values())>2: raise ValueError(uid)
    degree=Counter(tuple(p) for edge in boundary for p in edge)
    # Two closed rings may meet at one vertex (13113-bldg-1314). Odd degree leaves an open end.
    if any(d%2 for d in degree.values()): raise ValueError('Open bottom contour '+uid)
    strips=[]
    for edge in boundary:
        length=np.linalg.norm(edge[1]-edge[0])
        line=np.linspace(*edge,max(2,math.ceil(length/.5)+1))
        strips.append((line,elevation(line[:,[0,2]])))
    # One rigid vertical translation. Preserve the original slope of every bottom edge.
    base=math.ceil(1000*max(float(np.max(y-line[:,1])) for line,y in strips))/1000+.03
    bases[uid]=base
    first=len(walls)//9
    for line,y in strips:
        for i,(p,q) in enumerate(zip(line,line[1:])):
            a,h,b=p; c,k,d=q
            top=[a,h+base,b]; next_top=[c,k+base,d]
            low=[a,y[i]-.25,b]; next_low=[c,y[i+1]-.25,d]
            walls.extend(low+next_low+top+next_low+next_top+top)
    seams[uid]=dict(first=first,count=len(walls)//9-first,edges=len(boundary))
# Select a reproducible 24 m line entirely within road polygons, outside source building projections.
walkable=network.difference(union_all(footprints)).buffer(-.6)
best=None
for a in range(-108,109,4):
    for b in range(-108,109,4):
        for angle in np.arange(0,math.pi,math.pi/12):
            segment=np.array([[a,b],[a+24*math.cos(angle),b+24*math.sin(angle)]])
            if abs(segment).max()>108 or not walkable.contains(LineString(segment)):continue
            profile=elevation(np.linspace(*segment,49))
            if np.max(np.abs(np.diff(profile)))>.075: continue
            heights=profile[[0,-1]]; change=abs(float(heights[1]-heights[0]))
            if best is None or change>best['rise']:
                best=dict(rise=change,points=segment[np.argsort(heights)].tolist())
assert best
result=dict(version=1,seams=seams,gridMM=field.astype(int).ravel().tolist(),bases=bases,datumMetres=datum,road=road,roadIds=sorted(ids),sources=sources,
            rangeM=[dem.min(),dem.max()],walk=best,credit='国土地理院 標高タイル DEM5A・国土交通省 PLATEAU 渋谷区 2025 道路（加工）')
(OUT/'street.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False),encoding='utf8')
(OUT/'foundations.bin').write_bytes(np.array(walls,dtype='<f4').tobytes())
print(result['rangeM'],len(ids),len(road)//3,len(walls)//9,best)
