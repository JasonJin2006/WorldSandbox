export const models=['man_casual','woman_casual','man_casual2','woman_formal','man_suit','woman_suit']
export const heights=[1.76,1.66,1.78,1.67,1.79,1.68]
export const titles=['男 · 休闲','女 · 休闲','男 · 休闲 II','女 · 礼服','男 · 西装','女 · 西装']
export const panels={
 身体:{height:'身高',mass:'胖瘦',shoulder:'肩宽',chest:'胸廓',waist:'腰围',hip:'臀宽',leg:'腿长',arm:'臂长',limb:'四肢粗细',head:'头身比'},
 面部:{width:'脸宽',length:'脸长',cheek:'颧骨',jaw:'下颌宽',chin:'下巴长度',eye:'眼睛大小',spacing:'眼距',brow:'眉高',tilt:'眉峰倾斜',nose:'鼻部前突'},
 造型:{style:'发型',hair:'发色',skin:'肤色',shirt:'上装',pants:'下装',shoes:'鞋子',glasses:'镜框大小'}
}
const colors=['hair','skin','shirt','pants','shoes']
export function defaults(){return Object.fromEntries(Object.values(panels).flatMap(group=>Object.keys(group).map(k=>[k,colors.includes(k)?null:0])))}
const smooth=(x,l,h)=>x<=l?0:x>=h?1:((x-l)/(h-l))**2*(3-2*(x-l)/(h-l))
const bell=(x,c,r)=>1-smooth(Math.abs(x-c),0,r)

// One continuous deformation for clothing, skin and joints in the common T-pose.
export function warp(v,p,part){
 let {x,y,z}=v
 const u=Math.abs(x), side=Math.sign(x)
 const arm=smooth(u,.13,.23)*smooth(y,1.29,1.39)*(1-smooth(y,1.54,1.59))
 const top=smooth(y,1.49,1.59)*(1-smooth(u,.12,.18))
 const shoulder=smooth(y,1.22,1.43)*(1-top)
 const chest=bell(y,1.34,.21), waist=bell(y,1.14,.15), hip=bell(y,.98,.21)
 const mass=p.mass*.21*bell(y,1.15,.44)
 const thick=.15*p.limb+.08*p.mass
 const lower=bell(y,.59,.51)
 let X=x*(1+(mass+.18*p.chest*chest+.22*p.waist*waist+.16*p.hip*hip)*(1-arm))
 X+=side*(Math.min(u,.16)*.21*p.shoulder*shoulder+.16*p.arm*Math.max(0,Math.min(u,.57)-.15)*arm)
 X+=(x-side*.099)*lower*thick
 let Y=y+.15*p.leg*smooth(y,.1,.99)+(y-1.437)*arm*thick*bell(u,.34,.27)
 let Z=z+(z-.056)*((mass*1.4+.24*p.chest*chest+.31*p.waist*waist+.18*p.hip*hip)*(1-arm)+thick*(lower+arm*bell(u,.34,.27)))
 if(top){
   const face=top*smooth(y,1.535,1.62)
   const size=.125*p.head
   X+=x*(size*top+face*(.18*p.width+.125*p.cheek*bell(y,1.66,.056)+.23*p.jaw*bell(y,1.615,.07)))
   Y+=(y-1.6)*(size+.125*p.length)*top-.021*p.chin*bell(y,1.601,.068)*face
   Z+=(z-.052)*size*top
   if(part==='eye'||part==='brow'){
     X+=side*.012*p.spacing
     if(part==='eye'){
       X+=(x-side*.038)*.38*p.eye
       Y+=(y-1.693)*.48*p.eye
     }else Y+=.012*p.brow+.38*p.tilt*(u-.041)
   }
   if(part==='skin')Z+=.018*p.nose*bell(y,1.664,.034)*bell(x,0,.024)*smooth(z,.127,.16)
 }
 return v.set(X,Y,Z)
}
export function classify(m){
 const name=m.material.name
 if(m.name.startsWith('Formal_Head') && name==='Red')return 'hair'
 if(/eyebrows|Hair_Brown/i.test(name))return 'brow'
 if(/^(Eye|Brown)$/.test(name))return 'eye'
 if(/Hair/i.test(name))return 'hair'
 if(/Skin/i.test(name))return 'skin'
 if(/Feet/.test(m.name))return 'shoes'
 return /Legs/.test(m.name)?'pants':'shirt'
}
