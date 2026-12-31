"""Manual refresh only. Read existing assets, write a standalone snapshot here."""
from pathlib import Path
import json, shutil
here=Path(__file__).resolve().parent
repo=here.parents[1]
web=repo/'apps/web'
html=(web/'index.html').read_text(encoding='utf8')
css=(web/'src/style.css').read_text(encoding='utf8')
def block(src,start,end):
    a=src.index(start)
    return src[a:src.index(end,a)]
markup=block(html,'<section id="titleScreen"','<!-- Remote Browsing Overlay')
style=block(css,':root {','/* Remote Browsing Bar')+block(css,'footer#attrib {','/* ===')+block(css,'\n.close-x {','\n.muted {')+css[css.index('.modal-slider-wrap {'):]
(here/'baseline.js').write_text('const baseline='+json.dumps(dict(html=markup,css=style),ensure_ascii=False),encoding='utf8')
for name,path in [('canal.png','design/visual/title-bg-amsterdam-1920x1080.png'),('gate.jpg','experiments/gate-lab/enhanced-clean.jpg'),('street.png','apps/web/reports/ams/verified/street.png'),('bridge.png','apps/web/reports/ams/verified/canal.png')]:
    shutil.copyfile(repo/path,here/name)
