import * as T from 'three';
import { fittings,residences,type Furniture } from '@worldsandbox/world-schema';
import { Shapes } from './regions/ams-shapes';

export const palette=[['#cfaa79','#608272'],['#a47558','#b85843'],['#cf9252','#416780']];
export function roomShell(unit:string){
  const index=residences.findIndex(r=>r.id===unit);
  const [wood,cloth]=palette[index];
  const s=new Shapes();
  for(let i=0;i<28;i++){
    s.box(i%3===0?wood:new T.Color(wood).multiplyScalar(1.12).getStyle(),0,-.09,-3.375+i*.25,9,.18,.246);
  }
  s.box('#745844',0,-.2,0,9.14,.26,7.12);
  s.box('#f4efdf',-4.56,1.52,0,.13,3.04,7.14);
  s.box('#ede5d6',0,1.52,-3.56,9,3.04,.13);
  s.box(wood,-4.46,.1,0,.06,.2,7);
  s.box(wood,0,.1,-3.46,9,.2,.06);
  // Framed district illustration; never streams players or another household.
  s.box('#c5dfeb',0,1.97,-3.47,4.3,1.82,.08);
  for(let i=-5;i<=5;i++){
    const h=.4+((i+6)*7%5)*.143;
    s.box(['#9b7766','#aa8b66','#828f99'][Math.abs(i)%3],i*.383,1.08+h/2,-3.405,.38,h,.045);
    if(index===2)s.crown('#9d6543',i*.383,1.08+h,-3.391,.241,.28,.04);
    if(index===0)s.crown(i%2?'#dfb654':'#778657',i*.383,1.46,-3.36,.34,.36,.05);
    else for(let j=0;j<3;j++)s.box('#ffdf9f',i*.383+(j-1)*.099,1.06+h*.67,-3.372,.047,.137,.02);
  }
  for(const x of [-2.16,-.72,.72,2.16])s.box('#fdf8eb',x,1.97,-3.29,.07,1.9,.12);
  for(const y of [1.05,2.91])s.box('#fff8eb',0,y,-3.29,4.43,.1,.19);
  for(const x of [-2.43,2.43])for(let i=-2;i<=2;i++)s.box(i%2?'#e5d8bf':'#efe4cf',x+i*.108,1.72,-3.22,.109,2.5,i%2?.17:.1);
  s.box(cloth,-2.38,.012,.43,3.5,.024,2.6);
  for(const x of [-4,-.76])s.box('#efdeb8',x,.027,.43,.055,.009,2.55);
  for(let i=0;i<3;i++){
    s.box('#644c37',-4.455,1.79,-1+i*1.28,.12,1.13,.85);
    s.box('#fffaf1',-4.38,1.79,-1+i*1.28,.05,1.04,.76);
    s.crown([cloth,'#c47a4d','#d5aa52'][i],-4.33,1.79,-1+i*1.28,.026,.38,.31,i);
  }
  return s.mesh(false);
}
export function makeFurniture(f:Furniture,unit:string){
  const s=new Shapes(),[wood,cloth]=palette[residences.findIndex(r=>r.id===unit)];
  const dark='#634834',linen='#fff4dc';
  const legs=(w:number,d:number,h:number)=>{
    for(const x of [-w,w])for(const z of [-d,d])s.box(dark,x,h/2,z,.065,h,.065);
  };
  switch(f.kind){
    case 'sofa':
      legs(.93,.34,.24);s.box(cloth,0,.34,0,2.2,.35,.84);s.box(cloth,0,.68,-.33,2.19,.7,.21);
      for(const side of [-1,1]){
        s.box(cloth,side*1.02,.54,0,.19,.46,.88);
        s.box('#eee1cc',side*.47,.54,.072,.91,.14,.67);
        s.crown(side<0?'#cf865b':linen,side*.67,.78,-.06,.325,.315,.2);
      }break;
    case 'bed':
      s.box(dark,0,.23,0,1.64,.44,2.18);s.box(wood,0,.54,-1,1.64,1,.13);
      s.box(linen,0,.51,0,1.6,.24,2);s.box(cloth,0,.66,.36,1.63,.12,1.39);
      s.box('#ded8c5',0,.728,-.18,1.63,.04,.23);
      for(const x of [-.38,.38])s.box('#fffdf3',x,.725,-.64,.68,.2,.4);break;
    case 'table':
      s.cyl(wood,0,.45,0,.47,.47,.1,18);legs(.22,.22,.42);
      s.cyl('#e8e1d7',.2,.58,0,.072,.058,.16);s.box(cloth,-.12,.52,.12,.3,.043,.21);break;
    case 'plant':
      s.cyl('#c87954',0,.22,0,.25,.16,.44);
      for(let i=0;i<7;i++){
        const x=.17*Math.sin(i*2),z=.17*Math.cos(i*2),y=.76+i*.11;
        s.bar('#526a3c',[0,.31,0],[x,y,z],.014);s.crown(i%2?'#699058':'#437459',x,y,z,.2,.28,.16,i);
      }break;
    case 'lamp':
      s.cyl(dark,0,.04,0,.18,.2,.08);s.cyl(dark,0,.85,0,.022,.022,1.62);
      s.cyl('#ffda92',0,1.62,0,.16,.25,.37,12);break;
    case 'desk':
      legs(.73,.32,.73);s.box(wood,0,.76,0,1.64,.085,.79);
      s.box('#3a4047',0,1.06,-.13,.72,.49,.045);s.box('#819da5',0,1.07,-.1,.66,.4,.02);
      s.box('#e2ded2',0,.82,.18,.56,.04,.19);break;
    case 'chair':
      legs(.23,.23,.46);s.box(cloth,0,.47,0,.56,.11,.54);s.box(wood,0,.72,-.26,.56,.56,.06);break;
    case 'bookcase':
      s.box(dark,0,1,-.195,1.5,2,.05);
      for(const x of [-.72,.72])s.box(wood,x,1,0,.06,2,.46);
      for(let i=0;i<5;i++){
        s.box(wood,0,i*.48+.07,0,1.5,.07,.46);
        if(i<4)for(let j=0;j<11;j++){
          const h=.23+(i+j)%3*.06;
          s.box([cloth,'#c57a4c',linen,'#465668'][(i+j)%4],(j-5)*.117,i*.48+.11+h/2,0,.109,h,.29);
        }
      }break;
  }
  const m=s.mesh(false);m.position.set(f.x,.03,f.z);m.rotation.y=f.turn*Math.PI/2;m.name=fittings[f.kind][0];return m;
}
