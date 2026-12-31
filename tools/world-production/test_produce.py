import json
import unittest
from shapely import Polygon, union_all
from produce import ROOT, CONFIG, build, encode, deck_mesh, load_source


class SnapshotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = json.loads(CONFIG.read_bytes())
        cls.model = build(cls.config)

    def test_replay(self):
        self.assertEqual(encode(self.model), encode(build(self.config)))
        self.assertEqual(len(self.model['buildings']), 114)
        self.assertEqual(len(self.model['surfaces']), 352)
        for b in self.model['buildings'].values():
            for shell, *holes in b['polygons']:
                self.assertGreater(Polygon(shell, holes).area, 0)

    def test_hash_guard(self):
        source = dict(self.model['sources'][0], sha256='0'*64)
        with self.assertRaisesRegex(ValueError, 'Snapshot mismatch'):
            load_source(ROOT / self.config['raw'], source)

    def test_deck(self):
        vertices = deck_mesh(self.model)
        client = ROOT / 'apps/web/src/regions/ams-deck.generated.ts'
        self.assertIn(encode(vertices), client.read_bytes())
        mesh = union_all([Polygon([(x,z) for x,_,z in vertices[i:i+3]])
                          for i in range(0,len(vertices),3)])
        faces = list(self.model['surfaces'].values())
        self.assertEqual(sum(s['kind']=='pijler' for s in faces), 2)
        deck, = [s for s in faces if s['kind']=='dek']
        self.assertTrue(mesh.equals(Polygon(deck['polygons'][0][0])))
        roads = [s for s in faces if s['source']=='wegdeel.json' and s['level']==1]
        self.assertEqual(len(roads), 3)
        for road in roads:
            self.assertLess(Polygon(road['polygons'][0][0]).difference(mesh).area, .001)


if __name__ == '__main__':
    unittest.main()
