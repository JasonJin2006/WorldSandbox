from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import json
p=Path(__file__).resolve().parent
report=json.loads((p/'audit.json').read_text())
img=Image.new('RGB',(1904,1376),'#f8f7f3');d=ImageDraw.Draw(img)
def label(x,y,s,size,color='#213332',bold=False):
    font=ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size)
    d.text((x,y),s,font=font,fill=color,anchor='lt')
label(40,35,'角色基础脸型对比',48,bold=True)
label(1712,56,'MPFB  /  01',24,'#32645b',True)
label(40,110,'社区原始参数   /   同一材质、灯光与正交相机   /   不含发型、眉毛、妆容及皮肤贴图',25)
for i,(key,name) in enumerate([('866','Sasano Hideko'),('1759','Corine'),('1760','Average Dude'),('519','Siyanda')]):
    x=32+464*i
    label(x+8,180,chr(65+i)+'   '+name,32,'#23584c',True)
    label(x+8,233,f"#{key}    ·    {report[key]['lines']} 条参数",23,'#536862')
    for j,angle in enumerate([0,40]):
        y=280+508*j;pic=Image.open(p/f'{key}-{angle}.png').convert('RGBA')
        d.rectangle((x,y,x+447,y+495),fill='#deded9');img.paste(pic,(x,y),pic)
        label(x+16,y+18,f'{angle}°',21,'#526560')
label(40,1315,'MakeHuman  /  CC0     ·     眼球使用统一示意材质，仅比较脸型。未减面，非游戏内截图。',23)
img.save(p/'comparison.png');img.resize((952,688)).save(p/'preview.png')
