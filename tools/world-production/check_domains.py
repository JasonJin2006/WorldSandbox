"""Read-only migration preflight. Never writes a revision or guesses a replacement ID."""
import json,sys
from pathlib import Path


def compare(old,new,revisions,region):
    decisions=[]
    for revision in revisions:
        if revision['regionId']!=region or revision['payload']['kind']!='building_glb':continue
        uid=revision['payload']['buildingId']
        reasons=[]
        if uid not in old: reasons.append('unknown-baseline')
        if uid not in new: reasons.append('missing-domain')
        if not reasons:
            a,b=old[uid],new[uid]
            if sorted(a['parts'])!=sorted(b['parts']): reasons.append('parts-changed')
            if a['boundaries']!=b['boundaries']: reasons.append('seam-changed')
            if a['base']!=b['base'] or a['baseNAP']!=b['baseNAP']: reasons.append('datum-changed')
            if a['seed']!=b['seed']: reasons.append('rules-changed')
        decisions.append(dict(id=uid,revision=revision['revisionId'],status=revision['status'],
                              action='hold' if reasons else 'unchanged-seams',reasons=reasons))
    return decisions


if __name__=='__main__':
    if len(sys.argv)!=5: raise SystemExit('check_domains.py OLD_SEAMS NEW_SEAMS REVISION_ARRAY REGION')
    report=compare(*(json.loads(Path(p).read_bytes()) for p in sys.argv[1:4]),sys.argv[4])
    print(json.dumps(report,indent=2))
    raise SystemExit(2 if not report or any(r['reasons'] for r in report) else 0)
