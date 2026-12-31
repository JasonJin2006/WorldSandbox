import {walkers} from './crowd.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {meter} from './meter.js'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const renderer=new T.WebGLRenderer({antialias:true})
document.body.append(renderer.domElement)
renderer.shadowMap.type=T.PCFShadowMap
const camera=new T.PerspectiveCamera(48,1,.12,165)
const controls=new OrbitControls(camera,renderer.domElement)
controls.maxPolarAngle=Math.PI/2-.008
controls.minDistance=1
controls.maxDistance=55
controls.enablePan=false
function home(){
 camera.position.set(1,2.2,20)
 controls.target.set(0,3.45,0)
 controls.update()
}
home()
function resize(){
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5)*Number(document.querySelector("#scale").value))
 renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight
 camera.setViewOffset(innerWidth,innerHeight,innerWidth>960&&!document.body.classList.contains('clean')?130:0,0,innerWidth,innerHeight)
}
document.querySelector("#scale").onchange=()=>{resize();perf.reset()};onresize=resize
resize()
const fields=[
 ['树冠','棱角','圆润','多层簇状'],
 ['建筑','纯色','细砂墙面','细砂 + 装饰'],
 ['地面','纯色','规则砖缝','斑驳石砖'],
 ['光照','基础','实时阴影','阴影 + 接触暗部'],
 ['色调','清新','暖秋','鲜明'],
 ['着色','平面','平滑','卡通分阶']]
