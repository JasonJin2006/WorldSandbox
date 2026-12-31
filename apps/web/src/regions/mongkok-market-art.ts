import * as T from 'three';
import { Shapes } from './ams-shapes';

// Fictional painted signs and products, in the same order as the layout seed.
export const stalls = [
  ['順發鮮果','FRESH FRUIT','#176756','#ffe69a','時令鮮果','香橙','青梨','蘋果'],
  ['花見小舖','FLOWER MARKET','#754058','#ffe4cd','每日鮮花','小菊','玫瑰','洋桔梗'],
  ['南記書報','NEWS & BOOKS','#22496b','#ffcf69','書報雜誌','日報','畫報','月刊'],
  ['金禾餅家','BAKE HOUSE','#a23927','#ffedbb','即日出爐','菠蘿包','方包','牛油卷'],
  ['清涼冰室','COLD DRINKS','#146471','#eaffda','自家製造','檸茶','汽水','豆奶'],
  ['永安雜貨','PROVISIONS','#80352b','#ffda78','辦館百貨','罐頭','香米','南貨'],
];
const wood='#ad7245', edge='#e0ae70', iron='#344348', ivory='#ffedca';

// Local +Z faces the street. All opaque details share one geometry per trade.
export function display(k:number){
  const s=new Shapes(),[,,trim,ink]=stalls[k];
  const frame=k===3||k===2?'#67412f':trim;
  s.box(frame,0,1.33,0,1.98,2.66,.11);
  s.box('#293536',0,1.39,.06,1.82,1.72,.06);
  s.box(iron,0,2.98,.014,2.1,.63,.19);
  s.box(edge,0,3.305,.024,2.13,.035,.23);
  const depth=[1.02,.85,.73,.94,.79,.97][k];
  const count=[9,7,1,11,1,7][k];
  for(let i=0;i<count;i++){
    const a=-1.05+i*2.1/count,b=a+2.1/count,col=i%2?ivory:trim;
    s.quad(col,[a,2.7,.06],[a,2.36,depth],[b,2.36,depth],[b,2.7,.06]);
    s.box(col,(a+b)/2,2.302,depth,b-a,.12,.024);
    if(k===1||k===3)s.crown(col,(a+b)/2,2.247,depth,(b-a)*.55,.082,.02);
  }
  s.box(ink,0,2.25,depth+.016,2.1,.022,.018);
  for(const side of [-1,1]){
    const x=side*.927;
    s.box(frame,x,1.35,.145,.075,2.69,.18);
    s.bar(iron,[x,1.97,.15],[x,2.36,depth],.021);
    s.bar(iron,[x,2.66,.06],[x,2.34,depth],.024);
    s.box('#ffdb85',side*.6,2.22,.4,.49,.038,.09);
  }
  s.box('#392f28',0,.09,.28,1.83,.18,.53);
  s.box(frame,0,.43,.31,1.91,.55,.56);
  for(let j=-5;j<=5;j++)s.box(j%2?trim:frame,j*.166,.42,.602,.154,.51,.029);
  s.box(edge,0,.735,.34,1.99,.075,.69);
  s.box(wood,0,.686,.654,1.97,.036,.058);
  const shelf=(y:number,z:number)=>{
    s.box(wood,0,y-.035,z,1.78,.064,.32);
    s.box(edge,0,y-.03,z+.165,1.8,.045,.02);
  };
  if(k===0){
    // Terraced fruit crates; each bin holds a different crop.
    for(let row=0;row<3;row++){
      const y=.78+row*.32,z=.51-row*.117;
      if(row)shelf(y,z);
      for(let bin=0;bin<3;bin++){
        const x=(bin-1)*.587;
        s.box('#70442c',x,y+.055,z,.563,.11,.31);
        for(const h of [.035,.105])s.box(edge,x,y+h,z+.158,.556,.049,.027);
        for(const side of [-1,1])s.box(wood,x+side*.259,y+.085,z,.036,.17,.346);
        for(let n=0;n<6;n++){
          const fx=x+(n%3-1)*.153,fz=z+(n<3?.068:-.065),fy=y+(n<3?.179:.225);
          s.crown(['#ff9c1c','#a6c647','#d83b29'][bin],fx,fy,fz,.09,bin===1?.12:.094,.09,n);
          if(n===1||n===5)s.crown('#478041',fx+.023,fy+.081,fz,.054,.022,.037);
        }
      }
    }
    for(let i=-3;i<=3;i++)s.crown('#548246',i*.234,1.84,.24,.13,.126,.13,i);
    shelf(1.73,.245);
  }else if(k===1){
    // Tall wrapped bouquets behind short terracotta pots.
    for(let i=0;i<9;i++){
      const x=(i-4)*.196,z=i%2?.24:.507,h=i%2?.48:.22;
      s.cyl(i%2?'#b3c6bd':'#bf6847',x,.78+h/2,z,.118,.072,h,7);
      s.cyl(i%2?ivory:'#edb38d',x,.78+h,z,.124,.125,.04,7);
      for(let n=-1;n<=1;n++){
        const tx=x+n*.108,ty=.82+h*1.98-.086*Math.abs(n)+.04*(i%3);
        s.bar('#537444',[x,.78+h,z],[tx,ty,z+n*.046],.011);
        s.crown(n?'#44754d':'#789b50',tx,ty-.116,z,.113,.115,.068,i);
        s.crown(['#f193ad','#fff4c9','#ffbd34','#e35369'][i%4],tx,ty,z+n*.046,.1,.089,.095,n);
        s.crown('#ffdc6d',tx,ty,z+n*.046+.067,.042,.04,.033);
      }
    }
  }else if(k===2){
    for(let row=0;row<3;row++){
      const y=.78+row*.418,z=.464-row*.1;
      if(row)shelf(y,z);
      for(let i=0;i<5;i++){
        const x=(i-2)*.343;
        s.box('#e3d5b5',x,y+.185,z,.308,.37,.116);
        s.box(iron,x-.15,y+.185,z,.017,.37,.125);
      }
      s.bar(edge,[-.89,y+.04,z+.07],[.89,y+.04,z+.07],.016);
    }
  }else if(k===3){
    for(let row=0;row<3;row++){
      const y=.78+row*.352,z=.45-row*.052;
      if(row)shelf(y,z);
      s.box('#78432b',0,y+.019,z,1.73,.038,.32);
      for(let i=-3;i<=3;i++){
        const x=i*.238;
        if(row===1){
          s.box('#e2a24f',x,y+.132,z,.206,.19,.23);
          s.crown('#b9682f',x,y+.227,z,.13,.089,.143);
        }else{
          s.crown('#db8936',x,y+.13,z,.124,.098,.159);
          for(const dx of [-.05,0,.05])s.bar('#ffe19e',[x+dx-.014,y+.206,z+.039],[x+dx+.014,y+.164,z+.12],.012);
        }
      }
    }
    for(const x of [-.89,.89])s.box(edge,x,1.31,.63,.037,1.1,.039);
    s.box(wood,0,1.88,.405,1.82,.048,.51);
  }else{
    for(let row=0;row<3;row++){
      const y=.78+row*.398,z=row?.27:.48;
      if(row)shelf(y,z);
      for(let i=0;i<9;i++){
        const x=(i-4)*.19,colour=['#e89636','#7fba95','#cf5140','#e8bf5c','#4788a2'][Math.floor(i/3)+row];
        if(k===4){
          s.cyl(colour,x,y+.115,z,.066,.071,.224,7);
          s.cyl(colour,x,y+.255,z,.031,.066,.06,7);
          s.cyl(iron,x,y+.302,z,.039,.039,.041,7);
          s.cyl(ivory,x,y+.127,z,.072,.074,.085,7);
          s.box(trim,x,y+.129,z+.071,.058,.038,.008);
        }else if(row===1){
          s.cyl(colour,x,y+.112,z,.081,.081,.22,8);
          s.cyl('#cbc9ba',x,y+.224,z,.085,.085,.021);
          s.box(ink,x,y+.12,z+.08,.096,.057,.008);
        }else{
          s.box(colour,x,y+.126,z,.166,.248,.171);
          s.box(ivory,x,y+.139,z+.088,.125,.11,.011);
          s.box(frame,x,y+.151,z+.097,.086,.039,.009);
          s.box(edge,x,y+.26,z,.165,.025,.065);
        }
      }
    }
  }
  return s.geometry();
}

