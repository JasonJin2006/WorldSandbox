"""Check the shipped sample geometry rather than the intermediate Python arrays."""
from pathlib import Path
import json,sys,site
sys.path.append(site.getusersitepackages())
import numpy as np
from scipy.ndimage import map_coordinates
ROOT=Path(__file__).resolve().parents[1]
pack=ROOT/'tools/world-production/generated/shibuya'
data=json.loads((pack/'street.json').read_bytes())
meta=json.loads((pack/'manifest.json').read_bytes())
field=np.array(data['gridMM'],float).reshape(129,129)/1000
walls=np.fromfile(pack/'foundations.bin','<f4').reshape(-1,3,3).astype(float)
models=np.fromfile(pack/'mesh.bin','<f4').reshape(-1,3,3).astype(float)
report={}
end=0
for b in meta['items']:
    uid=b['id']; seam=data['seams'][uid]
    assert seam['first']==end and seam['count']%2==0
    end+=seam['count']
    strip=walls[seam['first']:end].reshape(-1,6,3)
    assert np.array_equal(strip[:,1],strip[:,3]) and np.array_equal(strip[:,2],strip[:,5])
    low=strip[:,[0,1]].reshape(-1,3); high=strip[:,[2,4]].reshape(-1,3)
    assert np.array_equal(low[:,[0,2]],high[:,[0,2]])
    # Distance to the actual 3D edges in the source mesh after the same rigid shift.
    tri=models[b['first']:b['first']+b['count']].copy()
    tri[:,:,1]+=data['bases'][uid]
    tri=tri[tri[:,:,1].min(axis=1)<=high[:,1].max()+.01]
    starts=tri.reshape(-1,3); vectors=np.roll(tri,-1,axis=1).reshape(-1,3)-starts
    lengths=np.maximum((vectors*vectors).sum(axis=1),1e-15)
    worst=0
    for chunk in np.array_split(high,len(high)//100+1):
        delta=chunk[:,None,:]-starts
        t=np.clip((delta*vectors).sum(axis=2)/lengths,0,1)
        worst=max(worst,float(np.linalg.norm(delta-t[:,:,None]*vectors,axis=2).min(axis=1).max()))
    ground=map_coordinates(field,[(low[:,2]+128)/2,(low[:,0]+128)/2],order=1)
    clearance=float((high[:,1]-ground).min()); depth=float((ground-low[:,1]).min())
    assert worst<.0001 and clearance>.02 and depth>.24,(uid,worst,clearance,depth)
    report[uid]=dict(maxGapM=worst,minClearanceM=clearance,minEmbedmentM=depth,segments=len(strip))
assert len(report)==30 and end==len(walls)
(ROOT/'docs/runs/phase3-shibuya-seams.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(len(report),end,max(r['maxGapM'] for r in report.values()),min(r['minClearanceM'] for r in report.values()))
