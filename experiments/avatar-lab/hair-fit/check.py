import io,sys,site
from pathlib import Path
sys.path.append(site.getusersitepackages())
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
p=Path(__file__).resolve().parent
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge');t=b.new_page(viewport={'width':1080,'height':840});t.set_default_timeout(6500);t.goto('http://127.0.0.1:5268/');t.wait_for_selector('footer button');buttons=t.locator('footer button').all();out=Image.new('RGB',(len(buttons)*112,6*128),'white');d=ImageDraw.Draw(out)
 gallery=Image.new('RGB',(1200,700),'#edf2ee');gd=ImageDraw.Draw(gallery);font=ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc',19)
 picks=[7,1,4,8,5,9,0,6]
 for j in range(6):
  t.locator('[data-id]').nth(j//3).click();t.click(['#front','#side','#back'][j%3]);rect=t.locator('canvas').bounding_box();h=rect['height']*.83
  for i,c in enumerate(buttons):
   c.click();im=Image.open(io.BytesIO(t.screenshot(clip={'x':540-h/2,'y':rect['y']+.08*rect['height'],'width':h,'height':h})));out.paste(im.resize((112,112)),(112*i,128*j));d.text((112*i+4,128*j+112),str(i)+' '+c.get_attribute('data-cut'),fill='black')
   if i in picks and j in (0,1,3,4):
    n=picks.index(i);x=(n%4)*300;y=(n//4)*350
    if j in (0,3):gallery.paste(im.resize((150,150)),(x,y+(j//3)*151))
    else:gallery.paste(im.resize((150,150)),(x+150,y+(j//3)*151))
    if j==4:gd.text((x+14,y+318),str(n+1)+'   '+c.inner_text(),font=font,fill='#183d38')
 out.save(p/'check.jpg',quality=93);gallery.save(p/'gallery.jpg',quality=95)