const presets=[['简约',0,0,0,1,0,0],['均衡',2,2,2,2,0,1],['漫画',2,2,1,1,2,2]]
const selects=fields.map(([label,...values])=>{
 const row=document.createElement('label')
 row.textContent=label
 const select=document.createElement('select')
 values.forEach(v=>select.add(new Option(v)))
 row.append(select)
 document.querySelector('#settings').append(row)
 select.onchange=build
 return select
})
const buttons=presets.map(([name,...values],i)=>{
 const b=document.createElement('button')
 b.textContent=(i+1)+' '+name
 b.onclick=()=>{selects.forEach((s,j)=>s.selectedIndex=values[j]);build()}
 document.querySelector('nav').append(b)
 return b
})
function texture(w,h,paint){
 const c=document.createElement('canvas')
 c.width=w;c.height=h
 paint(c.getContext('2d'))
 const t=new T.CanvasTexture(c)
 t.colorSpace=T.SRGBColorSpace
 t.wrapS=t.wrapT=T.RepeatWrapping
 t.anisotropy=4
 return t
}
const version=document.querySelector('#version'),people=document.querySelector('#people')
const perf=meter(renderer)
let scene,animate
version.onchange=people.onchange=build
function build(){
 const enhanced=!version.selectedIndex
 perf.reset()
 renderer.shadowMap.autoUpdate=!enhanced
 renderer.shadowMap.needsUpdate=true
 const values=selects.map(s=>s.selectedIndex)
 buttons.forEach((b,i)=>b.classList.toggle('on',values.join()==presets[i].slice(1).join()))
 const [tree,detail,paving,light,tone,shader]=values
 if(scene)scene.traverse(o=>{
  o.dispose?.()
  o.geometry?.dispose()
  o.material?.map?.dispose()
  o.material?.gradientMap?.dispose()
  o.material?.dispose()
 })
 scene=new T.Scene()
 let seed=772
 const rand=()=> (seed=seed*16807%2147483647)/2147483647
 const sky=['#96cdf6','#f5d6ad','#6ac6ff'][tone]
 scene.background=new T.Color(sky)
 scene.fog=new T.FogExp2(tone===1?0xffe5cc:0xd6eafa,.019)
 scene.add(new T.HemisphereLight(0xfffaff,0xe2d5c4,1.66))
 const sun=new T.DirectionalLight(tone===1?0xffd999:0xffefd6,2.05)
 sun.position.set(-19,26,15)
 renderer.shadowMap.enabled=!!light
 sun.castShadow=!!light
 Object.assign(sun.shadow.camera,{left:-27,right:27,top:26,bottom:-26,far:90})
 sun.shadow.camera.setViewOffset(innerWidth,innerHeight,innerWidth>960&&!document.body.classList.contains('clean')?130:0,0,innerWidth,innerHeight)
 sun.shadow.mapSize.set(2048,2048)
 sun.shadow.normalBias=.035
 sun.shadow.bias=-.00025
 scene.add(sun)
 if(enhanced){
  scene.fog.density=.012
  const hemi=scene.children[0]
  hemi.color.set(0xc0d7ff);hemi.groundColor.set(0xf6d5bd);hemi.intensity=1.48
  sun.position.set(-21,29,21);sun.intensity=2.65
  sun.shadow.camera.clearViewOffset()
  const skyMesh=new T.Mesh(new T.SphereGeometry(120,24,14),new T.ShaderMaterial({
   side:T.BackSide,depthWrite:false,
   uniforms:{top:{value:new T.Color(tone===1?'#f8b677':'#438ef3')}},
   vertexShader:'varying float v; void main(){ v=position.y/120.;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}',
   fragmentShader:`varying float v;uniform vec3 top; void main(){
    gl_FragColor=vec4(mix(vec3(.78,.91,1.),top,smoothstep(-.12,.53,v)),1.);
    #include <colorspace_fragment>
   }`
  }))
  skyMesh.renderOrder=-1
  scene.add(skyMesh)
 }
 // Batch repeated geometry and materials into instanced draws.
 const cube=new T.BoxGeometry(), ball=new T.IcosahedronGeometry(1,tree===1?2:1)
 if(shader)ball.attributes.normal.copy(ball.attributes.position)
 const crown=new T.IcosahedronGeometry(1,tree===0?0:1)
 const pos=crown.attributes.position
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
  const f=1+.14*Math.sin(x*12+y*8+z*4)
  pos.setXYZ(i,x*f,y*f,z*f)
 }
 crown.computeVertexNormals()
 if(tree===1)crown.attributes.normal.copy(pos)
 const bevel=new RoundedBoxGeometry(1,1,1,1,.045)

 const trunk=new T.CylinderGeometry(.72,1,1,8)
 const batches=new Map(), mats=new Map(), obj=new T.Object3D()
 const gradient=new T.DataTexture(new Uint8Array([24,24,24,255,120,120,120,255,255,255,255,255]),3,1)
 gradient.minFilter=gradient.magFilter=T.NearestFilter
 gradient.needsUpdate=true
 function mat(color,map){
  const key=color+':'+map?.uuid
  if(!mats.has(key))mats.set(key,shader===2?new T.MeshToonMaterial({color,map:map||null,gradientMap:gradient}):new T.MeshLambertMaterial({color,map:map||null}))
  return mats.get(key)
 }
 function put(g,m,x,y,z,w,h,d,angle=0){
  if(!m.isMaterial)m=mat(m)
  if(enhanced&&g===cube&&Math.abs(z)<.1&&w<9&&d<3&&h>.08&&!m.map)g=bevel
  const k=g.id+'-'+m.id
  if(!batches.has(k))batches.set(k,{g,m,items:[]})
  obj.position.set(x,y,z);obj.scale.set(w,h,d);obj.rotation.set(0,0,angle);obj.updateMatrix()
  batches.get(k).items.push(obj.matrix.clone())
 }
 const box=(...a)=>put(cube,...a)
 const lawn=['#89b961','#c9ac66','#9bc851'][tone]
 box(lawn,0,-.15,0,180,.25,180)
 const road=texture(512,512,c=>{
  c.fillStyle=enhanced?'#c8bfb6':'#b2aaa0';c.fillRect(0,0,512,512)
  for(let j=0;j<12;j++)for(let i=-1;i<8;i++){
   const v=paving===2?(enhanced?213+Math.floor(rand()*7):201+Math.floor(rand()*16)):211
   c.fillStyle='rgb('+v+','+(v-4)+','+(v-10)+')'
   c.fillRect(i*64+j%2*32,j*512/12,63,42)
  }
  if(paving===2)for(let i=0;i<32000;i++)c.fillStyle=enhanced?'#55473806':'#55473818',c.fillRect(rand()*512,rand()*512,2,2)
 })
 road.repeat.set(2,24)
 box(paving?mat(0xffffff,road):'#cec7bc',0,-.05,0,12,.1,144)
 for(const s of [-1,1])box('#e3dccb',s*6,.055,0,.22,.16,144)
 const plaster=texture(256,256,c=>{
  c.fillStyle='white';c.fillRect(0,0,256,256)
  for(let i=0;i<14000;i++)c.fillStyle='#66544216',c.fillRect(rand()*256,rand()*256,2,2)
 })
 const wall=mat('#fff6e5',detail?plaster:null), trim='#f8f0e5',base='#b5aaa1'
 // Three open arched bays, drawn as true extrusions.
 function bay(x,w,h,r,spring){
  const a=w/2,p=a-r
  const shape=new T.Shape()
  shape.moveTo(-a,0);shape.lineTo(-r,0);shape.lineTo(-r,spring)
  shape.absarc(0,spring,r,Math.PI,0,true)
  shape.lineTo(r,0);shape.lineTo(a,0);shape.lineTo(a,h);shape.lineTo(-a,h)
  put(new T.ExtrudeGeometry(shape,{depth:1.45,bevelEnabled:false,curveSegments:18}),wall,x,0,-.725,1,1,1)
  for(const [y,t,e] of [[h,.19,.38],[h-.23,.13,.21],[h-.42,.11,.1],[h+.19,.21,.08]])
   box(trim,x,y,0,w+e,t,1.55+e)
  for(const s of [-1,1]){
   const px=x+s*(r+p/2)
   box(base,px,.32,0,p+.07,.64,1.72)
   box(trim,px,.71,0,p+.12,.14,1.84)
   box(trim,px,spring,0,p+.13,.17,1.86)
   if(detail===2){
    box(trim,px,h/2+.25,0,p*.74,h-.8,1.63)
    box(trim,px,h-.73,0,p*.9,.21,1.8)
   }
  }
  if(detail===2)for(const s of [-1,1]){
   put(new T.RingGeometry(r,r+.22,36,1,0,Math.PI),trim,x,spring,s*.75,1,1,1)
   box(trim,x,spring+r+.09,s*.8,.38,.48,.18)
  }
 }
 bay(0,6.2,7.55,2.16,3.28)
 for(const s of [-1,1])bay(s*5.2,4.2,5.56,1.36,2.52)
 box(wall,0,7.98,0,5.6,.51,1.48)
 box(trim,0,8.27,0,5.86,.14,1.74)
 box(base,0,6.47,0,3.32,1.13,1.62)
 const sign=texture(768,224,c=>{
  c.fillStyle='#f8edda';c.fillRect(0,0,768,224)
  c.fillStyle='#28211e';c.font='bold 172px KaiTi,STKaiti,serif';c.textAlign='center'
  c.fillText('園 華 清',384,171)
 })
 box(mat(0xffffff,sign),0,6.47,0,3.2,1.01,1.66)
 const leaves=[['#498552','#639849','#83ae51','#357055'],['#b55b33','#d48632','#efb642','#a84929'],['#348352','#5cac42','#93ce43','#237660']][tone]
 if(enhanced&&tone===0)leaves.splice(0,4,'#598937','#75ad39','#a0c847','#37724a')
 // Close the vista with a distant grove and a brick teaching building.
 box('#ad6652',0,4,-43,30,8,6)
 box('#e3dbca',0,8,-43,31,.46,7)
 for(let x=-13;x<=13;x+=2)for(let y=1;y<8;y+=3)
  box('#456274',x,y+1,-39.95,1.05,1.72,.14)
 for(let i=0;i<22;i++){
  const x=(i%2?1:-1)*(6.4+3*Math.sin(i*2.45)),z=-32+Math.cos(i*1.71)*4
  put(trunk,'#645241',x,2.4,z,.24,5,.24)
  put(enhanced?crown:ball,leaves[i%4],x,5+Math.sin(i)*1.4,z,2.7,2.9,2.35,i)
 }
 const shade=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:texture(128,128,c=>{
  const g=c.createRadialGradient(64,64,0,64,64,64)
  g.addColorStop(0,'#301a0f80');g.addColorStop(1,'#301a0f00')
  c.fillStyle=g;c.fillRect(0,0,128,128)
 })})
 const plane=new T.PlaneGeometry()
 plane.rotateX(-Math.PI/2)
 function contact(x,z,w,d,y=.012){if(light===2)put(plane,shade,x,y,z,w,1,d)}
 for(const x of [-7,-3,3,7])contact(x,0,4,4,.024)
 for(const s of [-1,1]){
  for(let i=0;i<26;i++){
   const x=s*(9.3+rand()*2+i%2*4),z=-56+i*3.65,h=6.4+rand()*2.4
   put(trunk,'#715442',x,h*.46,z,.34,h,.34)
   contact(x,z,5,5)
   for(const a of [-1,1])put(trunk,'#715442',x+a*.74,h*.72,z,.18,3,.18,-a*.58)
   const offset=rand()*5
   for(let j=0;j<(tree===2?(enhanced?7:10):1);j++){
    const t=j*2.4+offset,r=j?2.15:0,q=tree===2?(enhanced?2.12:1.87):3.3
    put(enhanced?crown:ball,leaves[enhanced?(j===0?2:j%3===1?3:j%2):(i+j)%4],x+r*Math.sin(t),h+(enhanced?(j===0?1.7:j%3===1?-.9:.55):(j?Math.sin(j*3.8):1.1)),z+r*Math.cos(t),q*1.2,q*.91,q,enhanced?.24*Math.sin(t):t)
   }
   if(i%2===0)for(let k=0;k<5;k++)put(enhanced?crown:ball,leaves[k%4],s*(6.9+k*.7),.38,z+.3*k,.86,.68,.9)
  }
  for(let z=-46;z<32;z+=24){
   box('#bf7056',s*21,5,z,10,10,20)
   for(let j=0;j<3;j++){
    box(trim,s*21,3.3*j+3.45,z,10.6,.22,20.6)
    for(let k=-8;k<=8;k+=2){
     box('#476277',s*15.95,2+j*3.3,z+k,.18,1.85,1.2)
     box(trim,s*15.89,1+j*3.3,z+k,.3,.13,1.43)
    }
   }
  }
  for(let z=-39;z<32;z+=15){
   const x=s*6.28
   put(trunk,'#253940',x,1.85,z,.083,3.7,.083)
   box('#253940',x,.32,z,.27,.64,.27)
   box('#253940',x,3.74,z,.42,.1,.42)
   box('#fff2bf',x,4,z,.35,.5,.35)
   box('#253940',x,4.29,z,.54,.1,.54)
   put(new T.ConeGeometry(.39,.27,4),'#253940',x,4.47,z,1,1,1)
  }
 }
 // Pedestrians give the arches a human scale.
 if(enhanced){
  walkers(scene,1,true)
  contact(-.78,10.6,1.4,1)
  const metal='#2e4550',wood='#b57342'
  const rim=new T.TorusGeometry(.34,.024,5,24)
  rim.rotateY(Math.PI/2)
  for(const x of [-5.1,-4.5]){
   const z=9+(x+5.1)*1.45
   for(const a of [-1,1])put(rim,metal,x,.36,z+a*.55,1,1,1)
   const bar=(y,z1,v,z2,c=metal)=>{
    const dir=new T.Vector3(0,v-y,z2-z1)
    const len=dir.length()
    const g=new T.CylinderGeometry(.023,.023,len,6)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()))
    put(g,c,x,(y+v)/2,z+(z1+z2)/2,1,1,1)
   }
   bar(.36,-.55,.96,-.32);bar(.36,.55,.82,.23);bar(.36,.55,.33,.1)
   bar(.33,.1,.86,.23);bar(.33,.1,.75,-.38,wood);bar(.74,-.38,.74,.2,wood)
   box(metal,x,.92,z+.23,.18,.075,.28)
   box(metal,x,.96,z-.32,.52,.05,.06)
   contact(x,z,.9,2.2)
  }
  for(const z of [6,-8,-17]){
   for(let j=0;j<4;j++)box(wood,5.45+j*.14,.52,z,.126,.07,2.2)
   for(let j=0;j<3;j++)box(wood,5.89,.76+j*.15,z,.07,.12,2.2)
   for(const a of [-1,1])box(metal,5.68,.24,z+a*.79,.48,.5,.08)
   contact(5.68,z,1.6,3.2)
  }
 }
 animate=+people.value?walkers(scene,+people.value):null
 if(!enhanced)for(const [x,z,coat] of [[-2.7,5,'#2c4963'],[.43,-6,'#af5934'],[1.3,-7,'#e4c59a']]){
  contact(x,z,1.4,1)
  for(const s of [-1,1]){
   box('#46576a',x+s*.116,.46,z+s*.065,.18,.82,.21)
   box('#faf4df',x+s*.116,.072,z+s*.065-.045,.19,.14,.31)
   box(coat,x+s*.272,1.16,z,.14,.61,.2,s*.09)
   box('#e2ac82',x+s*.302,.82,z,.115,.16,.13)
  }
  box(coat,x,1.15,z,.46,.64,.315)
  put(ball,'#e2ac82',x,1.62,z,.168,.212,.175)
  put(ball,'#322b28',x,1.71,z+.035,.193,.159,.194)
  box('#bd8449',x,1.19,z+.208,.37,.455,.163)
  box('#986535',x,1.1,z+.29,.3,.17,.05)
 }
 for(const {g,m,items} of batches.values()){
  const mesh=new T.InstancedMesh(g,m,items.length)
  items.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
  mesh.castShadow=mesh.receiveShadow=m!==shade
  scene.add(mesh)
 }
}
buttons[1].click()
const keys=new Set()
document.querySelector('#reset').onclick=home
const toggle=()=>{document.body.classList.toggle('clean');resize()}
document.querySelector('#hide').onclick=toggle
window.addEventListener('keydown',e=>{
 keys.add(e.code)
 if(!e.repeat&&e.code==='KeyV'){version.selectedIndex=1-version.selectedIndex;build()}
 if(!e.repeat&&e.code==='KeyH')toggle()
 if(['1','2','3'].includes(e.key))buttons[+e.key-1].click()
})
window.addEventListener('keyup',e=>keys.delete(e.code))
window.addEventListener('blur',()=>keys.clear())
let last=performance.now(),start=last,frames=0
const forward=new T.Vector3(),move=new T.Vector3()
renderer.setAnimationLoop(now=>{
 const dt=Math.min(.05,(now-last)/1000);last=now
 camera.getWorldDirection(forward);forward.y=0;forward.normalize()
 move.crossVectors(forward,camera.up).multiplyScalar(keys.has('KeyD')-keys.has('KeyA'))
 move.addScaledVector(forward,keys.has('KeyW')-keys.has('KeyS')).normalize().multiplyScalar(dt*5)
 camera.position.add(move);controls.target.add(move)
 controls.update()
 animate?.(now*.001)
 perf.begin(now)
 renderer.render(scene,camera)
 perf.end()
 frames++
 if(now-start>650){
  const {calls,triangles}=renderer.info.render
  document.querySelector('#stats').textContent=Math.round(frames*1000/(now-start))+' FPS　'+calls+' 绘制　'+(triangles/10000).toFixed(1)+' 万三角形　'+perf.read()
  frames=0;start=now
 }
})



