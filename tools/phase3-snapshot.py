"""One production build outside dist, immutable during each suite; isolated reports."""
import sys,subprocess,tempfile,os,shutil,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
TESTS={'hk':'test-hk-streets.py','scale':'test-mongkok-scale.py','feet':'test-real-browsers.py','terrain':'test-phase3-terrain.py','access':'test-phase3-access.py','tokyo':'test-phase3-plateau.py','bench':'bench-phase2.py'}
with tempfile.TemporaryDirectory(prefix='ws-phase3-') as tmp:
    web=Path(tmp)/'web'
    env=dict(os.environ,WS_STATIC_WEB_DIR=str(web),WS_PHASE3_TEST='1',PYTHONUTF8='1')
    def run(*args):
        subprocess.run(args,env=env,cwd=ROOT,check=True)
    pnpm=shutil.which('pnpm.cmd') or shutil.which('pnpm')
    run(pnpm,'--filter','@worldsandbox/world-schema','build')
    run(pnpm,'--filter','@worldsandbox/server','build')
    run(pnpm,'--filter','@worldsandbox/web','exec','tsc','--noEmit')
    run(pnpm,'--filter','@worldsandbox/web','exec','vite','build','--outDir',str(web))
    for suite in sys.argv[1:] or TESTS:
        options=['--out','docs/runs/phase3-isolated','--label','isolated','--extended'] if suite=='bench' else []
        run(sys.executable,str(ROOT/'tools'/TESTS[suite]),*options)
        if suite=='feet':
            result=json.loads((ROOT/'docs/runs/phase3-feet.json').read_bytes())
            print('Cold',result['metrics']['frameIntervalP95Ms'],'steady',result['steady']['p95'])
