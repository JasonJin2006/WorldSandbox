import sys
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
root=Path(__file__).resolve().parent
three=root.parents[2]/'apps/web/node_modules/three/build'
files={'/':root/'index.html','/mesh.json':root/'mesh.json','/extra.json':root/'extra.json'}
for name in ['three.module.js','three.core.js']:files['/'+name]=three/name
class Handler(SimpleHTTPRequestHandler):
    extensions_map={'.js':'text/javascript','.bin':'application/octet-stream'}
    def translate_path(self,path):return str(files.get(path.split('?')[0],root/'not-found'))
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',5268),Handler).serve_forever()
