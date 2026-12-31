const $=s=>document.querySelector(s);
const cuts={short01:'短发 01',short02:'短发 02',short03:'短发 03',short04:'背头',bob01:'波波头 01',bob02:'波波头 02',long01:'长发',ponytail01:'马尾',braid01:'侧辫',afro01:'蓬松卷',none:'无发'};
const palette={'墨黑':'#282735','深栗':'#533933','红棕':'#893e2d','亚麻':'#bd895f','浅金':'#edd298','银灰':'#c3c5ce','雾蓝':'#587899','玫瑰':'#b55a74'};
let level=2,wire=false;
export function restore(data){
 const result={};if(Object.hasOwn(cuts,data.hair))result.hair=data.hair;
 if(/^#[a-f0-9]{6}$/i.test(data.tint))result.tint=data.tint;
 return result;
}
export function init({edit,state,remember,update}){
 for(const [key,name] of Object.entries(cuts)){
  const b=document.createElement('button');b.textContent=name;b.dataset.hair=key;
  b.onclick=()=>edit(()=>state().hair=key);$('#cuts').append(b);
 }
 for(const [name,color] of Object.entries(palette)){
  const b=document.createElement('button');b.title=name;b.setAttribute('aria-label',name);b.dataset.tint=color;b.style.background=color;
  b.onclick=()=>edit(()=>state().tint=color);$('#tones').append(b);
 }
 let editing=false;
 $('#dye').oninput=e=>{if(!editing){remember();editing=true}state().tint=e.target.value;update()};$('#dye').onchange=()=>editing=false;
 [...$('#levels').children].forEach((b,i)=>b.onclick=()=>{level=i;update()});
 $('#wire').onclick=()=>{wire=!wire;update()};
}
export function apply(parts,id,state){
 const hair=state.hair??(id==='866'?'ponytail01':'short01'),tint=state.tint??'#533933';
 $('#hairName').textContent=cuts[hair];$('#dye').value=tint;
 for(const b of $('#cuts').children)b.setAttribute('aria-pressed',b.dataset.hair===hair);
 for(const b of $('#tones').querySelectorAll('button'))b.classList.toggle('active',b.dataset.tint===tint);
 [...$('#levels').children].forEach((b,i)=>b.setAttribute('aria-pressed',i===level));$('#wire').setAttribute('aria-pressed',wire);
 let skin=0,total=0;
 for(const p of parts){
  const isHair=p.slot.startsWith('hair_'),isSkin=p.slot==='skin',m=p.mesh.material;
  p.mesh.visible=!isHair||p.slot==='hair_'+hair;if(!p.mesh.visible)continue;
  p.g.setIndex(p.levels[level]);total+=p.g.index.count/3;if(isSkin)skin=p.g.index.count/3;
  if(isHair)m.color.set(tint);
  if(p.level===level&&m.wireframe===wire)continue;
  p.level=level;m.wireframe=wire;m.flatShading=(level===3&&isSkin)||(level>=2&&['suit','shoes'].includes(p.slot));
  if(isSkin){
   // Keep lip and eye contrast, reduce fine skin texture at lower detail.
   m.onBeforeCompile=shader=>{
    if(level<2)return;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.69,.40,.27), ${level===2?'0.34':'0.62'});`);
   };
   const variant=level;m.customProgramCacheKey=()=>`skin-${variant}`;
  }
  if(isHair){m.alphaTest=level>=2?.14:.025;m.transparent=level<2;m.depthWrite=level>=2;m.roughness=.92}
  m.needsUpdate=true;
 }
 $('#stats').textContent=`人体 ${skin.toLocaleString()} · 合计 ${total.toLocaleString()} 三角面`;
}
