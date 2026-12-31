from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
p=Path(__file__).resolve().parent
img=Image.new('RGB',(1680,1410),'#f8f7f3');d=ImageDraw.Draw(img)
def text(x,y,s,size,bold=False,color='#233832'):
    d.text((x,y),s,font=ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size),fill=color,anchor='lt')
text(42,36,'A 与 C   /   社区预设装配对比',44,True)
for x,t in [(42,'原始脸型'),(578,'配件装配后  ·  正面'),(1114,'配件装配后  ·  40°')]:text(x,117,t,25)
for i,(k,name) in enumerate([('866','A    Sasano Hideko     /     Braid01    ·    Eyebrow006'),('1760','C    Average Dude     /     Short04    ·    Eyebrow009')]):
    y=170+585*i;text(42,y,name,25,True)
    for j,f in enumerate([f'{k}-0.png',f'ac-{k}-0.png',f'ac-{k}-40.png']):
        x=42+j*536;pic=Image.open(p/f).convert('RGBA');d.rectangle((x,y+44,x+521,y+539),fill='#dfdfdb');img.paste(pic,(x+37,y+44),pic)
text(42,1350,'MPFB  /  MakeHuman CC0     ·     相同的脸型、相机和灯光。独立渲染，非游戏截图。',24)
img.save(p/'AC.png');img.resize((840,705)).save(p/'AC-preview.png')
