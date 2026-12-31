"""Run in this directory. Generate all directional fits from the live slider functions."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['MKL_NUM_THREADS']='1'
import numpy as np
from scipy.spatial import cKDTree
from scipy.optimize import lsq_linear
import json, subprocess
from pathlib import Path

raw=json.loads(subprocess.check_output(['node','basis.mjs']))
keys=['height']+raw['keys']
def sample(meshes,head,n,seed):
    rng=np.random.default_rng(seed)
    tri=np.concatenate([np.asarray(m['xyz'])[:,np.array(m['idx']).reshape(-1,3)] for m in meshes if m['head']==head],axis=1)
    if head:
        # Front facial skin, excluding neck, scalp, hair and separate eye/brow meshes.
        c=tri[0].mean(1)
        tri=tri[:,(c[:,2]>.085)&(c[:,1]>c[:,1].max()-.225)]
    a,b,c=tri[0].transpose(1,0,2)
    area=np.linalg.norm(np.cross(b-a,c-a),axis=1)
    j=rng.choice(len(a),n,p=area/area.sum())
    w=rng.dirichlet([1,1,1],n)
    pts=np.einsum('knij,ni->njk',tri[:,j],w)
    pts[:,:,1:]-=pts[:,:,:1]
    return pts

def pose(a,x):
    return (a[:,:,0]+a[:,:,1:]@x[1:])*(1+.105*x[0])

def fit(src,dst):
    x=np.zeros(len(keys))
    trees=[cKDTree(b[:,:,0]) for b in dst]
    for _ in range(24):
        rows=[];err=[]
        for a,b,tree,weight in zip(src,dst,trees,[1,1.6]):
            q=pose(a,x)
            d,j=tree.query(q)
            r,k=cKDTree(q).query(b[:,:,0])
            ai=np.r_[np.arange(len(a)),k]
            bi=np.r_[j,np.arange(len(b))]
            jac=a[ai].copy()
            jac[:,:,1:]*=1+.105*x[0]
            jac[:,:,0]=q[ai]*.105/(1+.105*x[0])
            rows.append(jac.reshape(-1,len(x))*weight)
            err.append((b[bi,:,0]-q[ai]).ravel()*weight)
        A=np.vstack(rows);y=np.concatenate(err)
        # Small prior favours neutral values for unobservable parameters.
        prior=.032
        delta=lsq_linear(np.vstack([A,np.eye(len(x))*prior]),np.r_[y,-x*prior],
                         bounds=(-1-x,1-x),method='bvls').x
        x+=delta
        if np.max(abs(delta))<.0005:break
    return np.clip(x,-1,1).round(3)

train=[[sample(m,h,1100 if h else 1900,30+h) for h in (False,True)] for m in raw['out']]
def validate(a,b,x):
    q=pose(a,x)
    t=b[:,:,0]
    d=np.r_[cKDTree(q).query(t)[0],cKDTree(t).query(q)[0]]*1000
    return [round(float(d.mean()),2),round(float(np.percentile(d,95)),2)]
test=[[sample(m,h,12000 if h else 24000,100+h) for h in (False,True)] for m in raw['out']]
results={}
for i,a in enumerate(train):
    for j,b in enumerate(train):
        if i==j:continue
        x=fit(a,b)
        scale=x*0
        from scipy.optimize import minimize_scalar
        target=cKDTree(b[0][:,:,0])
        def score(h):
            scale[0]=h
            q=pose(a[0],scale)
            return target.query(q)[0].mean()+cKDTree(q).query(b[0][:,:,0])[0].mean()
        scale[0]=minimize_scalar(score,bounds=(-1,1),method='bounded').x
        metrics=[[validate(u,v,t) for t in (x*0,scale,x)] for u,v in zip(test[i],test[j])]
        results[f'{i}-{j}']=dict(scale=float(scale[0]),values=dict(zip(keys,x)),body=metrics[0],face=metrics[1])
        print(i,j,metrics,flush=True)
Path('results.json').write_text(json.dumps(results,indent=2)+'\n')

