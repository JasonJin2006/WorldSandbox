"""Rebuild a copy, checking independent feature IDs and near/far ranges."""
import sys,site,shutil,tempfile,json,subprocess
from pathlib import Path
sys.path.append(site.getusersitepackages())
import numpy as np
from shapely import Polygon
root=Path(__file__).resolve().parent/'world-production'
pack=root/'generated/shibuya'
with tempfile.TemporaryDirectory() as tmp:
    target=Path(tmp); out=target/'generated/shibuya';out.mkdir(parents=True)
    for name in ('manifest.json','street.json'):shutil.copyfile(pack/name,out/name)
    for name in ('facades.py','b3dm.py','tokyo-facades.json'):shutil.copyfile(root/name,target/name)
    (target/'shibuya-151').mkdir()
    shutil.copyfile(root/'shibuya-151/data151.b3dm',target/'shibuya-151/data151.b3dm')
    subprocess.run([sys.executable,'-I',str(target/'facades.py')],check=True)
    for name in ('facades.json','facades.bin'):assert (out/name).read_bytes()==(pack/name).read_bytes()
items=json.loads((pack/'facades.json').read_bytes())['items']
ids={b['id'] for b in json.loads((pack/'manifest.json').read_bytes())['items']}
verts=np.fromfile(pack/'facades.bin','<f4').reshape(-1,3,6)
cursor=0
for b in items:
    assert b['id'] not in ids and b['first']==cursor<b['bodyEnd']<b['end']
    ids.add(b['id']);cursor=b['end']
    body=verts[b['first']:b['bodyEnd'],:,:3]
    assert abs(body[:,:,1].max()-(b['base']+b['height']))<.001
    assert Polygon(b['rings'][0]).is_valid
assert cursor==len(verts) and np.isfinite(verts).all()
print(len(items),len(ids),len(verts))