// One texture per trade: fascia, counter plaque, price cards and original book covers.
export function sign(k:number){
  const [name,en,bg,ink,motto,...items]=stalls[k];
  const c=document.createElement('canvas');c.width=1024;c.height=512;
  const ctx=c.getContext('2d')!,pos:number[]=[],uv:number[]=[];
  const patch=(x:number,y:number,z:number,w:number,h:number,u:number,v:number,a:number,b:number)=>{
    for(const [sx,sy] of [[0,1],[1,1],[1,0],[0,1],[1,0],[0,0]]){
      pos.push(x+(sx-.5)*w,y+(.5-sy)*h,z);
      uv.push((u+2+(a-4)*sx)/1024,1-(v+2+(b-4)*sy)/512);
    }
  };
  const fill=(col:string,x:number,y:number,w:number,h:number)=>{ctx.fillStyle=col;ctx.fillRect(x,y,w,h);};
  const text=(str:string,col:string,x:number,y:number,size:number,width:number)=>{
    ctx.fillStyle=col;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font=`bold ${size}px ${k===3?'SimSun, serif':'Microsoft JhengHei, Microsoft YaHei, sans-serif'}`;
    ctx.fillText(str,x,y,width);
  };
  fill(bg,0,0,1024,256);ctx.strokeStyle=ink;ctx.lineWidth=5;ctx.strokeRect(13,12,998,232);
  text(name.split('').join(' '),ink,512,104,139,850);
  text(en.split('').join(' '),ivory,512,203,34,659);
  for(const x of [57,935]){fill(ink,x,92,30,30);fill(bg,x+6,98,18,18);}
  patch(0,2.98,.115,2.04,.563,0,0,1024,256);
  fill(ink,0,256,512,128);fill(bg,6,262,500,116);text(motto,ink,256,324,89,432);
  patch(0,.424,.624,1.07,.257,0,256,512,128);
  for(let i=0;i<3;i++){
    const u=i*168;fill('#fff0ca',u,384,164,128);text(items[i],iron,u+82,421,42,150);
    text('$'+[9,28,12,8,15,18][k]+(i?'.'+i+'0':''),'#af3626',u+82,477,49,153);
    patch((i-1)*.61,.713,.692,.206,.155,u,384,164,128);
  }
  if(k===2)for(let j=0;j<5;j++){
    const u=514+j*102;fill(['#be5138','#d1b37e','#1e6057','#445c87','#c6898b'][j],u,256,100,133);
    text(['城誌','旅行','山海','光影','週末'][j],ivory,u+50,283,39,96);
    fill(ink,u+12,310,76,4);fill('#faf0d3',u+13,322,74,43);fill(bg,u+13,352,74,13);
    for(let row=0;row<3;row++)patch(((j+row*2)%5-2)*.343,.984+row*.418,.526-row*.1,.282,.316,u,256,100,133);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.Mesh(g,new T.MeshBasicMaterial({map,toneMapped:false}));
}

export function scooter(){
  const s=new Shapes();
  for(const x of [-.52,.52]){
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6,b=a+Math.PI/6;
      s.bar('#25282b',[x+.18*Math.cos(a),.23+.18*Math.sin(a),0],[x+.18*Math.cos(b),.23+.18*Math.sin(b),0],.056,true);
      if(i%2===0)s.bar('#aeb9b9',[x,.23,0],[x+.16*Math.cos(a),.23+.16*Math.sin(a),0],.016);
    }
    s.bar('#838e90',[x,.23,-.084],[x,.23,.084],.058);
  }
  s.box(iron,-.08,.28,0,1.01,.073,.345);
  s.crown('#a8382b',-.36,.485,0,.476,.24,.266);
  s.box('#302e30',-.307,.68,0,.62,.107,.407);
  s.box('#d3ac72',-.307,.643,0,.62,.014,.42);
  s.bar('#ba4930',[.3,.31,0],[.42,.79,0],.153,true);
  for(const side of [-1,1]){
    s.bar('#c9d3ce',[.52,.23,side*.097],[.36,.91,side*.097],.027);
    s.bar(iron,[.35,.96,side*.19],[.43,1.17,side*.31],.013);
    s.crown('#a5c6cb',.43,1.17,side*.31,.042,.064,.086);
    s.box('#fff4c4',-.64,.948,side*.268,.29,.124,.008);
    s.box('#b3392f',-.64,.948,side*.274,.14,.047,.009);
  }
  s.bar(iron,[.33,.97,-.32],[.33,.97,.32],.031);
  s.box('#edb444',-.64,.941,0,.48,.431,.526);
  s.box(iron,-.64,1.13,0,.5,.044,.55);
  s.box('#b63528',-.773,.588,0,.047,.09,.187);
  s.crown('#ffe5a9',.505,.874,0,.108,.091,.132);
  s.bar(iron,[-.1,.28,0],[-.19,.01,.22],.021);
  return s.geometry();
}
