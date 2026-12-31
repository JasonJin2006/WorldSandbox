import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {exportModel,importModel,historyFor,persist} from './models.js'

const tLoadStart=performance.now()
const $=id=>document.getElementById(id)
const params=new URLSearchParams(location.search)
const get=async (base,name,mode='json')=>{
 const r=await fetch(base+name)
 if(!r.ok)throw Error(base+name)
 if(mode==='f32')return new Float32Array(await r.arrayBuffer())
 if(mode==='u8')return new Uint8Array(await r.arrayBuffer())
 return r.json()
}
const [pack,surface,near,far]=await Promise.all([
 get('/ams/','manifest.json'),
 get('/ams/','surface.json'),
 get('/ams/','2.2.bin','f32'),
 get('/ams/','1.2.bin','f32'),
])

// Optional Blender-refined batch (loaded from generated/ams via vite middleware)
let blenderPack=null,blenderLoadMs=0
try{
 const tB=performance.now()
 const bm=await get('/ams-blender/','processed_manifest.json')
 const [bPos,bCol,bSem]=await Promise.all([
  get('/ams-blender/',bm.files.pos,'f32'),
  get('/ams-blender/',bm.files.col,'u8'),
  get('/ams-blender/',bm.files.sem,'u8'),
 ])
 blenderPack={manifest:bm,pos:bPos,col:bCol,sem:bSem,byId:new Map(bm.buildings.map(x=>[x.id,x]))}
 blenderLoadMs=Math.round(performance.now()-tB)
}catch(err){
 console.warn('Blender pack unavailable, using original:',err.message)
}

if(pack.pack!=='nl-121100-487100'){
 $('city').textContent=pack.pack
 $('area').textContent='Nederland · RD　'
}
const buildings=pack.buildings
$('count').textContent=buildings.length+' 栋　/　200 m × 200 m'
const renderer=new T.WebGLRenderer({antialias:true})
document.body.append(renderer.domElement)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
renderer.shadowMap.autoUpdate=false
renderer.shadowMap.needsUpdate=true

// WebGL2 GPU timer query (when supported)
const gl=renderer.getContext()
const gpuExt=gl.getExtension('EXT_disjoint_timer_query_webgl2')
let gpuSamples=[],gpuPending=[],gpuCurrent=null,frameIntervals=[],lastFrameT=0
function resetPerf(){
 gpuSamples=[];frameIntervals=[];lastFrameT=0
 gpuPending.forEach(q=>gl.deleteQuery(q));gpuPending=[];gpuCurrent=null
}
function beginPerf(now){
 if(lastFrameT)frameIntervals.push(now-lastFrameT)
 lastFrameT=now
 if(frameIntervals.length>360)frameIntervals.shift()
 if(!gpuExt)return
 if(gl.getParameter(gpuExt.GPU_DISJOINT_EXT))resetPerf()
 while(gpuPending.length&&gl.getQueryParameter(gpuPending[0],gl.QUERY_RESULT_AVAILABLE)){
  const q=gpuPending.shift()
  gpuSamples.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
  if(gpuSamples.length>360)gpuSamples.shift()
  gl.deleteQuery(q)
 }
 if(gpuPending.length<6){
  gpuCurrent=gl.createQuery()
  gl.beginQuery(gpuExt.TIME_ELAPSED_EXT,gpuCurrent)
 }
}
function endPerf(){
 if(!gpuCurrent)return
 gl.endQuery(gpuExt.TIME_ELAPSED_EXT)
 gpuPending.push(gpuCurrent);gpuCurrent=null
}
function quantile(a,p){
 if(!a.length)return null
 const s=[...a].sort((x,y)=>x-y)
 return s[Math.min(s.length-1,Math.floor(p*s.length))]
}

