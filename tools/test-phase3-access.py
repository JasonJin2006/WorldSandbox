"""Drive the production client against isolated storage, never the player's server."""
import base64, json, math, os, runpy, secrets, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT/'tools/world-production'
ACCESS = TOOLS/'generated/access.json'


def bake():
    for name in ('street','access'):
        subprocess.run([sys.executable,str(TOOLS/f'{name}.py')],cwd=ROOT,check=True)


def checks(page,check):
    data = json.loads(ACCESS.read_bytes())
    assert data['paths'] and data['links']
    from shapely import Point, Polygon, union_all
    model=json.loads((TOOLS/'generated'/(data['modelSHA']+'.json')).read_bytes())
    sidewalks=union_all([Polygon(shell,holes) for s in model['surfaces'].values()
                         if s['kind']=='voetpad' and s['level']==0 for shell,*holes in s['polygons']])
    assert all(data['nodes'][a]['level']==data['nodes'][b]['level'] for a,b,_ in data['links'])
    for route in data['paths']:
        x,z = route['start']; u,v = route['end']
        page.evaluate('''([x,z,u,v])=>{const app=window.__wsApp;app.teleportLocal(x,z);
          const y=app.getGeoPos().y+1.65;app.setCamera([x,y,z],[u,y,v],65)}''',[x,z,u,v])
        page.wait_for_timeout(500)
        page.keyboard.down('w')
        try:
            page.wait_for_function('''([u,v])=>{const p=window.__wsApp.getGeoPos();
              return Math.hypot(p.x-u,p.z-v)<.55}''',arg=[u,v],timeout=5500)
        finally:
            page.keyboard.up('w')
        p=page.evaluate('window.__wsApp.getGeoPos()')
        assert sidewalks.contains(Point(p['x'],p['z'])),p
        check('cross_'+route['building'],math.hypot(p['x']-u,p['z']-v)<.9, str(p))
    uid=data['paths'][0]['building']
    req=page.request
    base=page.url.split('/?')[0]+'/api/revisions'
    assert page.evaluate('id=>window.__wsApp.selectBuildingById(id)',uid)
    with page.expect_download(timeout=12000) as download:
        page.evaluate("document.getElementById('btnDevExport').click()")
    model=Path(download.value.path()).read_bytes()
    assert model[:4]==b'glTF'
    for kind in ('parameter','glb'):
        body=dict(regionId='nl-amsterdam',buildingId=uid,author='Test',heightScale=108,roofColor='#af5040',note='Replay')
        if kind=='glb': body.update(glbBase64=base64.b64encode(model).decode(),heightScale=100)
        res=req.post(base+'/glb',data=body)
        assert res.ok,res.text()
        rec=res.json(); rid=rec['revisionId']
        assert all(item['ok'] for item in rec['checks']),rec['checks']
        def action(name):
            r=req.post(f'{base}/{rid}/{name}',headers={'X-Admin-Token':os.environ['WS_ADMIN_TOKEN']})
            assert r.ok,r.text()
        action('merge')
        def published():
            page.wait_for_function('([id,r,mesh])=>window.__wsApp?.getActiveRevision(id,mesh)===r',arg=[uid,rid,kind=='glb'],timeout=15000)
        published()
        store=Path(os.environ['WS_DATA_DIR'])/'revisions.json'
        original=store.read_bytes(); paths=ACCESS.read_bytes()
        pointer=ACCESS.parent/'current-seams.txt'
        archived=ACCESS.parent/pointer.read_text(encoding='ascii')
        bake()
        assert paths==ACCESS.read_bytes() and store.read_bytes()==original
        latest=ACCESS.parent/pointer.read_text(encoding='ascii')
        result=subprocess.run([sys.executable,'-I',str(TOOLS/'check_domains.py'),str(archived),str(latest),str(store),'nl-amsterdam'],capture_output=True,check=True)
        assert any(r['revision']==rid and r['action']=='unchanged-seams' for r in json.loads(result.stdout))
        if kind=='glb':
            assert (store.parent/'uploads'/rec['payload']['glbFile']).read_bytes()==model
        # Re-fetch the newly baked assets on reload, not the pre-bake Vite copy.
        def serve(route):
            name=route.request.url.rsplit('/',1)[1]
            route.fulfill(path=str(ROOT/'apps/web/public/regions/nl-amsterdam'/name))
        for name in ('street.json','foundations.bin'):
            page.route('**/regions/nl-amsterdam/'+name,serve)
        page.reload(wait_until='domcontentloaded')
        published()
        action('revert')
        page.wait_for_function('id=>window.__wsApp.getActiveRevision(id)===null',arg=uid)
        check(f'merged_{kind}_revision_survives_rebake_reload_revert',True,uid)


if __name__=='__main__':
    subprocess.run([sys.executable,str(TOOLS/'produce.py')],check=True)
    bake()
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WS_DATA_DIR=tmp,WS_DB_PATH=str(Path(tmp)/'test.sqlite'),WS_ADMIN_TOKEN=secrets.token_hex(16))
        runpy.run_path(str(ROOT/'tools/test-phase2-tiles.py'))['main'](checks,'phase3-access-tests.json')
