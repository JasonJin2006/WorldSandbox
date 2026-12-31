"""Serve the pinned, locally processed package only to the production test browser."""
from pathlib import Path
import json,os,runpy,subprocess,sys,tempfile
ROOT=Path(__file__).resolve().parents[1]
PACK=ROOT/'tools/world-production/generated/shibuya'

def mount(page):
    for name in ('mesh.bin','manifest.json','street.json','foundations.bin','facades.json','facades.bin'):
        page.route('**/local-evaluation/shibuya/'+name,lambda r:r.fulfill(path=str(PACK/r.request.url.split('/')[-1])))

def test(page,check):
    mount(page)
    page.goto(page.url+'&plateau=1',wait_until='domcontentloaded')
    page.wait_for_function('window.__wsApp?.getState().netConnected')
    page.evaluate('window.__wsApp.browseShibuya()')
    page.evaluate('window.__wsApp.setCamera([-72,88,96],[0,13,0],52)')
    page.wait_for_function('window.__wsApp.plateauInfo()!==null',timeout=18000)
    page.wait_for_timeout(1700)
    info=page.evaluate('window.__wsApp.plateauInfo()')
    check('plateau_lod2',info['count']==30 and info['triangles']==5310,str(info))
    check('plateau_pick',info['picked']==info['count'],str(info))
    check('mixed_outline_and_plateau',sum(info['grades'].values())>0,str(info))
    page.screenshot(path=str(ROOT/'docs/runs/phase3-shibuya-terrain.png'))
    page.evaluate('window.__wsApp.setCamera([69,10,-69],[87,14,-74],65)')
    page.wait_for_function('window.__wsApp.facadeStats().near')
    stats=page.evaluate('window.__wsApp.facadeStats()')
    check('tokyo_facade_batch',stats['count']==7 and stats['doors']==5 and stats['windows']>0,str(stats))
    import struct
    raw=(PACK/'facades.bin').read_bytes()
    probes=[]
    for item in json.loads((PACK/'facades.json').read_bytes())['items']:
        # Pick the largest roof triangle, not a bounding box centre in a courtyard.
        roof=[]
        for face in range(item['first'],item['bodyEnd']):
            xyz=struct.unpack_from('<18f',raw,face*72)
            x,y,z=xyz[0::6],xyz[1::6],xyz[2::6]
            if min(y)<item['height']+item['base']-.001:continue
            area=abs((x[1]-x[0])*(z[2]-z[0])-(x[2]-x[0])*(z[1]-z[0]))
            roof.append((area,sum(x)/3,sum(z)/3))
        _,x,z=max(roof)
        probes.append([x,z,item['id']])
    def picked():
        return page.evaluate('points=>points.every(([x,z,id])=>window.__wsApp.pickGeneratedAt(x,z)===id)',probes)
    check('facade_near_pick',picked())
    page.screenshot(path=str(ROOT/'docs/runs/phase3-shibuya-facades.png'))
    page.evaluate('window.__wsApp.setCamera([0,310,210],[0,0,0],50)')
    page.wait_for_function('!window.__wsApp.facadeStats().near')
    check('facade_far_pick',picked())
    check('tokyo_facade_lod',page.evaluate('!window.__wsApp.facadeStats().near'))
    street=json.loads((PACK/'street.json').read_bytes())
    route=street['walk']
    page.evaluate("window.__wsApp.travelToRegion('global-whitebox')")
    page.wait_for_function('window.__wsApp.plateauInfo()!==null',timeout=18000)
    page.evaluate("""([[x,z],[u,v]])=>{const app=window.__wsApp;app.teleportLocal(x,z);
        const y=app.getGeoPos().y;app.setCamera([x,y+2,z],[u,y+3,v],67)}""",route['points'])
    page.wait_for_timeout(900)
    page.screenshot(path=str(ROOT/'docs/runs/phase3-shibuya-slope.png'))
    page.evaluate("""([[x,z],[u,v]])=>{const app=window.__wsApp;
        const y=app.getGeoPos().y;app.setCamera([x-5,y+6,z],[u,y+2,v],58)}""",route['points'])
    road=page.evaluate("""([[x,z],[u,v]])=>Array.from({length:49},(_,i)=>window.__wsApp.plateauRoadAt(x+(u-x)*i/48,z+(v-z)*i/48))""",route['points'])
    assert None not in road,road
    check('shibuya_rendered_road_continuity',max(abs(a-b) for a,b in zip(road,road[1:]))<.1,str([road[0],road[-1]]))
    before=page.evaluate('window.__wsApp.getGeoPos()')
    page.keyboard.down('w')
    try:
        page.wait_for_function('([x,z])=>{const p=window.__wsApp.getGeoPos();return Math.hypot(p.x-x,p.z-z)<.35}',arg=route['points'][1],timeout=15000)
    finally:
        page.keyboard.up('w')
    after=page.evaluate('window.__wsApp.getGeoPos()')
    rise=after['y']-before['y']
    check('shibuya_24m_walk',abs(rise-route['rise'])<.12 and rise>1.5,str([before,after,rise]))
    # Use a second independent profile and the same invitation flow as a real guest.
    page.evaluate("window.__wsApp.teleportLocal(90,-100)")
    page.wait_for_timeout(500)
    invite=page.evaluate("async()=>{await window.__wsApp.copyInviteLink();return window.__wsApp.getState().shareUrl}")
    assert '?invite=' in invite
    ctx=page.context.browser.new_context(viewport={'width':1280,'height':760})
    guest=ctx.new_page()
    mount(guest)
    guest.goto(invite+'&plateau=1&skipTitle=1',wait_until='domcontentloaded')
    def ready(tab):
        tab.wait_for_function('window.__wsApp?.getState().netConnected && window.__wsApp.plateauInfo()!==null', timeout=25000)
    ready(guest)
    guest.evaluate('window.__wsApp.teleportLocal(95,-100)')
    def mutual():
        for tab in (guest,page):
            tab.wait_for_function('window.__wsApp.getGeoPos().y>4 && window.__wsApp.getState().remoteVisibleCount===1',timeout=18000)
        for viewer,other in [(guest,page),(page,guest)]:
            pos=other.evaluate('window.__wsApp.getGeoPos()')
            assert pos['y']>4,pos
            viewer.wait_for_function('p=>window.__wsApp.remoteFeet().some(([x,y,z])=>Math.hypot(x-p.x,y-p.y,z-p.z)<.03)',arg=pos,timeout=15000)
    mutual()
    check('shibuya_invite_feet',True)
    original=page.evaluate('window.__wsApp.getState().selfPlayerId')
    page.reload(wait_until='domcontentloaded')
    ready(page)
    mutual()
    restored=page.evaluate('window.__wsApp.getGeoPos()')
    check('shibuya_reload_feet',original==page.evaluate('window.__wsApp.getState().selfPlayerId') and abs(restored['x']-90)<.03 and abs(restored['z']+100)<.03,str(restored))
    ctx.close()
    page.evaluate("window.__wsApp.travelToRegion('nl-amsterdam')")
    check('plateau_disposed',page.evaluate('window.__wsApp.plateauInfo()===null'))

if __name__=='__main__':
    subprocess.run([sys.executable,'-I',str(ROOT/'tools/world-production/plateau.py')],check=True)
    subprocess.run([sys.executable,'-I',str(ROOT/'tools/world-production/shibuya_ground.py')],check=True)
    subprocess.run([sys.executable,'-I',str(ROOT/'tools/world-production/facades.py')],check=True)
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WS_DATA_DIR=tmp,WS_DB_PATH=str(Path(tmp)/'test.sqlite'))
        runpy.run_path(str(ROOT/'tools/test-phase2-tiles.py'))['main'](test,'phase3-shibuya-ground-tests.json')
