"""Measure rendered avatar and eye level after travel, not just configuration."""
from pathlib import Path
import os, tempfile, runpy
ROOT=Path(__file__).resolve().parents[1]

def check_scale(page,check):
    page.evaluate("window.__wsApp.travelToRegion('cn-hk-mongkok')")
    page.wait_for_function('window.__wsApp.avatarMetrics().height>0')
    for mode in ('third','first'):
        for _ in range(3):
            if page.evaluate('window.__wsApp.avatarMetrics().viewMode')==mode: break
            page.keyboard.press('v')
        page.wait_for_timeout(700)
        m=page.evaluate('window.__wsApp.avatarMetrics()')
        check('mongkok_'+mode,m['viewMode']==mode and .89<m['scale']<1.11 and 1.48<m['height']<2.03 and (mode!='first' or abs(m['cameraAboveFeet']-1.65*m['scale'])<.02),str(m))
        page.screenshot(path=str(ROOT/f'docs/runs/mongkok-{mode}.png'))

if __name__=='__main__':
    import subprocess,json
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
                def check(name,ok,info):
                    print(name,ok,info)
                    assert ok,info
                check_scale(page,check)
                browser.close()
        finally:
            srv.terminate();srv.wait(timeout=5)
