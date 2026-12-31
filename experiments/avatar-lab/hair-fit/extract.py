"""Read only static, bind-pose geometry. No rig or production assets are edited."""
from pathlib import Path
import json,struct
here=Path(__file__).resolve().parent
models=here.parents[2]/'apps/web/public/models/humans'
standard=here.parent/'open-character-review/standard'
styles={};people={}
for name,mat in [('woman_casual','Hair_Blond'),('woman_formal','Red'),('man_casual','Hair'),('man_casual2','Hair'),('man_suit','Hair'),('Female','MI_Hair_2'),('Male','MI_Hair_1')]:
    source=standard if name in ('Female','Male') else models
    raw=(source/(name+'.glb')).read_bytes();end=20+struct.unpack_from('<I',raw,12)[0];doc=json.loads(raw[20:end])
    def read(idx):
        a=doc['accessors'][idx];v=doc['bufferViews'][a['bufferView']];fmt='<'+{'SCALAR':'','VEC3':'3'}[a['type']]+{5126:'f',5125:'I',5123:'H',5121:'B'}[a['componentType']]
        start=end+8+v.get('byteOffset',0)+a.get('byteOffset',0);step=v.get('byteStride',struct.calcsize(fmt))
        return [x for i in range(a['count']) for x in struct.unpack_from(fmt,raw,start+i*step)]
    if name in ('woman_casual','man_casual'):people[name]=[]
    for node in doc['nodes']:
        if 'mesh' not in node:continue
        for prim in doc['meshes'][node['mesh']]['primitives']:
            material=doc['materials'][prim['material']]['name'];hair=material==mat and ('Head' in node['name'] or '_Hair_' in node['name'])
            if not hair and name not in people:continue
            pos=read(prim['attributes']['POSITION']);idx=read(prim['indices']);mesh={'pos':[round(v,6) for v in pos],'index':idx,'mat':material}
            if hair:
                styles[name]=mesh;print(name,len(idx)//3)
            else:people[name].append(mesh)
assert len(styles)==7
(here/'mesh.json').write_text(json.dumps({'people':people,'styles':styles},separators=(',',':')))