const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.12,1400)
scene.background=new T.Color('#c5dce9')
scene.fog=new T.FogExp2('#cfdee6',.00115)
const controls=new OrbitControls(camera,renderer.domElement)
controls.maxPolarAngle=Math.PI/2-.006
controls.maxDistance=570
controls.minDistance=2
controls.screenSpacePanning=false
function resize(){
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight)
}
onresize=resize;resize()
const sun=new T.DirectionalLight('#ffe3bd',2.25)
sun.position.set(-125,172,89)
sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-185,right:185,top:185,bottom:-185,far:550})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.055;sun.shadow.bias=-.00042
scene.add(sun,new T.HemisphereLight('#dcf0ff','#f7e1d8',1.48))
const geo=(pos)=>{
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.computeVertexNormals()
 return g
}
function draw(g,color,y=0){
 const m=new T.Mesh(g,new T.MeshLambertMaterial({color,side:T.DoubleSide}))
 m.position.y=y;m.receiveShadow=true;scene.add(m);return m
}
const ground=draw(new T.BoxGeometry(280,3,300),'#c4c2af',-1.6)
ground.position.z=-9
const paints={waterdeel:'#518fa0',begroeidterreindeel:'#8fa562',ondersteunendwegdeel:'#a6ae8a',overbruggingsdeel:'#bfaf99',voetpad:'#deceba','rijbaan lokale weg':'#989698',parkeervlak:'#aaa598',inrit:'#b3a797',fietspad:'#ba7462','OV-baan':'#afa593'}
Object.entries(surface.triangles).forEach(([key,points],i)=>draw(geo(points.flat()),paints[key]||0xb5afa5,i*.009-.065))
let seed=541
const rand=()=> (seed=seed*16807%2147483647)/2147483647
const tmp=new T.Object3D()
function forest(g,palette,canopy){
 const mesh=new T.InstancedMesh(g,new T.MeshLambertMaterial(),surface.trees.length)
 surface.trees.forEach(([x,z],i)=>{
  const scale=1+(i%7)*.11
  tmp.position.set(x,(canopy?5.6:2.2)*scale,z)
  tmp.scale.set(scale,scale*(canopy?1.25:1),scale)
  tmp.rotation.y=rand()*6
  tmp.updateMatrix()
  mesh.setMatrixAt(i,tmp.matrix)
  mesh.setColorAt(i,new T.Color(palette[i%palette.length]))
 })
 mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh)
}
forest(new T.CylinderGeometry(.14,.25,5,6),['#77594c'],false)
forest(new T.DodecahedronGeometry(2.65,0),['#87a451','#66934a','#9ca949','#659369'],true)
const roof=['#98594c','#526573','#bd6849','#956454','#707079','#bb7654']
const wall=['#b97962','#dec4a3','#e4d5ba','#a8705c','#d49372','#eee1c8','#b57c63']
const pointer=new T.Vector2(),ray=new T.Raycaster()
let mode='play',dirty=false
let selected=null,draft=null,district,detail=true,facade=true,walk=false,lodMode=0
let variant=(params.get('v')==='orig'||!blenderPack)?'orig':'blender'

const material=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true})
// Unified shader supporting both original procedural windows (facade=1) and
// Blender-refined semantic glass Fresnel sheen (sem=4) in ONE draw call.
material.onBeforeCompile=s=>{
 s.vertexShader='attribute float facade; attribute float sem; varying float f; varying float sm; varying vec3 p; varying vec3 n;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
 f=facade;sm=sem;p=position;n=normal;`)
 s.fragmentShader='varying float f; varying float sm; varying vec3 p; varying vec3 n;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
 if(f>.5 && abs(n.y)<.18 && p.y>.35){
  vec2 uv=vec2(dot(p.xz,normalize(vec2(n.z,-n.x)))/2.65,p.y/3.45);
  vec2 q=abs(fract(uv)-.5);
  float dist=length(cameraPosition-p);
  float edge=max(q.x-.239,q.y-.302);
  vec3 pane=vec3(.075,.133,.159)+.06*fract(floor(uv.x)*.785+floor(uv.y)*.312);
  float frame=max(step(-.036,edge),1.-step(.014,min(q.x,q.y)));
  vec3 windows=mix(pane,vec3(.88,.81,.69),frame);
  diffuseColor.rgb=mix(diffuseColor.rgb,windows,(1.-smoothstep(-.045,.045,edge))*(1.-smoothstep(115.,315.,dist)));
  diffuseColor.rgb*=.76+.24*smoothstep(0.,2.,p.y);
 }
 // Subtle sky sheen on physical Blender glass panes (sem == 4)
 if(sm>3.5 && sm<4.5){
  vec3 vdir=normalize(cameraPosition-p);
  float fres=pow(1.-clamp(abs(dot(normalize(n),vdir)),0.,1.),2.2);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.78,.90),.28+.38*fres);
 }
 // Very subtle ground contact warmth gradient on Blender walls
 if(sm>-0.1 && sm<0.5 && f<.5 && p.y<2.0){
  diffuseColor.rgb*=.92+.08*smoothstep(0.,2.,p.y);
 }`)
}

