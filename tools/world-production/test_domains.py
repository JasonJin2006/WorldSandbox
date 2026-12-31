from check_domains import compare
import copy, json, unittest
from pathlib import Path

class DomainTests(unittest.TestCase):
    def test_change_detection(self):
        old=json.loads((Path(__file__).parent/'generated/seams-fe96fa55b96941bfdb1fcdf6b8bef9c756d4aee7b5f6860b8a6ac14e2f4d6fe0.json').read_bytes())
        revisions=[dict(regionId='nl-amsterdam',status='merged',revisionId=str(i),payload=dict(kind='building_glb',buildingId=k)) for i,k in enumerate(old)]
        before=copy.deepcopy(revisions)
        new=copy.deepcopy(old)
        a,b,c,d,e=list(new)[:5]
        del new[a]; new[b]['parts'].append('split'); new[c]['base']+=.2
        new[d]['boundaries'][0][0][1]+=.1; new[e]['seed']='new'
        report=compare(old,new,revisions,'nl-amsterdam')
        self.assertEqual([r['reasons'][0] for r in report if r['reasons']],['missing-domain','parts-changed','datum-changed','seam-changed','rules-changed'])
        self.assertEqual(sum(r['action']=='unchanged-seams' for r in report),109)
        self.assertEqual(revisions,before)

if __name__=='__main__':unittest.main()
