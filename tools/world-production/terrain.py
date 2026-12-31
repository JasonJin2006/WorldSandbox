"""Bake AHN area-pixel centres into overlapping, signed millimetre grids."""
import hashlib, json, site, sys, struct
from pathlib import Path
sys.path.append(site.getusersitepackages())
from PIL import Image
from pyproj import Transformer

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'apps/web/public/regions/nl-amsterdam/ahn'
URL = ('https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=1.0.0&request=GetCoverage'
       '&coverage=dtm_05m&crs=EPSG:28992&bbox=120971.75,486971.75,121228.25,487228.25'
       '&width=513&height=513&format=GEOTIFF')
SHA = '8bb543b914d9ea0a7a32b63a3e72f0eefaab19ecac7034bc7b17bcc0fc95fc01'
NODATA = -32768


def bake():
    src = HERE / 'ahn-raw/dtm.tif'
    if hashlib.sha256(src.read_bytes()).hexdigest() != SHA:
        raise ValueError('AHN snapshot changed; review georeferencing before updating')
    with Image.open(src) as im:
        tags = im.tag_v2
        assert im.mode == 'F' and im.size == (513,513)
        assert tags[33550] == (.5,.5,0) and tags[33922] == (0,0,0,120971.75,487228.25,0)
        assert 28992 in tags[34735]
        missing = float(tags[42113])
        raw = [NODATA if h == missing else round(h*1000) for h in im.get_flattened_data()]
    valid = [v for v in raw if v != NODATA]
    assert min(valid) > NODATA and max(valid) <= 32767
    OUT.mkdir(parents=True, exist_ok=True)
    tiles = {}
    for stride in (1,4):
        for z in range(2):
            for x in range(2):
                samples = [raw[(256*z+j)*513+256*x+i] for j in range(0,257,stride)
                           for i in range(0,257,stride)]
                data = struct.pack(f'<{len(samples)}h',*samples)
                name = f'{stride}-{x}-{z}.bin'
                (OUT/name).write_bytes(data)
                tiles[name] = hashlib.sha256(data).hexdigest()
    project = Transformer.from_crs(28992,4326,always_xy=True)
    anchors = [project.transform(x,y) for x,y in [(121100,487100),(121200,487100),(121100,487000)]]
    info = dict(source=URL, sha256=SHA, credit='PDOK / Rijkswaterstaat AHN DTM CC0',
                crs=28992, vertical='NAP', origin=[121100,487100], wgs84=anchors,
                valid=len(valid), missing=len(raw)-len(valid), rangeMM=[min(valid),max(valid)],
                nodata=NODATA, tiles=tiles)
    (OUT/'manifest.json').write_text(json.dumps(info,indent=2),encoding='utf8')
    print(info['valid'],info['missing'],info['rangeMM'])
    for stride in (1,4):
        n = 256//stride+1
        def read(x,z):
            return struct.unpack(f'<{n*n}h',(OUT/f'{stride}-{x}-{z}.bin').read_bytes())
        for k in range(2):
            assert read(0,k)[n-1::n] == read(1,k)[::n]
            assert read(k,0)[-n:] == read(k,1)[:n]
    print('All shared edges match')


if __name__ == '__main__':
    bake()