for(const b of buildings){
 b.history=historyFor(b.id)
 b.original={}
 b.paint=roof[Math.floor(rand()*roof.length)]
 b.brick=wall[Math.floor(rand()*wall.length)]
 const bmEntry=blenderPack?.byId.get(b.id)
 b.blenderWall=bmEntry?.wall||b.brick
 b.blenderRoof=bmEntry?.roof||b.paint
}
for(const [lvl,buf] of [['2.2',near],['1.2',far]]){
 let start=0
 for(const b of buildings){
  const n=b.lod[lvl].reduce((a,c)=>a+c)*3
  b.original[lvl]=buf.subarray(start,start+n)
  start+=n
 }
 if(start!==buf.length)throw Error('LOD range error')
}
const current=b=>b.history.at(-1)||{height:100,color:variant==='blender'?b.blenderRoof:b.paint}
const tint=new T.Color('#5edee6')
const tmpCol=new T.Color()

function makeOriginal(b,lvl,edit,relative=false){
 const vertices=edit.vertices||b.original[lvl]
 const g=geo(vertices),p=g.attributes.position
 const colors=new Float32Array(p.count*3),flags=new Float32Array(p.count),sems=new Float32Array(p.count)
 const [walls,roofs]=b.lod[lvl]
 const a=new T.Color(variant==='blender'&&!detail?b.blenderWall:b.brick)
 const r=new T.Color(edit.color)
 for(let i=0;i<p.count;i++){
  const isRoof=edit.vertices?g.attributes.normal.getY(i)>.35:i>=walls&&i<walls+roofs
  const c=(isRoof?r:a)
  c.toArray(colors,i*3)
  if(!relative&&selected===b){
   colors[i*3]=.53*colors[i*3]+.47*tint.r
   colors[i*3+1]=.53*colors[i*3+1]+.47*tint.g
   colors[i*3+2]=.53*colors[i*3+2]+.47*tint.b
  }
  flags[i]=!relative&&facade&&detail&&!edit.vertices&&i<walls?1:0
  sems[i]=isRoof?1:0
 }
 g.setAttribute('color',new T.BufferAttribute(colors,3))
 g.setAttribute('facade',new T.BufferAttribute(flags,1))
 g.setAttribute('sem',new T.BufferAttribute(sems,1))
 g.scale(1,edit.height/100,1)
 if(relative)g.translate(-b.anchor[0],0,-b.anchor[2])
 return g
}

function makeBlender(b,edit){
 const meta=blenderPack.byId.get(b.id)
 if(!meta||!meta.vert_count)return makeOriginal(b,'2.2',edit,false)
 const off=meta.vert_offset,cnt=meta.vert_count
 const posSlice=blenderPack.pos.subarray(off*3,(off+cnt)*3)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(new Float32Array(posSlice),3))
 g.computeVertexNormals()
 const colors=new Float32Array(cnt*3)
 const flags=new Float32Array(cnt)
 const sems=new Float32Array(cnt)
 const colSrc=blenderPack.col
 const semSrc=blenderPack.sem
 const isSel=selected===b
 for(let i=0;i<cnt;i++){
  // Convert sRGB uint8 vertex colors to linear for Three.js shader pipeline
  tmpCol.setRGB(colSrc[(off+i)*3]/255,colSrc[(off+i)*3+1]/255,colSrc[(off+i)*3+2]/255,T.SRGBColorSpace)
  let r=tmpCol.r,gr=tmpCol.g,bl=tmpCol.b
  if(isSel){
   r=.53*r+.47*tint.r;gr=.53*gr+.47*tint.g;bl=.53*bl+.47*tint.b
  }
  colors[i*3]=r;colors[i*3+1]=gr;colors[i*3+2]=bl
  flags[i]=0 // Physical Blender windows — never double-draw shader windows!
  sems[i]=semSrc[off+i]
 }
 g.setAttribute('color',new T.BufferAttribute(colors,3))
 g.setAttribute('facade',new T.BufferAttribute(flags,1))
 g.setAttribute('sem',new T.BufferAttribute(sems,1))
 if(edit.height!==100)g.scale(1,edit.height/100,1)
 return g
}

