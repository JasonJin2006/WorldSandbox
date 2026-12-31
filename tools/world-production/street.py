"""Derived walk layer. Never modify the raw DTM, source geometry or edits."""
from pathlib import Path
import json, hashlib
import numpy as np
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates
from shapely import Polygon, make_valid, get_parts
from produce import build, CONFIG, ROOT, encode

OUT = ROOT/'apps/web/public/regions/nl-amsterdam'
model = build(json.loads(CONFIG.read_bytes()))
manifest = json.loads((OUT/'ahn/manifest.json').read_bytes())
grid = np.zeros((513,513))
for z in range(2):
    for x in range(2):
        name = f'1-{x}-{z}.bin'
        data = (OUT/'ahn'/name).read_bytes()
        if hashlib.sha256(data).hexdigest()!=manifest['tiles'][name]:
            raise ValueError(name)
        grid[z*256:z*256+257,x*256:x*256+257] = np.frombuffer(data,'<i2').reshape(257,257)
valid = grid != manifest['nodata']
# Normalized convolution avoids pulling missing roofs/canals down to zero.
weight = gaussian_filter(valid.astype(float), 6)
weighted = gaussian_filter(np.where(valid, grid, 0.), 6)
filtered = weighted/np.maximum(weight, .01)
indices = distance_transform_edt(weight < .01, return_distances=False, return_indices=True)
filtered = gaussian_filter(filtered[tuple(indices)],4)
# Fixed datum shared by all clients, taper only the outer handoff strip.
axis = np.arange(-128,129,2)
fade = np.clip((128-np.maximum.outer(abs(axis),abs(axis)))/12,0,1)
field = np.rint((filtered[::4,::4]-650)*fade).astype(int)

def ground(x,z):
    return float(map_coordinates(field.astype(float), [[(z+128)/2],[(x+128)/2]],order=1,mode='constant')[0])/1000

bases, seams, walls = {}, {}, []
for uid,b in sorted(model['buildings'].items()):
    paths = []
    for shell,*holes in b['polygons']:
        for poly in get_parts(make_valid(Polygon(shell,holes))):
            if poly.geom_type != 'Polygon': continue
            for ring in [poly.exterior,*poly.interiors]:
                path = [[round(x,3),round(ground(x,z),3),round(z,3)] for x,z in ring.segmentize(2).coords]
                paths.append(path)
    samples = [y for path in paths for _,y,_ in path]
    base = round(max(samples)+.015,3)
    bases[uid] = base
    seams[uid] = dict(boundaries=paths,parts=b['parts'],base=base,baseNAP=b['baseNAP'],
                      seed=hashlib.sha256((model['rules']+':'+uid).encode()).hexdigest()[:16])
    for path in paths:
        for (x,y,z),(u,v,w) in zip(path,path[1:]):
            walls.extend([x,y-.2,z,u,v-.2,w,x,base,z,u,v-.2,w,u,base,w,x,base,z])
result = dict(version=1,datumNAP=.65,gridMM=field.ravel().tolist(),bases=bases)
(OUT/'street.json').write_bytes(encode(result))
(OUT/'foundations.bin').write_bytes(np.array(walls,dtype='<f4').tobytes())
seam_data = encode(seams)
path = CONFIG.parent/'generated'/('seams-'+hashlib.sha256(seam_data).hexdigest()+'.json')
path.parent.mkdir(exist_ok=True)
if not path.exists(): path.write_bytes(seam_data)
if path.read_bytes()!=seam_data: raise ValueError('Damaged seam archive')
(CONFIG.parent/'generated/current-seams.txt').write_text(path.name,encoding='ascii')
print(len(bases),field.min(),field.max(),len(walls)//9,path.name)
