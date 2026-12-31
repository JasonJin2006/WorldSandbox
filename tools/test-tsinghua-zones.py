"""Run against a local web dev server; disposable offline browser profile."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 960, 'height': 540})
    page.route_web_socket('**/*',lambda ws: None)
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(sys.argv[1]+'/') else route.abort())
    page.on('pageerror',lambda err: print('error',err))
    page.on('console',lambda msg: print(msg.text) if '预览' in msg.text else None)
    page.goto(sys.argv[1]+'/?skipTitle=1&region=cn-bj-tsinghua'+('&thuPreview=1' if len(sys.argv)>3 else ''),wait_until='domcontentloaded')
    if len(sys.argv)>3:
        page.locator('dialog input[type=file]').set_input_files(sys.argv[3],timeout=15000)
    page.wait_for_function('!!window.__wsApp')
    page.wait_for_timeout(5000)
    page.evaluate("__wsApp.travelToRegion('cn-bj-tsinghua')")
    for label,x,z in [('west',-122,-194),('east',688,10),('teach',483,-126),('life',159,-1052),('avenue',358,-309),('southeast',685,-268)]:
        page.evaluate('([x,z])=>{__wsApp.teleportLocal(x,z);__wsApp.firstPersonFacing(0,-1)}',[x,z])
        page.wait_for_timeout(1400)
        page.screenshot(path=out/(label+'.jpg'))
        print(label,page.evaluate('''()=>{const {playerRegionId,calls,triangles,frameIntervalP50Ms,frameIntervalP95Ms}=__wsApp.getState();return [playerRegionId,calls,triangles,frameIntervalP50Ms,frameIntervalP95Ms]}'''))
    for x,z in [(0,3),(2.5,3),(688,-59),(685,-324)]:
        page.evaluate('([x,z])=>{__wsApp.teleportLocal(x,z);__wsApp.firstPersonFacing(0,-1)}',[x,z])
        lat='__wsApp.getState().selfGeo.lat'
        start=page.evaluate(lat)
        page.keyboard.down('w'); page.wait_for_timeout(1900); page.keyboard.up('w')
        distance=(page.evaluate(lat)-start)*111100
        print('north metres',x,distance)
        if len(sys.argv)>3:
            assert distance>7 if x==0 else .1<distance<7.5
    for region in ['cn-hk-mongkok','cn-bj-tsinghua']:
        page.evaluate('r=>__wsApp.travelToRegion(r)',region)
        assert page.evaluate('__wsApp.getState().viewRegionId')==region
    browser.close()