function make(b,lvl,edit,relative=false){
 if(!relative&&variant==='blender'&&detail&&blenderPack&&!edit.vertices&&!(b.history.length&&edit.color!==b.blenderRoof&&edit.color!==b.paint)){
  return makeBlender(b,edit)
 }
 return makeOriginal(b,lvl,edit,relative)
}

function updateVariantButtons(){
 const origBtn=$('variantOrig'),blBtn=$('variantBlender')
 if(origBtn)origBtn.classList.toggle('on',variant==='orig')
 if(blBtn){
  blBtn.classList.toggle('on',variant==='blender')
  blBtn.disabled=!blenderPack
 }
}

function rebuild(){
 if(district){scene.remove(district);district.geometry.dispose()}
 let end=0
 const parts=buildings.map(b=>{
  const ed=selected===b?draft:current(b)
  const g=make(b,detail?'2.2':'1.2',ed)
  end+=g.attributes.position.count/3;b.end=end;return g
 })
 district=new T.Mesh(mergeGeometries(parts),material)
 district.castShadow=district.receiveShadow=true
 scene.add(district)
 renderer.shadowMap.needsUpdate=true
 $('facade').classList.toggle('on',facade&&detail&&variant==='orig')
 $('facade').disabled=variant==='blender'
 updateVariantButtons()
}
function message(text){$('status').textContent=text}
function select(b){
 dirty=false;selected=b;$('close').parentElement.hidden=!b
 $('pick').hidden=mode!=='edit'||!!b
 if(b){
  draft={...current(b)}
  $('name').textContent=b.id.split('.').at(-1)
  $('meta').textContent=(b.year||'—')+' 年　·　占地 '+b.area+' m²　·　'+b.parts.length+' 部件'
  $('color').value=draft.color;$('height').value=draft.height;$('ratio').value=draft.height+'%'
  const srcLabel=draft.vertices?'自定义模型':(variant==='blender'&&blenderPack?'Blender 精修（程序化门窗）':'3DBAG 原始几何')
  message('本地修订 '+b.history.length+' 版　·　'+srcLabel)
 }
 rebuild()
}
$('color').oninput=()=>{dirty=true;draft.color=$('color').value;rebuild()}
$('height').oninput=()=>{dirty=true;draft.height=+$('height').value;$('ratio').value=draft.height+'%';rebuild()}
function discard(){return !dirty||confirm('离开会丢弃未保存的建筑草稿。继续吗？')}
$('close').onclick=()=>{if(discard())select(null)}
$('undo').onclick=()=>select(selected)
function commit(history){
 try{persist(selected.id,history);selected.history=history;select(selected)}
 catch{message('浏览器存储不足，修订未写入')}
}
$('save').onclick=()=>commit([...selected.history,draft])
$('back').onclick=()=>{if(selected.history.length)commit(selected.history.slice(0,-1));else message('已经是源版本')}
$('export').onclick=()=>exportModel(selected,makeOriginal(selected,'2.2',draft,true)).catch(e=>message(e.message))
$('upload').onclick=()=>$('file').click()
$('file').onchange=async e=>{
 const f=e.target.files[0],b=selected
 e.target.value=''
 if(!f)return
 try{
  const vertices=await importModel(f,b)
  if(selected!==b||mode!=='edit')return
  dirty=true
  draft={...draft,height:100,vertices}
  $('height').value=100;$('ratio').value='100%'
  message('已通过基础检查，统一配色预览中，请保存修订')
  rebuild()
 }catch(err){message(err.message)}
}
let down
renderer.domElement.addEventListener('pointerdown',e=>down=[e.clientX,e.clientY])
renderer.domElement.addEventListener('pointerup',e=>{
 if(mode!=='edit'||clean()||menuOpen()||!down||e.button||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return
 pointer.set(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight)
 camera.updateMatrixWorld();ray.setFromCamera(pointer,camera)
 const hit=ray.intersectObject(district)[0]
 const b=hit?buildings.find(b=>b.end>hit.faceIndex):null
 if(b!==selected&&discard())select(b)
})
function view(position,target,street=false){
 walk=street;controls.minDistance=walk?1:2;controls.maxDistance=walk?1:570;camera.fov=walk?67:42;camera.updateProjectionMatrix();controls.enablePan=!walk
 controls.maxPolarAngle=walk?2.9:Math.PI/2-.006
 camera.position.fromArray(position);controls.target.fromArray(target);controls.update()
 $('walk').classList.toggle('on',walk);$('home').classList.toggle('on',!walk)
 $('title').textContent=walk?'街面漫游':'街区全景'
 $('hint').textContent=walk?'WASD 移动，拖动鼠标环视。按 V 回到街区全景。':'拖动旋转，右键平移，滚轮缩放。按 V 进入街面。'
 $('nextView').textContent=walk?'街区全景':'街面漫游'
 $('area').textContent=walk?'街面漫游 · WASD 移动':'中心区'
 reveal()
}
$('home').onclick=()=>view([-139,146,173],[-5,7,10])
$('walk').onclick=()=>{const [x,y,z]=pack.spawn;view(pack.spawn,[x+.145,y+.175,z-.989],true)}
$('focus').onclick=()=>{const [x,,z]=selected.anchor;view([x-24,38,z+34],[x+6,7,z])}
$('lod').onclick=()=>{lodMode=(lodMode+1)%3;lodText()}
function lodText(){$('lod').textContent=['自动 LOD','锁定 2.2','锁定 1.2'][lodMode]}
$('facade').onclick=()=>{facade=!facade;rebuild()}
$('variantOrig').onclick=()=>{if(variant!=='orig'){variant='orig';resetPerf();rebuild()}}
$('variantBlender').onclick=()=>{if(blenderPack&&variant!=='blender'){variant='blender';resetPerf();rebuild()}}

const keys=new Set()
const menuOpen=()=>!$('menu').hidden
const clean=()=>document.body.classList.contains('clean')
let timer
function reveal(){
 clearTimeout(timer)
 document.body.classList.remove('quiet')
 $('place').hidden=mode!=='play'
 if(mode==='play')timer=setTimeout(()=>document.body.classList.add('quiet'),4600)
}
function menu(show){
 keys.clear()
 controls.enabled=!show
 $('menu').hidden=!show
 if(show)$('resume').focus()
 else {document.activeElement.blur();reveal()}
}
function change(next){
 if(mode==='edit'&&selected){
  if(!discard())return
  select(null)
 }
 if(mode==='debug'){
  lodMode=0;facade=true;lodText();rebuild()
 }
 mode=next
 document.body.dataset.mode=next
 $('debug').hidden=next!=='debug'
 $('modebar').hidden=next==='play'
 $('modeName').textContent=next==='edit'?'开发模式':'渲染调试'
 $('pick').hidden=next!=='edit'
 $('actions').hidden=next!=='play'
 if(next==='debug'){start=performance.now();frames=0;resetPerf();$('perf').textContent='采样中…'}
 menu(false)
}
$('open').onclick=()=>menu(true)
$('resume').onclick=()=>menu(false)
$('exit').onclick=()=>change('play')
$('edit').onclick=()=>change('edit')
$('inspect').onclick=()=>change('debug')
for(const id of ['home','walk'])$(id).addEventListener('click',()=>menu(false))
$('switch').onclick=()=>$(walk?'home':'walk').click()
$('hide').onclick=()=>{menu(false);document.body.classList.toggle('clean')}
window.addEventListener('pointermove',e=>{
 if(mode==='play'&&!menuOpen()&&!clean()&&e.clientY>innerHeight-95)reveal()
})
window.addEventListener('keydown',e=>{
 if(e.altKey||e.ctrlKey||e.metaKey)return
 if(['F2','F3'].includes(e.code))e.preventDefault()
 if(e.repeat)return
 if(e.code==='Escape'){
  if(clean())$('hide').click()
  else if(menuOpen())menu(false)
  else if(mode!=='play')change('play')
  else menu(true)
  return
 }
 if(e.code==='KeyH'){$('hide').click();return}
 if(clean())return
 if(e.code==='F2'||e.code==='F3'){
  const next=e.code==='F2'?'edit':'debug'
  change(mode===next?'play':next);return
 }
 if(menuOpen())return
 if(e.code==='KeyV')$('switch').click()
 keys.add(e.code)
})
window.addEventListener('keyup',e=>keys.delete(e.code))
window.addEventListener('blur',()=>keys.clear())
rebuild();$('home').click();lodText()
const initialLoadMs=Math.round(performance.now()-tLoadStart)

// Expose clean debug/benchmark hook for automated testing (no side effects on play UI)
window.__wsDebug={
 setVariant(v){if(v==='blender'&&!blenderPack)return false;variant=v;resetPerf();rebuild();return true},
 getVariant:()=>variant,
 setLodMode(m){lodMode=m;lodText();const next=lodMode?lodMode===1:controls.getDistance()<(detail?310:280);detail=next;resetPerf();rebuild()},
 setView(pos,tgt,street=false){view(pos,tgt,street);resetPerf()},
 setFacade(on){facade=!!on;rebuild()},
 resetPerf,
 stats(){
  const info=renderer.info.render
  const glDebug=gl.getExtension('WEBGL_debug_renderer_info')
  return {
   variant,
   detail,
   lod:detail?'2.2':'1.2',
   calls:info.calls,
   triangles:info.triangles,
   initialLoadMs,
   blenderLoadMs,
   hasBlender:!!blenderPack,
   frameMedMs:quantile(frameIntervals,.5),
   frameP95Ms:quantile(frameIntervals,.95),
   frameSamples:frameIntervals.length,
   gpuMedMs:quantile(gpuSamples,.5),
   gpuP95Ms:quantile(gpuSamples,.95),
   gpuSamples:gpuSamples.length,
   gpuRenderer:glDebug?gl.getParameter(glDebug.UNMASKED_RENDERER_WEBGL):'unknown',
   pixelRatio:renderer.getPixelRatio(),
   viewport:[innerWidth,innerHeight],
   buildingCount:buildings.length,
  }
 },
}

const dir=new T.Vector3(),v=new T.Vector3()
let last=performance.now(),start=last,frames=0
renderer.setAnimationLoop(now=>{
 const dt=Math.min(.05,(now-last)/1e3);last=now
 if(walk&&!menuOpen()){
  camera.getWorldDirection(dir);dir.y=0;dir.normalize()
  v.crossVectors(dir,camera.up).multiplyScalar(keys.has('KeyD')-keys.has('KeyA'))
  v.addScaledVector(dir,keys.has('KeyW')-keys.has('KeyS')).normalize().multiplyScalar(dt*6)
  controls.target.add(v);camera.position.add(v)
 }
 controls.update()
 if(walk){controls.target.y+=1.65-camera.position.y;camera.position.y=1.65}
 const next=lodMode?lodMode===1:controls.getDistance()<(detail?310:280)
 if(next!==detail){detail=next;rebuild()}
 beginPerf(now)
 renderer.render(scene,camera)
 endPerf()
 frames++
 if(mode==='debug'&&now-start>600){
  const info=renderer.info.render
  const p95=quantile(frameIntervals,.95)
  const gmed=quantile(gpuSamples,.5)
  const vLabel=variant==='blender'?'Blender':'原版'
  $('perf').textContent=
   vLabel+' · LOD '+(detail?'2.2':'1.2')+'　'+Math.round(frames*1000/(now-start))+' FPS\n'+
   info.calls+' 绘制　'+info.triangles.toLocaleString()+' 面\n'+
   '帧 P95 '+(p95!==null?p95.toFixed(2):'—')+' ms · GPU '+(gmed!==null?gmed.toFixed(2):'—')+' ms'
  frames=0;start=now
 }
})
