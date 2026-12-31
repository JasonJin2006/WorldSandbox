"""Capture the Amsterdam Vite client at fixed cameras. Requires Chrome and Python Playwright."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
VIEWS = {
    'window': ([-24.8, 1.65, 4], [-28.2, 1.15, .55], 57),
    'oblique': ([-24.9, 1.65, 7], [-28.1, 1.03, .4], 58),
    'road': ([-18.6, 1.65, 5.3], [-28.2, .28, -.9], 60),
    'street': ([-21, 1.65, 29], [-20.92, 1.79, 28], 65),
    'canal': ([-101, 5.6, 85], [-79, 5, 48], 50),
    'aerial': ([-139, 146, 173], [-5, 7, 10], 42),
}
# Test-only camera access, no changes to the served files or production API.
HOOK = '''
window.testView = ([pos, target, fov]) => {
  camera.position.fromArray(pos); camera.fov = fov; camera.updateProjectionMatrix();
  controls.target.fromArray(target); controls.minDistance=.1; controls.update();
  resetPerf();
};
window.testPerf = () => [frameIntervals.length, quantile(frameIntervals,.5), quantile(frameIntervals,.95),quantile(gpuSamples,.5),renderer.info.render.calls,renderer.info.render.triangles];
window.testDistrict = () => amsRegion.districtMesh.geometry.attributes;
'''

def main_source(route):
    response = route.fetch()
    route.fulfill(response=response, body=response.text() + '\n' + HOOK)

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 850}, device_scale_factor=1)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if 'Shader Error' in m.text else None)
    page.route('**/src/main.ts*', main_source)
    page.route('**:2567/**', lambda r: r.fulfill(json=[],headers={'Access-Control-Allow-Origin': '*'}) if '/api/revisions' in r.request.url else r.abort())
    page.goto('http://localhost:5192/?region=nl-amsterdam&skipTitle=1')
    page.wait_for_function('window.testView && __wsApp.getState().triangles>80000 && document.querySelector("#debug")', timeout=20000)
    page.wait_for_timeout(800)
    page.keyboard.press('h')
    for key in sys.argv[2:] or VIEWS:
        if key == 'title':
            page.goto('http://localhost:5192/?region=nl-amsterdam')
            page.wait_for_function('window.testView && __wsApp.getState().triangles>80000')
        else:
            page.evaluate('testView', VIEWS[key])
        page.wait_for_function('testPerf()[0] > 6')
        if key == 'street': page.wait_for_timeout(1800)
        print(key, page.evaluate('testPerf()'),flush=True)
        page.screenshot(path=OUT / (key+'.png'))
    browser.close()
    assert not errors, errors
