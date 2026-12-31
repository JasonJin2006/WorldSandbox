"""Fetch a separate 200 m Dutch sample. Leave existing source snapshots alone."""
from pathlib import Path
import sys
sys.path.insert(0,'.deps')
import requests
from urllib.parse import urljoin,urlparse
x,y=map(int,sys.argv[1:3])
folder=Path(__file__).resolve().parent/f'raw-{x}-{y}'
folder.mkdir(exist_ok=False)
def bbox(r):return f'{x-r},{y-r},{x+r},{y+r}'
def page(name,url,params=None):
 r=requests.get(url,params=params,timeout=60)
 r.raise_for_status()
 d=r.json()
 (folder/(name+'.json')).write_bytes(r.content)
 print(name,len(d['features']))
 return next((urljoin(r.url,l['href']) for l in d['links'] if l['rel']=='next'),None)
url=page('bag0','https://api.3dbag.nl/collections/pand/items',dict(bbox=bbox(100),limit=100))
i=1
while url:
 if urlparse(url).hostname not in {'api.3dbag.nl','archive.3dbag.nl'} or i>30:raise RuntimeError(url)
 url=page('bag'+str(i),url);i+=1
crs='http://www.opengis.net/def/crs/EPSG/0/28992'
for k in 'wegdeel waterdeel begroeidterreindeel ondersteunendwegdeel vegetatieobject_punt overbruggingsdeel'.split():
 url=page(k,f'https://api.pdok.nl/lv/bgt/ogc/v1/collections/{k}/items',
          {'bbox':bbox(145),'bbox-crs':crs,'crs':crs,'limit':1000,'f':'json'})
 if url:raise RuntimeError('BGT exceeds one page. Choose a smaller-density sample.')
(folder/'origin.txt').write_text(f'{x} {y}')


