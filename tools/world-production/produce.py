"""Read-only Dutch snapshot adapter. Outputs are offline, never player revisions."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = Path(__file__).with_name('amsterdam.json')


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def load_source(folder, source):
    payload = (folder / source['file']).read_bytes()
    if hashlib.sha256(payload).hexdigest() != source['sha256']:
        raise ValueError('Snapshot mismatch: ' + source['file'])
    return json.loads(payload)


def build(config):
    manifest = json.loads((ROOT / config['manifest']).read_bytes())
    if manifest['crs'] != 'EPSG:7415':
        raise ValueError('Expected RD New + NAP')
    east, north = manifest['origin']
    buildings, surfaces = {}, {}
    expected = {b['id']: b for b in manifest['buildings']}
    for source in manifest['sources']:
        page = load_source(ROOT / config['raw'], source)
        layer = Path(source['file']).stem
        if layer.startswith('bag'):
            meta = page['metadata']
            if not meta['metadata']['referenceSystem'].endswith('/EPSG/0/7415'):
                raise ValueError('Unexpected CityJSON CRS')
            transform = meta['transform']
            sx, sy, _ = transform['scale']
            tx, ty, _ = transform['translate']
            for feature in page['features']:
                uid = feature['id']
                objects = feature['CityObjects']
                parent = objects[uid]
                base = parent['attributes']['b3_h_maaiveld']
                parts = sorted(k for k, v in objects.items() if v['type'] == 'BuildingPart')
                if (uid in buildings or parts != sorted(expected[uid]['parts'])
                        or round(base, 3) != expected[uid]['base']):
                    raise ValueError('Building identity/base conflict: ' + uid)
                points = [[round(x*sx+tx-east, 4), round(north-y*sy-ty, 4)]
                          for x, y, _ in feature['vertices']]
                polygons = []
                for geom in parent['geometry']:
                    if geom['type'] != 'MultiSurface' or str(geom['lod']) not in ('0', '0.0'):
                        raise ValueError('Unsupported footprint: ' + uid)
                    for face in geom['boundaries']:
                        polygons.append([[points[i] for i in ring] for ring in face])
                if not polygons:
                    raise ValueError('Missing footprint: ' + uid)
                buildings[uid] = dict(parts=parts, baseNAP=base, polygons=polygons,
                                      source=source['file'], grade='A')
        elif layer in ('wegdeel', 'waterdeel', 'overbruggingsdeel', 'ondersteunendwegdeel'):
            if 'crs=EPSG%3A28992' not in source['url'] and '&crs=http%3A%2F%2Fwww.opengis.net%2Fdef%2Fcrs%2FEPSG%2F0%2F28992' not in source['url']:
                raise ValueError('Expected RD New BGT')
            for feature in page['features']:
                props = feature['properties']
                if props.get('eind_registratie') or props.get('termination_date'):
                    continue
                uid = layer + ':' + props['lokaal_id']
                geom = feature['geometry']
                if uid in surfaces or geom['type'] != 'Polygon':
                    raise ValueError('Unexpected BGT feature: ' + uid)
                rings = [[[round(x-east, 3), round(north-y, 3)] for x, y in ring]
                         for ring in geom['coordinates']]
                surfaces[uid] = dict(source=source['file'], version=props['version'],
                    kind=props.get('type_overbruggingsdeel') or props.get('functie') or layer,
                    level=props['relatieve_hoogteligging'], polygons=[rings])
    if buildings.keys() != expected.keys():
        raise ValueError('Incomplete building set')
    return dict(schema=1, region=config['region'], trafficSide=config['trafficSide'],
                rules=config['rules'], originRD=[east, north], axes='east,south (m)',
                vertical='NAP (m)', sources=manifest['sources'], buildings=buildings, surfaces=surfaces)


def deck_mesh(model):
    from shapely import Polygon, constrained_delaunay_triangles
    vertices = []
    for uid, surface in sorted(model['surfaces'].items()):
        if surface['kind'] != 'dek':
            continue
        for shell, *holes in surface['polygons']:
            poly = Polygon(shell, holes)
            if not poly.is_valid or poly.area <= 0:
                raise ValueError(uid)
            for tri in constrained_delaunay_triangles(poly).geoms:
                vertices.extend([x, 0, z] for x, z in list(tri.exterior.coords)[:3])
    return vertices


if __name__ == '__main__':
    model = build(json.loads(CONFIG.read_bytes()))
    data = encode(model)
    digest = hashlib.sha256(data).hexdigest()
    output = CONFIG.parent / 'generated' / (digest + '.json')
    output.parent.mkdir(exist_ok=True)
    if not output.exists():
        with output.open('xb') as stream:
            stream.write(data)
    if output.read_bytes() != data:
        raise ValueError('Damaged output')
    print(output)
    # Explicit opt-in: this target is source-controlled, not a player data path.
    import sys
    if '--emit-deck' in sys.argv:
        mesh = deck_mesh(model)
        if not mesh or model['region'] != 'nl-amsterdam':
            raise ValueError('Expected Amsterdam deck')
        target = ROOT / 'apps/web/src/regions/ams-deck.generated.ts'
        target.write_text(f'// BGT / PDOK; XZ collision only. Source model {digest}\n'
                          + 'export const deckTriangles = ' + encode(mesh).decode() + ';\n', encoding='utf8')
