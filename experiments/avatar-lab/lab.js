import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {actor} from './shape.js'
import {panels,defaults,models,titles,classify} from './warp.mjs'
const $=id=>document.getElementById(id)
const view=$('view'), msg=$('status')
let timer
function toast(s){msg.textContent=s;clearTimeout(timer);timer=setTimeout(()=>msg.textContent='',1800)}
const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
renderer.setPixelRatio(Math.min(devicePixelRatio,2))
view.append(renderer.domElement)
const scene=new T.Scene(),cam=new T.OrthographicCamera(-2,2,1,-1,.01,80)
scene.add(new T.HemisphereLight(0xffffff,0xc4c1bf,1.9))
for(const [x,y,z,power] of [[4,6,5,2.2],[-3,3,-2,1.45]]){
 const l=new T.DirectionalLight(0xfff9f1,power);l.position.set(x,y,z);scene.add(l)
}
const canvas=document.createElement('canvas');canvas.width=canvas.height=128
const ctx=canvas.getContext('2d'), gradient=ctx.createRadialGradient(64,64,0,64,64,64)
gradient.addColorStop(0,'#20242a50');gradient.addColorStop(1,'#20242a00')
ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
const shadow=new T.SpriteMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false})
const loader=new GLTFLoader()
const assets=await Promise.all([...models,'mixamo_anims'].map(f=>loader.loadAsync('/'+f+'.glb'))).catch(e=>{msg.textContent='无法加载本地模型';throw e})
const names={idle:'待机',walk:'行走',run:'跑步',wave:'挥手',seated:'坐姿',crouch:'蹲下',dance:'跳舞',clap:'鼓掌',jump:'跳跃',look_around:'环顾'}
const clips=Object.entries(names).map(([key,label],i)=>{
 $('motion').add(new Option(label,i))
 const c=assets.at(-1).animations.find(a=>a.name===key).clone()
 // Keep edited bone offsets. Imported translation/scale channels would reset them.
 c.tracks=c.tracks.filter(t=>t.name.endsWith('.quaternion'))
 for(const t of c.tracks)t.name=t.name.replaceAll(':','')
 return c
})
let sex=0, page='身体', compare=true, close=false, paused=false, yaw=0, zoom=1, crowd=false
const results=await fetch('results.json').then(r=>r.json())
const hairBank=assets.slice(0,6).map(a=>{
 let g
 a.scene.traverse(o=>{if(o.isSkinnedMesh&&classify(o)==='hair')g=o.geometry})
 return g
})
const configs=models.map(()=>defaults())
let goal=-1
$('goal').add(new Option('原型对照',-1))
titles.forEach((name,i)=>{
 $('source').add(new Option(name,i));$('goal').add(new Option(name,i))
})
function reference(){return goal<0?sex:goal}
function labels(){
 $('labels').innerHTML=crowd?'':(compare?'<span>'+(goal<0?'原型':'目标')+'　'+titles[reference()]+'</span>':'')+'<span>当前　'+titles[sex]+'</span>'
}
function describe(){
 const fit=results[sex+'-'+goal]
 $('fit').disabled=$('match').disabled=!fit||crowd
 $('blendRow').hidden=!fit||crowd
 const el=$('metrics')
 if(!fit||crowd){el.textContent=crowd?'点选人物继续编辑':'选右侧目标，比较源模型能否仅靠参数还原目标。';return}
 const terms=Object.entries(fit.values)
 const [key,val]=terms.find(([k,v])=>Math.abs(v)>.001)??['height',1]
 const amount=Math.round(configs[sex][key]/val*100)
 const same=amount>=0&&amount<=100&&terms.every(([k,v])=>Math.abs(configs[sex][k]-amount*v/100)<.00001)
 $('blend').value=same?amount:0
 $('amount').textContent=same?amount+'%':'手调'
 el.textContent=(same&&amount===100?'拟合结果':'参考值（非实时）')+' · 均距 mm　原始 → 仅身高 → 拟合'
 for(const [label,key] of [['身体含衣','body'],['面部皮肤','face']]){
   const line=document.createElement('div')
   line.textContent=label+'　'+fit[key].map(a=>a[0].toFixed(2)).join(' → ')
   el.append(line)
 }
}
let people=[],samples=[]
function roll(){
 const p=defaults()
 for(const k in p)if(p[k]!==null)p[k]=Math.random()*1.8-.9
 p.style=1+Math.floor(Math.random()*6)
 p.glasses=Math.random()<.33?.35:0
 const pick=a=>a[Math.floor(Math.random()*a.length)]
 p.shirt=pick(['#526e88','#a24c39','#efe6d4','#426057','#463b53','#939ba3'])
 p.pants=pick(['#2c3444','#60564a','#8693a7','#414144'])
 p.hair=pick(['#322627','#211e20','#784c31','#b29165'])
 return p
}
function rebuild(){
 for(const a of people){scene.remove(a.slot);a.dispose()}
 people=[];samples=[]
 for(let i=0;i<(crowd?24:2);i++){
   const id=crowd?i%6:i?sex:reference()
   const a=actor(assets[id].scene,id,clips,hairBank)
   a.slot=new T.Group()
   const shade=new T.Sprite(shadow);shade.scale.set(.9,.13,1)
   a.slot.add(shade,a.group);scene.add(a.slot)
   if(crowd)samples.push(roll())
   if(crowd||i)a.apply(crowd?samples[i]:configs[sex])
   a.play(crowd?0:+$('motion').value)
   people.push(a)
 }
 $('crowd').textContent=crowd?'返回编辑':'群像 × 24'
 $('motion').disabled=crowd
 $('fields').inert=crowd
 $('fields').style.opacity=crowd?.35:1
 for(const id of ['save','download','pause'])$(id).disabled=crowd
 document.querySelector('small').textContent=crowd?'点击任一人物继续编辑':'拖动旋转　滚轮缩放'
 labels()
}
function edit(){
 if(crowd){crowd=false;rebuild();controls()}
 people[1].apply(configs[sex]);describe()
}
function controls(){
 $('source').value=sex;$('goal').value=goal;describe()
 const p=configs[sex]
 const nav=document.querySelector('nav');nav.replaceChildren()
 for(const title of Object.keys(panels)){
   const button=document.createElement('button');button.textContent=title
   button.classList.toggle('on',title===page)
   button.onclick=()=>{page=title;focus(title==='面部');controls()}
   nav.append(button)
 }
 const fields=$('fields');fields.replaceChildren()
 for(const [k,name] of Object.entries(panels[page])){
   const label=document.createElement('label'),input=document.createElement('input'),output=document.createElement('output')
   label.append(name,input,output);fields.append(label)
   if(k==='style'){
     const select=document.createElement('select')
     select.add(new Option('原发型',0))
     titles.forEach((name,i)=>select.add(new Option(name,i+1)))
     select.value=p.style
     select.onchange=()=>{p.style=+select.value;edit()}
     input.replaceWith(select);continue
   }
   const color=typeof p[k]!=='number'
   if(color){input.type='color';input.value=p[k]||people[1].palette[k]}
   else{input.type='range';input.min=k==='glasses'?0:-100;input.max=100;input.value=Math.round(p[k]*100);output.textContent=input.value}
   input.oninput=()=>{p[k]=color?input.value:+input.value/100;output.textContent=color?'':input.value;edit()}
   label.ondblclick=()=>{p[k]=defaults()[k];edit();controls()}
 }
 const hint=document.createElement('p')
 hint.textContent={身体:'双击参数归零。腿长会改变总身高，左右使用相同的镜头比例。',面部:'双击参数归零。眼眉为独立几何，鼻部仅调整已有顶点。',造型:'双击恢复原色。镜框设为 0 隐藏。服饰沿用原版型。'}[page]
 fields.append(hint)
}
function focus(face){
 document.body.classList.toggle("portrait",face)
 close=face;zoom=1
 if(crowd){crowd=false;rebuild();controls()}
 labels()
}
$('full').onclick=()=>focus(false);$('face').onclick=()=>focus(true)
$('turn').onclick=()=>yaw=Math.PI/2;$('resetView').onclick=()=>{yaw=0;zoom=1}
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'播放':'暂停'}
$('compare').onclick=()=>{compare=!compare;$('compare').textContent=compare?'隐藏对照':'显示对照';focus(close)}
$('crowd').onclick=()=>{crowd=!crowd;document.body.classList.remove("portrait");close=false;zoom=1;yaw=0;rebuild();controls()}
$('motion').onchange=()=>people.forEach(a=>a.play(+$('motion').value))
function refresh(){
 crowd=false;compare=true;$('compare').textContent='隐藏对照'
 rebuild();controls()
}
$('source').onchange=()=>{sex=+$('source').value;refresh()}
$('goal').onchange=()=>{goal=+$('goal').value;refresh()}
$('fit').onclick=()=>{
 configs[sex]={...defaults(),...results[sex+'-'+goal].values}
 refresh()
}
$('blend').oninput=()=>{
 const t=+$('blend').value/100
 for(const [k,v] of Object.entries(results[sex+'-'+goal].values))configs[sex][k]=t*v
 edit();controls()
}
$('match').onclick=()=>{
 configs[sex].style=goal+1
 configs[sex].hair=people[0].palette.hair
 edit();controls()
}
$('random').onclick=()=>{configs[sex]=roll();edit();controls()}
$('reset').onclick=()=>{configs[sex]=defaults();edit();controls()}
const packed=()=>JSON.stringify({version:2,sex,values:configs[sex]},null,2)
function restore(text){
 try{
   const data=JSON.parse(text),p=defaults()
   if(![1,2].includes(data.version)||!models[data.sex]||!Number.isInteger(data.sex))throw Error()
   for(const k in p){
     const v=data.values[k]
     if(k==='style'){
       if(data.version===1)continue
       if(!Number.isInteger(v)||v<0||v>6)throw Error()
       p.style=v;continue
     }
     if(p[k]===null?v!==null&&(typeof v!=='string'||!/^#[a-f0-9]{6}$/i.test(v)):!Number.isFinite(v)||v>1||v<(k==='glasses'?0:-1))throw Error()
     p[k]=v
   }
   configs[data.sex]=p;sex=data.sex;crowd=false;rebuild();controls();toast('已读取')
 }catch{toast('没有有效的形象参数')}
}
$('save').onclick=()=>{localStorage.setItem('avatar-lab-'+sex,packed());toast('已保存到此浏览器')}
$('restore').onclick=()=>restore(localStorage.getItem('avatar-lab-'+sex))
$('download').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([packed()],{type:'application/json'}));a.download='avatar-'+sex+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('upload').onclick=()=>$('file').click()
$('file').onchange=async e=>{const f=e.target.files[0];if(f)restore(await f.text());e.target.value=''}
let down
view.onpointerdown=e=>{down=e.clientX;view.setPointerCapture(e.pointerId)}
view.onpointerup=e=>{
 if(!crowd||Math.abs(e.clientX-down)>5)return
 const v=new T.Vector3(e.offsetX/view.clientWidth*2-1,1-e.offsetY/view.clientHeight*2,0).unproject(cam)
 const col=Math.round(v.x/1.52+2.5), row=Math.round(1.5-v.y/2.14)
 if(col<0||col>=6||row<0||row>=4)return
 const i=row*6+col
 sex=i%6;configs[sex]=samples[i];crowd=false;zoom=1;rebuild();controls()
}
view.onpointermove=e=>{if(view.hasPointerCapture(e.pointerId))yaw+=e.movementX*.012}
view.onwheel=e=>{e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.6,2.2)}
const target=new T.Vector3()
let last=performance.now()
rebuild();controls();msg.textContent=''
new ResizeObserver(()=>renderer.setSize(view.clientWidth,view.clientHeight,false)).observe(view)
renderer.setAnimationLoop(now=>{
 const dt=paused?0:Math.min((now-last)/1000,.06);last=now
 const aspect=view.clientWidth/view.clientHeight
 const room=2.85+Math.max(0,.105*configs[sex].height+.085*configs[sex].leg-.07)*2.4
 const h=(crowd?Math.max(11.7,11/aspect):close?Math.max(.55,(compare?1.1:.6)/aspect):Math.max(room,(compare?2.5:1.32)/aspect))/zoom
 const w=h*aspect
 cam.position.set(0,0,16);cam.left=-w/2;cam.right=w/2;cam.top=h/2;cam.bottom=-h/2;cam.updateProjectionMatrix()
 people.forEach((a,i)=>{
   a.slot.visible=crowd||compare||i===1
   a.slot.children[0].visible=!close
   a.slot.position.set(0,0,0)
   a.update(dt,!crowd)
   a.group.rotation.y=yaw
   if(crowd)a.slot.position.set((i%6-2.5)*1.52,2.14*(1.5-Math.floor(i/6))-.87,0)
   else{
     a.head.getWorldPosition(target)
     const x=compare?(i-.5)*Math.min(w*.5,close?.8:2.5):0
     a.slot.position.set(x-(close?target.x:0),close?-target.y-.065:-.92-(room-2.85)*.3,0)
   }
 })
 renderer.render(scene,cam)
})