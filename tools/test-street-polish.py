"""Capture the street-level geometry of the two production regions."""
from pathlib import Path
import os, tempfile, runpy
ROOT=Path(__file__).resolve().parents[1]

def capture(page):
    label='after'
    page.evaluate("window.__wsApp.travelToRegion('cn-hk-mongkok')")
    page.evaluate('window.__wsApp.setCamera([340,1.15,-155],[332,1.4,-149],58)')
    page.wait_for_timeout(850)
    page.screenshot(path=str(ROOT/f'docs/runs/hk-base-{label}.png'))
    page.evaluate("window.__wsApp.travelToRegion('nl-amsterdam')")
    page.wait_for_timeout(1200)
    page.evaluate("""()=>{const a=window.__wsApp; const v=a.getPlayerState().sampleColliders.find(v=>v.halfW>.7);
        if(!v) throw Error('no microcar');
        const y=a.surfaceAt(v.x,v.z,'walk').y;
        a.setCamera([v.x+3.1,y+1.45,v.z+3.5],[v.x,y+.78,v.z+.5],42)}""")
    page.wait_for_timeout(140)
    page.screenshot(path=str(ROOT/f'docs/runs/ams-car-{label}.png'))

if __name__=='__main__':
    import subprocess
    from playwright.sync_api import sync_playwright
    suite=runpy.run_path(str(ROOT/'tools/test-phase2-tiles.py'))
    with tempfile.TemporaryDirectory() as d:
        env=dict(os.environ,WS_DATA_DIR=d,WS_DB_PATH=str(Path(d)/'test.sqlite'),PORT=str(suite['PORT']),NODE_ENV='production')
        srv=subprocess.Popen(['node','apps/server/dist/index.js'],env=env,cwd=ROOT,stdout=subprocess.DEVNULL)
        try:
            assert suite['wait_health']() and srv.poll() is None
            with sync_playwright() as pw:
                browser=pw.chromium.launch(channel='msedge',args=['--enable-webgl','--ignore-gpu-blocklist'])
                page=browser.new_page(viewport={'width':1280,'height':760})
                page.on('pageerror',lambda e:print('PAGE',e,e.stack[:420]))
                page.goto(suite['BASE_URL']+'/?skipTitle=1&region=cn-hk-mongkok',wait_until='domcontentloaded')
                page.wait_for_function('window.__wsApp?.getState().netConnected',timeout=16000)
                capture(page)
                browser.close()
        finally:
            srv.terminate();srv.wait(timeout=5)
