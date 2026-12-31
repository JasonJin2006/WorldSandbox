"""Repack Blender ranges by building centre, never split a single source component."""
from hk_streets import OUT,manifest,raw,load
import numpy as np
import json,hashlib
from collections import defaultdict

folder=OUT/'tiles';folder.mkdir(exist_ok=True)
features=load(OUT/'domains.json')['features']
pos=np.fromfile(OUT/'mongkok_pos.bin','<f4').reshape(-1,3)
col=np.fromfile(OUT/'mongkok_col.bin','u1').reshape(-1,3)
sem=np.fromfile(OUT/'mongkok_sem.bin','u1')
tiles=defaultdict(list)
for f,b in zip(features,manifest['buildings'],strict=True):
    assert f['id']==b['id']
    x,_,z=b['anchor'];tiles[f'{int((x+450)//150)}-{int((z+350)//140)}'].append((f,b))
index=[]
for key,objects in sorted(tiles.items()):
    ranges=[];near=[];far=[];colors=[];codes=[];fend=nend=0
    for item,b in objects:
        i=b['vertOffset'];v=raw[i:i+b['vertCount']];far.append(v)
        i=item['first']*3;j=i+item['count']*3
        near.append(pos[i:j]);colors.append(col[i:j]);codes.append(sem[i:j]);fend+=len(v)//3;nend+=item['count']
        ranges.append([item['id'],fend,nend])
    def pack(xyz,rgb,sm):return xyz.tobytes()+rgb.tobytes()+sm.tobytes()
    p=np.concatenate(near);c=np.concatenate(colors);s=np.concatenate(codes)
    verts=np.concatenate(far);tri=verts.reshape(-1,3,3);norm=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]);roof=np.repeat(norm[:,1]>.55*np.linalg.norm(norm,axis=1),3)
    farcol=np.where(roof[:,None],[166,159,149],[206,194,176]).astype('u1')
    blobs=[pack(verts,farcol,roof.astype('u1')),pack(p,c,s)]
    info=dict(key=key,ranges=ranges,bounds=[*p.min(axis=0).tolist(),*p.max(axis=0).tolist()])
    for lod,data in zip(('far','near'),blobs):
        name=f'{key}-{lod}-{hashlib.sha256(data).hexdigest()[:12]}.bin'
        (folder/name).write_bytes(data);info[lod]=dict(file=name,bytes=len(data))
    index.append(info)
assert sum(t['ranges'][-1][2] for t in index)*3==len(pos)
assert sum(t['ranges'][-1][1] for t in index)*3==len(raw)
(folder/'index.json').write_text(json.dumps(index,separators=(',',':')),encoding='utf8')
print(len(index),sum(t['far']['bytes'] for t in index),sum(t['near']['bytes'] for t in index))
