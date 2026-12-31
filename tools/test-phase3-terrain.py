"""Run the existing production tile tests plus AHN checks without touching phase 2 evidence."""
import os
from pathlib import Path
import runpy
import struct
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def terrain_checks(page, check):
    page.evaluate('window.__wsApp.setCamera([-21,1.65,29],[-20.92,1.79,28],65)')
    def wait(stride):
        page.wait_for_function('s => { const t=window.__wsApp.getState().terrain; return t.count===4 && t.stride===s }',arg=stride)
    wait(1)
    deck, water, canal = page.evaluate("""() => [window.__wsApp.surfaceAt(-91,59,'walk'),
        window.__wsApp.surfaceAt(-91,59,'water'),window.__wsApp.surfaceAt(-91,75,'walk')]""")
    check('bridge_water_layers',deck and deck['kind']=='deck' and water and deck['y']>water['y'] and canal is None,str([deck,water,canal]))
    page.evaluate("""() => {window.__wsApp.teleportLocal(-21,2);
        window.__wsApp.setCamera([-21,1.65,2],[-21,1.65,1],65)}""")
    page.keyboard.down('w')
    try:
        page.wait_for_function('window.__wsApp.getGeoPos().z < -1',timeout=4000)
    finally:
        page.keyboard.up('w')
    pos = page.evaluate('window.__wsApp.getGeoPos()')
    surface = page.evaluate("p=>window.__wsApp.surfaceAt(p.x,p.z,'walk')",pos)
    check('live_walk_across_z_seam',pos['z'] < -1 and abs(pos['y']-surface['y'])<.0001 and abs(pos['y'])>.001,str(pos))
    folder = ROOT / 'apps/web/public/regions/nl-amsterdam/ahn'
    probes = []
    for x in range(2):
        for z in range(2):
            grid = struct.unpack('<66049h',(folder/f'1-{x}-{z}.bin').read_bytes())
            for j in range(0,256,8):
                for i in range(0,256,8):
                    h = grid[j*257+i]
                    probes.append([x*128+i/2-128,z*128+j/2-128,None if h==-32768 else h/1000])
    values = page.evaluate('points=>points.map(([x,z])=>window.__wsApp.sampleTerrain(x,z))',probes)
    check('ahn_real_grid_and_missing', values==[p[2] for p in probes] and None in values, f'{len(values)} samples')
    page.keyboard.press('F3')
    page.click('#btnTileBounds')
    page.evaluate('window.__wsApp.setCamera([-109,116,101],[0,0,0],55)')
    page.wait_for_timeout(450)
    page.screenshot(path=str(ROOT/'docs/runs/phase3-ahn-debug.png'))
    page.click('#btnTileBounds')
    page.keyboard.press('F3')
    page.evaluate('window.__wsApp.setCamera([-139,146,173],[-5,7,10],42)')
    wait(4)
    check('ahn_coarse_lod',page.evaluate('window.__wsApp.getState().terrain.bytes')==33800)
    page.evaluate("window.__wsApp.travelToRegion('cn-hk-mongkok')")
    page.wait_for_function('window.__wsApp.getState().terrain.count===0')
    check('ahn_release',page.evaluate('window.__wsApp.getState().terrain.bytes')==0)
    page.evaluate("window.__wsApp.travelToRegion('nl-amsterdam')")
    page.wait_for_function('window.__wsApp.getState().terrain.count===4')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WS_DATA_DIR=tmp, WS_DB_PATH=str(Path(tmp)/'test.sqlite'))
        suite = runpy.run_path(str(ROOT/'tools/test-phase2-tiles.py'))
        suite['main'](terrain_checks, 'phase3-terrain-tests.json')
