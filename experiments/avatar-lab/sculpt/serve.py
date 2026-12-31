import sys
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
root=Path(__file__).resolve().parent
three=root.parents[2]/'apps/web/node_modules/three/build'
port=int(sys.argv[1]) if len(sys.argv)>1 else 5265
files={'/':root/('styles.html' if port==5266 else 'index.html'),'/editor.js':root/'editor.js','/styles.js':root/'styles.js'}
for p in [three/'three.module.js',three/'three.core.js',*(root/'data').glob('*'),*(root/'wardrobe').rglob('*_diffuse.png'),*(root.parent/'preset-comparison/system-cc0').rglob('*.png')]:
    files['/'+p.name]=p
class Handler(SimpleHTTPRequestHandler):
    extensions_map={'.js':'text/javascript','.bin':'application/octet-stream'}
    def translate_path(self,path):return str(files.get(path.split('?')[0],root/'not-found'))
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
