"""Blender 5.2 + MPFB. Export the two fitted neutral meshes and sparse native targets."""
from pathlib import Path
import bpy, json, gzip, array
from bl_ext.user_default.mpfb.services import HumanService as H, LocationService
root=Path(__file__).resolve().parent
src=root.parent/'preset-comparison'
out=root/'data';out.mkdir(exist_ok=True)
params=json.loads((src/'parameters.json').read_text())
base=Path(LocationService.get_mpfb_data('targets'))
controls=[]
def group(label,folder,items):
    for pair in items.split():
        name,stem,*suffix=pair.split(':')
        targets=[]
        for end in (suffix or ['decr','incr']):
            rows=[]
            for side in (['l','r'] if '*' in stem else ['']):
                path=base/folder/(stem.replace('*',side)+'-'+end+'.target.gz')
                for line in gzip.open(path,'rt'):
                    if not line.strip() or line.startswith('#'):continue
                    i,x,y,z=map(float,line.split());rows.extend([int(i),x*.1,y*.1,z*.1])
            assert rows;targets.append(rows)
        controls.append(dict(group=label,label=name,key=stem,targets=targets))
group('脸型','head','脸宽:head-scale-horiz 脸长:head-scale-vert 头部纵深:head-scale-depth 面颊丰润:head-fat 面部成熟度:head-age 圆脸:head:round 方脸:head:square 椭圆脸:head:oval 菱形脸:head:diamond')
group('脸型','cheek','颧骨突出:*-cheek-bones 颧骨高度:*-cheek-trans:down:up 脸颊体积:*-cheek-volume')
group('脸型','forehead','额头高度:forehead-scale-vert 太阳穴:forehead-temple 额头前后:forehead-trans:backward:forward')
group('下颌','chin','下巴宽度:chin-width 下巴长度:chin-height 下颌下移:chin-jaw-drop 下巴前突:chin-prominent 下颌前突:chin-prognathism 下巴凹陷:chin-cleft 下颌骨感:chin-bones')
group('眉眼','eyes','眼睛大小:*-eye-scale 眼距:*-eye-trans:in:out 眼位高低:*-eye-trans:down:up 内眼角:*-eye-corner1:down:up 外眼角:*-eye-corner2:down:up 眼裂内侧:*-eye-height1 眼裂中部:*-eye-height2 眼裂外侧:*-eye-height3 上眼睑高度:*-eye-eyefold:down:up 眼睑倾斜:*-eye-eyefold-angle:down:up 内眦褶皱:*-eye-epicanthus:in:out 眼袋:*-eye-bag')
group('眉眼','eyebrows','眉毛高度:eyebrows-trans:down:up 眉毛角度:eyebrows-angle:down:up 眉骨前后:eyebrows-trans:backward:forward')
group('鼻子','nose','鼻宽:nose-scale-horiz 鼻长:nose-scale-vert 鼻部深度:nose-scale-depth 鼻位高低:nose-trans:down:up 鼻部前后:nose-trans:backward:forward 鼻尖上翘:nose-point:down:up 鼻尖宽度:nose-point-width 鼻翼外扩:nose-flaring 鼻孔宽度:nose-nostrils-width 鼻孔角度:nose-nostrils-angle:down:up 鼻梁曲线:nose-curve:concave:convex 鼻梁上宽:nose-width1 鼻梁中宽:nose-width2 鼻梁下宽:nose-width3 鼻部体积:nose-volume')
group('嘴唇','mouth','嘴宽:mouth-scale-horiz 唇高:mouth-scale-vert 唇部深度:mouth-scale-depth 嘴部高低:mouth-trans:down:up 嘴部前后:mouth-trans:backward:forward 嘴角:mouth-angles:down:up 上唇厚度:mouth-upperlip-volume 下唇厚度:mouth-lowerlip-volume 唇峰:mouth-cupidsbow 唇峰宽度:mouth-cupidsbow-width 人中:mouth-philtrum-volume 酒窝:mouth-dimples:in:out')
group('耳颈','ears','耳朵大小:*-ear-scale 耳朵高度:*-ear-trans:down:up 耳垂:*-ear-lobe 耳朵角度:*-ear-rot:backward:forward 招风耳:*-ear-wing')
group('耳颈','neck','颈宽:neck-scale-horiz 颈长:neck-scale-vert 颈部厚度:neck-scale-depth')
group('躯干','torso','上身宽度:torso-scale-horiz 上身长度:torso-scale-vert 上身厚度:torso-scale-depth 肩腰比:torso-vshape 腰围:measure-waist-circ 胯围:measure-hips-circ 胸围:measure-bust-circ')
group('躯干','hip','胯宽:hip-scale-horiz 胯部厚度:hip-scale-depth 腰线高度:hip-waist:down:up')
group('四肢','arms','上臂长度:measure-upperarm-length 前臂长度:measure-lowerarm-length 上臂围度:measure-upperarm-circ 肩部肌肉:*-upperarm-shoulder-muscle 上臂肌肉:*-upperarm-muscle 前臂肌肉:*-lowerarm-muscle')
group('四肢','legs','大腿长度:upperlegs-height 小腿长度:lowerlegs-height 大腿围度:measure-thigh-circ 小腿围度:measure-calf-circ 膝盖围度:measure-knee-circ 大腿肌肉:*-upperleg-muscle 小腿肌肉:*-lowerleg-muscle')
for c in controls:
    if len(c['targets'])==1 or c['key'].endswith('-trans'):c['key']+='-'+c['label']
