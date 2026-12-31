"""Production first-person tests: no input bypass during each walk."""
from pathlib import Path
import os,json,tempfile,runpy,math
ROOT=Path(__file__).resolve().parents[1]
PACK=ROOT/'apps/web/public/regions/cn-hk-mongkok'

def test(page,check):
    errors=[]
    page.on('console',lambda msg: errors.append(msg.text[:500]) if 'Shader Error' in msg.text else None)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.evaluate("window.__wsApp.travelToRegion('cn-hk-mongkok')")
    page.wait_for_function('window.__wsApp.hkTiles().visible===30',timeout=20000)
    check('hk_far_tiles',page.evaluate('window.__wsApp.hkTiles().lodCounts.low===30'))
    far_id=page.evaluate('window.__wsApp.hkPick(20,45)')
    print('far probe',far_id)
    paving=json.loads((PACK/'paving.json').read_bytes())
    spots=page.evaluate('spots=>spots.map(([x,z])=>window.__wsApp.hkSample(x,z))',list(paving['spots'].values()))
    check('hk_landings',all(not s['blocked'] and abs(s['height']-.145)<.001 for s in spots),str(spots))
    def walk(name,start,end):
        x,z=start; u,w=end
        page.evaluate('''([x,z,dx,dz])=>{const a=window.__wsApp; a.teleportLocal(x,z);a.firstPersonFacing(dx,dz)}''',[x,z,u-x,w-z])
        page.wait_for_function('window.__wsApp.hkTiles().lodCounts.high>0 && window.__wsApp.hkTiles().fetching===0',timeout=20000)
        page.wait_for_timeout(450)
        page.screenshot(path=str(ROOT/f'docs/runs/hk-{name}.png'))
        page.keyboard.down('w')
        try:
            reached=page.evaluate('''([x,z])=>new Promise(resolve=>{
                const begin=performance.now(), samples=[];
                function tick(){const a=window.__wsApp,p=a.getGeoPos(),m=a.avatarMetrics();
                  samples.push([p.x,p.y,p.z,a.hkSample(p.x,p.z).height,m.viewMode]);
                  if(Math.hypot(x-p.x,z-p.z)<.4||performance.now()-begin>8500)resolve(samples);
                  else requestAnimationFrame(tick);
                }tick()})''',[u,w])
        finally:page.keyboard.up('w')
        a,y,b,*_=reached[-1]
        detail=dict(end=[a,b],frames=len(reached),minY=min(p[1] for p in reached),maxY=max(p[1] for p in reached))
        check('hk_'+name,math.hypot(a-u,b-w)<.45 and all(abs(p[1]-p[3])<.002 and p[4]=='first' for p in reached),str(detail))
    walk('sidewalk',[131.614,-4.242],[108.348,-23.434])
    walk('crossing',[-32.63,109.71],[-26.5,102.55])
    uid,x,z,nx,nz,n=next(s for s in paving['steps'] if abs(s[1]-21.164)<.001)
    walk('steps',[x+nx*2.6,z+nz*2.6],[x+nx*.36,z+nz*.36])
    pos=page.evaluate('window.__wsApp.getGeoPos()')
    check('hk_pick_stable',far_id==uid and page.evaluate('window.__wsApp.hkPick(20,45)')==uid,str(far_id))
    check('hk_climb',pos['y']>.35,str(pos))
    check('hk_wall',page.evaluate('([x,z])=>window.__wsApp.hkSample(x,z).blocked',[x,z]),uid)
    page.evaluate('window.__wsApp.setCamera([25,2.1,49],[21,2.1,46],61)')
    page.wait_for_timeout(450)
    page.screenshot(path=str(ROOT/'docs/runs/hk-shop.png'))
    page.evaluate('window.__wsApp.setCamera([72,190,170],[0,0,60],51)')
    page.wait_for_function('window.__wsApp.hkTiles().lodCounts.high===0',timeout=20000)
    page.wait_for_timeout(600)
    page.screenshot(path=str(ROOT/'docs/runs/hk-overview.png'))
    perf=page.evaluate('''async()=>{const a=window.__wsApp;const t=[];let prev=await new Promise(requestAnimationFrame);
      for(let i=0;i<100;i++){const now=await new Promise(requestAnimationFrame);t.push(now-prev);prev=now}
      t.sort((a,b)=>a-b); const s=a.getState();return {calls:s.calls,triangles:s.triangles,p50:t[49],p95:t[94],p99:t[98],tiles:s.tiles.estimatedMemoryBytes}}''')
    print('HK perf',perf)
    (ROOT/'docs/runs/hk-streets-perf.json').write_text(json.dumps(perf,indent=2))
    page.evaluate("window.__wsApp.travelToRegion('nl-amsterdam')")
    check('hk_evicted',page.evaluate('window.__wsApp.hkTiles().visible===0 && window.__wsApp.hkTiles().memoryBytes<7000000'))
    check('hk_no_errors',not errors,str(errors))

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WS_DATA_DIR=tmp,WS_DB_PATH=str(Path(tmp)/'test.sqlite'))
        runpy.run_path(str(ROOT/'tools/test-phase2-tiles.py'))['main'](test,'hk-streets-tests.json')
