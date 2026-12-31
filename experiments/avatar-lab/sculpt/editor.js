import * as T from './three.module.js';
const $=s=>document.querySelector(s),canvas=$('canvas'),notice=$('#notice');
const style=$('#style')?await import('./styles.js'):null;
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,8);
camera.position.z=3;
scene.add(new T.HemisphereLight(0xfffaf7,0xefdccf,1.52));
for(const [x,y,z,power] of [[-4,5,5,2.1],[3,1,3,.65],[2,4,-4,2]]){
 const light=new T.DirectionalLight(0xffffff,power);light.position.set(x,y,z);scene.add(light);
}
const textures=new Map(),loader=new T.TextureLoader(),models=new Map();
function texture(name){
 if(!textures.has(name))textures.set(name,loader.loadAsync(name+'.png').then(t=>{t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t}));
 return textures.get(name);
}
async function fetchFile(path,binary=false){const r=await fetch(path);if(!r.ok)throw Error(path);return binary?r.arrayBuffer():r.json()}
async function makeModel(id){
 const [data,lods]=await Promise.all([fetchFile(id+(style?'-styles.json':'.json')),style?fetchFile(id+'-lod.json'):null]);
 const base=new Float32Array(data.points.flat()),delta=new Float32Array(base.length),root=new T.Group();
 const parts=await Promise.all(Object.entries(data.parts).map(async ([slot,p])=>{
  const g=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(p.ids.length*3),3);
  g.setAttribute('position',pos.setUsage(T.DynamicDrawUsage));g.setAttribute('uv',new T.Float32BufferAttribute(p.uv,2));g.setIndex(p.index);
  const cut=slot.startsWith('hair_')||['hair','eyebrows','eyelashes'].includes(slot);
  const m=new T.MeshStandardMaterial({map:await texture(p.texture),roughness:slot==='eyes'?.27:.78,alphaTest:slot==='eyes'?.48:cut?.025:0,transparent:cut,depthWrite:!cut,side:cut||slot==='suit'?T.DoubleSide:T.FrontSide});
  const mesh=new T.Mesh(g,m);mesh.name=slot;mesh.frustumCulled=false;root.add(mesh);
  const levels=lods?[g.index,...lods[slot].map(a=>new T.Uint16BufferAttribute(a,1))]:null;
  return {slot,g,pos,mesh,levels,map:m.map,ids:p.ids,bind:p.bind,points:p.bind?new Float32Array(p.points.flat()):base};
 }));
 return {base,delta,root,parts};
}
function getModel(id){if(!models.has(id))models.set(id,makeModel(id).catch(e=>{models.delete(id);throw e}));return models.get(id)}
let controls,targets,model,group='脸型',id='866',weights={},comparison=false,view='face',zoom=1,yaw=0,pitch=0,timer,pending=false;
const states=new Map(),history=[],future=[];
function message(s){clearTimeout(timer);notice.textContent=s;timer=setTimeout(()=>notice.textContent='',2000)}
function draw(){
 if(!model)return;
 const {root,eye,floor,top}=model,ar=canvas.clientWidth/canvas.clientHeight;
 const size=(view==='face'?Math.max(.375,.29/ar):view==='bust'?Math.max(.91,.75/ar):Math.max((top-floor)*1.24,1.25/ar))/zoom;
 camera.left=-size*ar/2;camera.right=-camera.left;camera.top=size/2;camera.bottom=-size/2;camera.updateProjectionMatrix();
 const center=view==='face'?new T.Vector3(0,eye.y-.018,eye.z-.045):new T.Vector3(0,view==='bust'?eye.y-.235:(floor+top)/2,0);
 root.rotation.set(pitch,yaw,0,'YXZ');root.position.copy(center).applyQuaternion(root.quaternion).negate();renderer.render(scene,camera);
}
function deform(){
 pending=false;if(!model)return;
 const {delta,parts}=model;delta.fill(0);
 if(!comparison)for(const c of controls){
  const value=weights[c.key]||0;if(!value)continue;
  const [start,length]=c.targets[value<0?0:c.targets.length-1],factor=Math.abs(value)/100;
  for(let i=start;i<start+length;i+=4){const j=targets[i]*3;for(let k=0;k<3;k++)delta[j+k]+=factor*targets[i+k+1]}
 }
 model.floor=Infinity;model.top=-Infinity;
 if(style)style.apply(parts,id,comparison?{}:weights);
 for(const {slot,g,pos,ids,bind,points,mesh} of parts){
  if(!mesh.visible)continue;
  // Preserve the fitted offset, moving each accessory by its MHCLO vertex weights.
  for(let n=0;n<ids.length;n++){
   const j=ids[n],b=j*6;
   for(let k=0;k<3;k++){
    const d=bind?delta[bind[b]*3+k]*bind[b+3]+delta[bind[b+1]*3+k]*bind[b+4]+delta[bind[b+2]*3+k]*bind[b+5]:delta[3*j+k];
    pos.array[n*3+k]=points[3*j+k]+d;
   }
  }
  pos.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();
  if(slot==='eyes')model.eye=g.boundingBox.getCenter(new T.Vector3());
  model.floor=Math.min(model.floor,g.boundingBox.min.y);model.top=Math.max(model.top,g.boundingBox.max.y);
 }
 $('#count').textContent=`已调 ${controls.filter(c=>weights[c.key]).length} / ${controls.length} 项`;
 draw();
}
function update(){if(!pending){pending=true;requestAnimationFrame(deform)}}
function setView(v){view=v;zoom=1;pitch=0;for(const b of $('#camera').children)b.setAttribute('aria-pressed',b.dataset.view===view);draw()}
function buttons(){ $('#undo').disabled=!history.length;$('#redo').disabled=!future.length }
function remember(){history.push({...weights});if(history.length>80)history.shift();future.length=0;buttons()}
const current=()=>controls.filter(c=>c.group===group);
function fields(){
 const box=$('#options'),scroll=box.scrollTop;box.replaceChildren();
 for(const c of current()){
  const label=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('button');
  label.textContent=c.label;slider.type='range';slider.min=c.targets.length===1?0:-100;slider.max=100;slider.value=weights[c.key]||0;slider.setAttribute('aria-label',c.label);slider.id=c.key;label.htmlFor=c.key;
  out.title='此项归零';out.setAttribute('aria-label',c.label+'归零');
  const display=()=>{out.textContent=(+slider.value>0?'+':'')+slider.value;out.classList.toggle('changed',!!+slider.value)};display();
  let editing=false;slider.oninput=()=>{if(!editing){remember();editing=true}weights[c.key]=+slider.value;display();update()};slider.onchange=slider.onblur=()=>editing=false;
  out.onclick=e=>{e.preventDefault();if(+slider.value){remember();weights[c.key]=0;slider.value=0;display();update()}};
  label.append(out);box.append(label,slider);
 }
 box.scrollTop=scroll;
}
function openGroup(g){group=g;for(const b of $('#tabs').children)b.setAttribute('aria-pressed',b.textContent===g);fields();$('#options').scrollTop=0;setView(['四肢','躯干'].includes(g)?'body':g==='耳颈'?'bust':'face')}
function edit(fn){remember();fn();fields();update()}
for(const [name,from,to] of [['undo',history,future],['redo',future,history]])$('#'+name).onclick=()=>{if(from.length){to.push({...weights});weights=from.pop();buttons();fields();update()}};
$('#clear').onclick=()=>edit(()=>current().forEach(c=>weights[c.key]=0));
$('#sample').onclick=()=>edit(()=>current().forEach(c=>weights[c.key]=Math.round((Math.random()-(c.targets.length===1?0:.5))*48)));
$('#reset').onclick=()=>{edit(()=>weights={});yaw=pitch=0;zoom=1};
const storageKey=()=>`avatar-lab:${style?"styles":"sculpt"}:1:${id}`;
$('#save').onclick=()=>{try{localStorage.setItem(storageKey(),JSON.stringify(weights));message('已保存当前基底的参数')}catch{message('无法写入本机存储')}};
$('#load').onclick=()=>{try{const data=JSON.parse(localStorage.getItem(storageKey()));if(!data)return message('此基底还没有存档');edit(()=>{weights=style?style.restore(data):{};for(const c of controls)if(Number.isFinite(data[c.key]))weights[c.key]=T.MathUtils.clamp(data[c.key],c.targets.length===1?0:-100,100)});message('已读取本机参数')}catch{message('存档不可用')}};
function compare(value){comparison=value;$('#compare').textContent=value?'原始预设':'按住看原貌';update()}
$('#compare').onpointerdown=e=>{e.target.setPointerCapture(e.pointerId);compare(true)};$('#compare').onlostpointercapture=()=>compare(false);
$('#compare').onkeydown=e=>{if(e.key===' ')compare(true)};$('#compare').onkeyup=()=>compare(false);window.onblur=()=>compare(false);
$('#camera').onclick=e=>{if(e.target.dataset.view)setView(e.target.dataset.view)};
$('#side').onclick=()=>{yaw=-Math.PI*.32;pitch=0;draw()};$('#front').onclick=canvas.ondblclick=()=>{yaw=pitch=0;zoom=1;draw()};
let drag;canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=e};canvas.onlostpointercapture=()=>drag=null;
canvas.onpointermove=e=>{if(drag?.pointerId!==e.pointerId)return;yaw+=(e.clientX-drag.clientX)*.008;pitch=T.MathUtils.clamp(pitch+(e.clientY-drag.clientY)*.005,-.35,.35);drag=e;draw()};
canvas.onwheel=e=>{e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.8,2.6);draw()};
new ResizeObserver(()=>{renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw()}).observe(canvas);
async function switchTo(next){
 clearTimeout(timer);notice.textContent='载入预设…';$('#base').disabled=true;
 try{const target=await getModel(next);if(model){states.set(id,weights);scene.remove(model.root)}model=target;id=next;weights=states.get(id)||{};scene.add(model.root);history.length=future.length=0;buttons();fields();deform();notice.textContent='';document.body.classList.add('ready')}
 catch(e){$('#base').value=id;notice.textContent='载入失败，请刷新重试';console.error(e)}finally{$('#base').disabled=false}
}
$('#base').onchange=e=>switchTo(e.target.value);
style?.init({edit,update,remember,state:()=>weights});
try{controls=await fetchFile('controls.json');targets=new Float32Array(await fetchFile('targets.bin',true));
 for(const g of new Set(controls.map(c=>c.group))){const b=document.createElement('button');b.textContent=g;b.onclick=()=>openGroup(g);$('#tabs').append(b)}
 openGroup(group);await switchTo(id);
}catch(e){notice.textContent='数据载入失败，请刷新';console.error(e)}
