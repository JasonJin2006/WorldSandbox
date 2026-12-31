"""Run against a local web dev server; disposable offline browser profile."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 960, 'height': 540})
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(sys.argv[1]+'/') else route.abort())
    page.goto(sys.argv[1]+'/?skipTitle=1&region=cn-bj-tsinghua', wait_until='domcontentloaded')
    page.wait_for_function('!!window.__wsApp')
    page.wait_for_timeout(2500)
    page.evaluate("__wsApp.travelToRegion('cn-bj-tsinghua')")
    for label,x,z in [('gate',0,13), ('hall',-1.7,-230), ('school',52,-101)]:
        page.evaluate('([x,z])=>{__wsApp.teleportLocal(x,z);__wsApp.firstPersonFacing(0,-1)}',[x,z])
        page.wait_for_timeout(1400)
        page.screenshot(path=out/(label+'.jpg'))
        print(label,page.evaluate('''()=>{const {playerRegionId,calls,triangles,frameIntervalP50Ms,frameIntervalP95Ms}=__wsApp.getState();return [playerRegionId,calls,triangles,frameIntervalP50Ms,frameIntervalP95Ms]}'''))
    for x in [0,2.5]:
        page.evaluate('x=>{__wsApp.teleportLocal(x,3);__wsApp.firstPersonFacing(0,-1)}',x)
        lat='__wsApp.getState().selfGeo.lat'
        start=page.evaluate(lat)
        page.keyboard.down('w'); page.wait_for_timeout(1900); page.keyboard.up('w')
        print('north metres',x,(page.evaluate(lat)-start)*111100)
    for region in ['cn-hk-mongkok','cn-bj-tsinghua']:
        page.evaluate('r=>__wsApp.travelToRegion(r)',region)
        assert page.evaluate('__wsApp.getState().viewRegionId')==region
    browser.close()
