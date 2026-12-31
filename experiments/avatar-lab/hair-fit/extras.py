from pathlib import Path
from zipfile import ZipFile
import json
root=Path(__file__).resolve().parent
z=ZipFile(root/'download/hair01.zip');result={}
for name,label in [('short_messy','蓬松碎发'),('straight_bangs','齐刘海'),('strawberry_cloud','云朵卷'),('bob_inverted_bangs','短波波'),('hair_bun_brown','低发髻'),('rev_fr_braidbun1','编发盘髻'),('bob_blunt','中分短发'),('hair_06','长刘海')]:
    path=next(f for f in z.namelist() if f.endswith('/'+name+'.obj'));pos=[];idx=[]
    for line in z.read(path).splitlines():
        if line.startswith(b'v '):pos.extend(float(x) for x in line.split()[1:4])
        if line.startswith(b'f '):
            face=[int(x.split(b'/')[0])-1 for x in line.split()[1:]]
            for i in range(2,len(face)):idx.extend([face[0],face[i-1],face[i]])
    assert min(idx)>=0 and max(idx)<len(pos)//3
    result[name]=dict(pos=pos,index=idx,label=label,source=path.split('/')[1].split('_')[0],fit=[.13,.118,.131,0,.896,-.011])
(root/'extra.json').write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf8')
