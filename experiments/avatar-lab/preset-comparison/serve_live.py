from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
root=Path(__file__).resolve().parent
three=root.parents[2]/'apps/web/node_modules/three'
files={'/':root/'live.html'}
for name in ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js']:
    files['/'+name]=three/name
for path in [*(root/'live').glob('*.glb'),*(root/'system-cc0').rglob('*.png')]:
    files['/'+path.name]=path
class Handler(SimpleHTTPRequestHandler):
    extensions_map={'.js':'text/javascript','.glb':'model/gltf-binary'}
    def translate_path(self,path):return str(files.get(path.split('?')[0],root/'not-found'))
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',5257),Handler).serve_forever()