assert len(set(c['key'] for c in controls))==len(controls)
values=array.array('f')
for c in controls:
    chunks=[]
    for rows in c['targets']:
        chunks.append([len(values),len(rows)]);values.extend(rows)
    c['targets']=chunks
(out/'targets.bin').write_bytes(values.tobytes());(out/'controls.json').write_text(json.dumps(controls,ensure_ascii=False),encoding='utf8');print('CONTROLS',len(controls),flush=True)

def coords(mesh):return [[round(v.co.x,6),round(v.co.z,6),round(-v.co.y,6)] for v in mesh.vertices]
def geometry(mesh,allowed=None):
    uv=mesh.uv_layers.active.data;indices=[];ids=[];tex=[];seen={}
    for tri in mesh.loop_triangles:
        if allowed is not None and any(i not in allowed for i in tri.vertices):continue
        for i,loop in zip(tri.vertices,tri.loops):
            u,v=uv[loop].uv;key=(i,round(u,6),round(v,6))
            if key not in seen:seen[key]=len(ids);ids.append(i);tex.extend(key[1:])
            indices.append(seen[key])
    return dict(ids=ids,uv=tex,index=indices)
for key in ['866','1760']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    info=H._create_default_human_info_dict()
    for line in params[key]:H._parse_mhm_modifier_line(info,line)
    body=H.create_human(False,True,True,False,.1,info['phenotype']);H._load_targets(info,body);bpy.context.view_layer.update()
    points=coords(body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data)
    female=key=='866';parts={};suit='female_casualsuit01' if female else 'male_casualsuit06'
    equip={'eyes':'high-poly','hair':'braid01' if female else 'short04','eyebrows':'eyebrow006' if female else 'eyebrow009','suit':suit,'shoes':'shoes05'}
    if female:equip['eyelashes']='eyelashes01'
    for slot,name in equip.items():
        clothing=slot in ('suit','shoes');path=(root/'wardrobe/clothes' if clothing else src/'system-cc0'/slot)/name/(name+'.mhclo')
        obj=H.add_mhclo_asset(str(path),body,asset_type='Clothes' if clothing else slot,set_up_rigging=False,subdiv_levels=0)
        bind=[]
        for line in path.read_text(encoding='utf8').split('verts 0\n')[1].splitlines():
            a=line.split()
            if not a or not a[0].isdigit():continue
            if len(a)==1:bind.extend([int(a[0]),0,0,1,0,0])
            else:bind.extend(map(int,a[:3]));bind.extend(map(float,a[3:6]))
            if len(bind)==len(obj.data.vertices)*6:break
        assert len(bind)==len(obj.data.vertices)*6,name
        parts[slot]=dict(**geometry(obj.data),bind=bind,points=coords(obj.data),texture={'eyes':'brown_eye','hair':name+'_diffuse','suit':name+'_diffuse','shoes':name+'_diffuse'}.get(slot,name))
    for path in sorted((root/'hair-source/hair').glob('*/*.mhclo')):
        from bl_ext.user_default.mpfb.entities.clothes.mhclo import Mhclo
        asset=Mhclo();asset.load(str(path))
        obj=H.add_mhclo_asset(str(path),body,asset_type='hair',set_up_rigging=False,subdiv_levels=0)
        bind=[]
        for i in range(len(obj.data.vertices)):
            row=asset.verts[i];bind.extend(row['verts']);bind.extend(row['weights'])
        parts['hair_'+path.stem]=dict(**geometry(obj.data),bind=bind,points=coords(obj.data),texture='dye_'+path.stem)
    visible=set();groups=body.vertex_groups
    for v in body.data.vertices:
        names={groups[g.group].name for g in v.groups if g.weight>.5}
        if 'body' in names and not any(n.startswith('Delete.') for n in names):visible.add(v.index)
    parts['skin']=dict(**geometry(body.data,visible),texture='young_lightskinned_female_diffuse' if female else 'middleage_lightskinned_male_diffuse2')
    print('MESH',key,len(points),len(visible),len(parts['skin']['index']),flush=True)
    parts.pop('hair')
    (out/(key+'-styles.json')).write_text(json.dumps(dict(points=points,parts=parts),separators=(',',':')))
