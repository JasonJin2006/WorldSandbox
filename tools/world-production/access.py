"""BGT shared-edge graph and candidate crossings from refined panel geometry."""
import json, hashlib
import numpy as np
from shapely import Polygon, Point, LineString, STRtree, make_valid, union_all, get_parts
from produce import ROOT, CONFIG, build, encode

MODES = {'voetpad':'foot', 'rijbaan lokale weg':'motor', 'fietspad':'cycle', 'OV-baan':'transit', 'inrit':'driveway'}


def graph(model):
    faces, nodes, links = {}, {}, []
    for uid,s in sorted(model['surfaces'].items()):
        if s['kind'] not in MODES: continue
        outer,*holes = s['polygons'][0]
        faces[uid] = make_valid(Polygon(outer,holes))
        nodes[uid] = dict(mode=MODES[s['kind']], level=s['level'], direction=None, restrictions=None)
    ids = list(faces)
    tree = STRtree(list(faces.values()))
    for i,uid in enumerate(ids):
        for j in sorted(tree.query(faces[uid],predicate='intersects')):
            if j<=i: continue
            other = ids[j]
            a,b = nodes[uid],nodes[other]
            if a['mode']!=b['mode']: continue
            # A bridge abutment must share a boundary, never just overlap in plan.
            if a['level']!=b['level']: continue
            border = faces[uid].boundary.intersection(faces[other].boundary)
            for part in get_parts(border):
                if part.geom_type=='LineString' and part.length>=.9:
                    links.append([uid,other,list(part.interpolate(.5,normalized=True).coords[0])])
                    break
    return nodes,links,faces


def panels(folder):
    meta=json.loads((folder/'processed_manifest.json').read_bytes())
    xyz=np.fromfile(folder/'processed_pos.bin',dtype='<f4').reshape(-1,3)
    sem=np.fromfile(folder/'processed_sem.bin',dtype='u1')
    assert len(xyz)==len(sem)==meta['total_verts']
    for b in meta['buildings']:
        i=b['vert_offset']; end=i+b['vert_count']
        for tri in xyz[i:end].reshape(-1,3,3)[(sem[i:end].reshape(-1,3)==5).all(axis=1)]:
            if np.ptp(tri[:,1])<1.5: continue
            bottom=tri[tri[:,1]<.3][:,[0,2]].astype(float)
            if len(bottom)!=2: continue
            a,c=bottom
            width=np.linalg.norm(c-a)
            if not .65<width<2: continue
            yield b['id'], (a+c)/2, (c-a)[::-1]*[1,-1]/width


def routes(model,nodes,faces,folder):
    blocks=union_all([make_valid(Polygon(shell,holes)) for b in model['buildings'].values() for shell,*holes in b['polygons']])
    def layer(mode):
        return union_all([faces[k] for k,n in nodes.items() if n['level']==0 and n['mode']==mode])
    foot,road=layer('foot'),layer('motor')
    space=union_all([foot,road]).buffer(.015)
    out=[]
    for uid,door,normal in panels(folder):
        for direction in (normal,-normal):
            start=door+.7*direction
            if not foot.contains(Point(start)): continue
            ray=LineString([start,door+35*direction])
            segments=[p for p in get_parts(ray.intersection(road)) if p.length>2]
            if not segments: continue
            section=min(segments,key=lambda p:ray.project(Point(p.coords[0])))
            end=np.array(section.coords[-1])+direction*1.1
            path=LineString([start,end])
            if not foot.contains(Point(end)) or not space.covers(path) or blocks.intersects(path.buffer(.49)): continue
            if max(map(abs,end))>123 or max(map(abs,start))>123: continue
            out.append(dict(building=uid,door=door.tolist(),start=start.tolist(),end=end.tolist(),road=list(section.coords),length=path.length))
    return sorted(out,key=lambda p:(p['length'],p['building']))


if __name__=='__main__':
    model=build(json.loads(CONFIG.read_bytes()))
    folder=ROOT/'apps/web/public/regions'/model['region']
    nodes,links,faces=graph(model)
    paths=routes(model,nodes,faces,folder)
    print(len(nodes),len(links),len(paths),paths[:1])
    target=CONFIG.parent/'generated'/'access.json'
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(encode(dict(modelSHA=hashlib.sha256(encode(model)).hexdigest(),nodes=nodes,links=links,paths=paths,trafficSide=model['trafficSide'])))
