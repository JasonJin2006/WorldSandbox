"""Local, read-only experiment. No package installation or production server needed."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[1] / 'apps/web'
THREE = WEB / 'node_modules/three'
files = {'/': HERE/'index.html'}
for name in ['index.html','lab.js','shape.js','warp.mjs','results.json','style.css']:
    files['/'+name] = HERE/name
for name in ['man_casual','woman_casual','man_suit','man_casual2','woman_formal','woman_suit','mixamo_anims']:
    files['/'+name+'.glb'] = WEB/'public/models/humans'/(name+'.glb')
for name in ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js',
             'examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js']:
    files['/'+name] = THREE/name

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {'.mjs':'text/javascript','.js':'text/javascript','.glb':'model/gltf-binary'}
    def translate_path(self, path):
        return str(files.get(path.split('?')[0], HERE/'not-found'))

if __name__ == '__main__':
    print('http://127.0.0.1:5248/', flush=True)
    ThreadingHTTPServer(('127.0.0.1',5248),Handler).serve_forever()
