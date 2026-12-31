const $=id=>document.getElementById(id)
const frame=document.querySelector('iframe')
const scenes=[['运河','bridge.png'],['校园','gate.jpg'],['街道','street.png'],['鸟瞰','canal.png']]
const refs=['主菜单','游玩 HUD','设置','字体与图标']
const groups=[['界面基准',refs],['组件选型',options.map(x=>x.title)],['整体检查',['组合预览','选择清单']]]
const titles=groups.flatMap(x=>x[1])
const end=refs.length+options.length
const reviewing=location.search==='?review=1'
const storage='worldsandbox-design-lab-v1'+(reviewing?'-review':'')
let state={choices:{},notes:{}},page=0,scene=0,variant=-1,material=0,hudQuiet=false
let d,timer,near=false,repeat=true
const key=()=>options[page-refs.length]?.key
const letters='ABC'
function notify(msg){
 $('toast').textContent=msg;$('toast').style.display='block';clearTimeout(timer)
 timer=setTimeout(()=>$('toast').style.display='none',2100)
}
function save(){
 try{localStorage.setItem(storage,JSON.stringify(state));$('storage').textContent='已保存至本机'}catch{$('storage').textContent='请导出保存'}
}
function read(raw){
 const v=JSON.parse(raw)
 if(!v||!v.choices||!v.notes||typeof v.choices!=='object'||typeof v.notes!=='object'||Array.isArray(v.choices)||Array.isArray(v.notes)||(v.version!=null&&v.version!==1))throw Error()
 const clean={choices:{},notes:{}}
 for(const {key} of options){
   if(key in v.choices){
     if(![0,1,2].includes(v.choices[key]))throw Error()
     clean.choices[key]=v.choices[key]
   }
   if(typeof v.notes[key]==='string')clean.notes[key]=v.notes[key].slice(0,240)
 }
 return clean
}
try{const data=localStorage.getItem(storage);if(data){state=read(data);$('storage').textContent='已读取本机选择'}}catch{}
function btn(parent,text,fn,active=false){
 const b=document.createElement('button');b.textContent=text;b.classList.toggle('active',active);b.onclick=fn;parent.append(b);return b
}
function sidebar(){
 let i=0
 const count=Object.keys(state.choices).length
 $('progress').innerHTML='已选择　'+count+' / '+options.length+'<progress max="'+options.length+'" value="'+count+'"></progress>'
 const nav=$('catalog');nav.replaceChildren()
 for(const [group,items] of groups){
   const h=document.createElement('h2');h.textContent=group;nav.append(h)
   items.forEach((title,k)=>{
     const n=i++,pick=state.choices[options[n-refs.length]?.key]
     const b=btn(nav,title,()=>go(n),page===n)
     b.innerHTML='<small>'+String(k+1).padStart(2,'0')+'</small>'+title+'<em>'+(pick===undefined?'':letters[pick]+' ✓')+'</em>'
   })
 }
}
function go(n){
 page=n;variant=key()?state.choices[key()]??-1:-1
 if(page===1)scene=1
 if(page===0||page===2)scene=0
 if(n>=refs.length&&n<end)material=0
 render()
}
function pick(v){
 state.choices[key()]=v;variant=v;save();render()
}
function preview(){
 const by=id=>d.getElementById(id)
 const hud=page===1, menu=page===0, settings=page===2
 d.body.dataset.mode=menu?'title':'play'
 d.body.style.setProperty('--scene','url("'+scenes[scene][1]+'")')
 by('titleScreen').hidden=!menu
 by('place').hidden=by('actions').hidden=!hud
 by('titleModalBackdrop').hidden=!settings
 by('modalSettings').hidden=!settings
 by('modalAbout').hidden=true
 d.body.classList.toggle('quiet',hud&&hudQuiet)
 const location=[['阿姆斯特丹','中心区'],['清华大学','二校门'],['阿姆斯特丹','砖房街'],['阿姆斯特丹','辛格尔运河']][scene]
 by('placeCity').textContent=location[0];by('placeDistrict').textContent=location[1]
 by('hudTime').textContent='16:28'
 by('nearby').hidden=!near
 by('nearby').style.cssText='left:48%;top:54%'
 by('playerCard').close()
 by('attribText').textContent='场景截图 · WorldSandbox'
 const lab=by('stageLab')
 lab.hidden=page<3;lab.className=['','glass','light','dark'][material];lab.replaceChildren()
 if(page===3){
   lab.className='glass'
   lab.innerHTML='<section style="margin:auto;width:80%"><div class="title-brand" style="position:static;width:max-content">World<b>Sandbox</b></div><p style="font:300 2em Microsoft YaHei Light,var(--ui)">画质与偏好</p><p style="font-weight:600;font-size:1.4em">清华大学　·　二校门</p><p>漫游视角　　　第三人称　　第一人称　　俯瞰全景</p><p><kbd>M</kbd>地图　　 <kbd>Tab</kbd>手机　　 <kbd>Enter</kbd>聊天</p><div id="symbols" style="display:flex;gap:24px"></div></section>'
   for(const el of d.querySelectorAll('#place svg,#fullscreen svg,#btnCloseModal svg')){
     const copy=el.cloneNode(true);copy.style.cssText='width:26px;height:26px;fill:none;stroke:white;stroke-width:1.6';by('symbols').append(copy)
   }
 }
 function column(item,v){
   const col=d.createElement('div');col.className='column'
   col.innerHTML='<div class="variantTitle">'+(page===end?item.title+'　':'')+letters[v]+'　'+item.variants[v]+'</div>'+renderSample(item.key,v)
   if(page!==end&&variant===-1){
     const caption=col.querySelector('.variantTitle')
     const previewButton=btn(caption.parentNode,caption.textContent+' ↗',()=>{variant=v;render()})
     previewButton.className='variantTitle';caption.remove()
   }
   lab.append(col)
 }
 if(key()){
   if(variant===-1&&repeat&&material===0)lab.classList.add('repeat')
   for(let v=0;v<3;v++)if(variant===-1||variant===v)column(options[page-refs.length],v)
 }else if(page===end){
   lab.className='compose'
   for(const item of options)if(item.key in state.choices)column(item,state.choices[item.key])
   if(!lab.children.length)lab.textContent='先选择一个组件方案，再来这里查看组合。'
 }else if(page===end+1){
   lab.className='glass'
   const list=d.createElement('section');list.style.cssText='width:84%;margin:auto;padding:30px 0;font-size:15px';lab.append(list)
   for(const [i,item] of options.entries()){
     const v=state.choices[item.key]
     btn(list,item.title+'　　'+(v==null?'待选':letters[v]+' · '+item.variants[v])+'　　'+(state.notes[item.key]||''),()=>go(i+refs.length)).style.cssText='display:block;padding:10px 0;border-bottom:1px solid #fff3;text-align:left;width:100%;white-space:normal;overflow-wrap:anywhere'
   }
 }
 lab.scrollTop=0
}
function render(){
 sidebar();$('title').textContent=titles[page]
 $('expand').title=page===1&&near?'全屏预览':'全屏预览 · F'
 $('stage').classList.toggle('base',!key())
 $('scenes').replaceChildren()
 scenes.forEach(([label],i)=>btn($('scenes'),label,()=>{scene=i;render()},scene===i))
 const cmd=$('commands');cmd.replaceChildren()
 $('decision').hidden=!key()
 const desc=$('description')
 if(key()){
   const item=options[page-refs.length],chosen=state.choices[item.key]
   btn(cmd,'并排比较',()=>{variant=-1;render()},variant===-1)
   item.variants.forEach((title,v)=>btn(cmd,letters[v]+'　'+title+(v===chosen?' ✓':''),()=>{variant=v;render()},v===variant))
   cmd.append(document.createElement('i'))
   if(variant===-1&&material===0)btn(cmd,repeat?'同景对比 ↻':'连续背景 ↻',()=>{repeat=!repeat;render()})
   btn(cmd,['场景背景','虚化背景','浅色背景','深色背景'][material]+'　↻',()=>{material=(material+1)%4;render()})
   desc.textContent=item.hint+(variant<0?'　点上方方案名称或按 A / B / C 单独预览，再确认选择。':'')
   $('note').value=state.notes[item.key]||''
   $('choose').disabled=variant<0||variant===chosen
   $('choose').textContent=variant<0?'先预览单项':variant===chosen?'已采用 '+letters[variant]:'采用方案 '+letters[variant]
   $('clear').disabled=chosen===undefined
 }else{
   const tips=[
     ['粗细字标　/　纯文字导航　/　短竖线','标题 4.25vw，左距 5.4vw。悬停或方向键切换，按 Enter 体验入口。'],
     ['线性图标　/　双层地名　/　透明键帽','保留客户端当前行为。空闲时左下提示降至 72%，右下淡出，与文档中两侧同步淡出有差异。'],
     ['无框白字　/　选中下划线　/　背景虚化','背景模糊 12px，内容左距 9vw。可切换设置并拖动音量，重置只作用于本页样例。'],
     ['字重与比例　/　图标笔画','字标使用 Segoe UI Light 和 Century Gothic。中文依次回退鸿蒙黑体、苹方、微软雅黑。'],
   ][page]??(page===end?['仅显示已选组件','滚动预览，点击组件试用。未选方案不作为默认设计。']:['点任一行继续调整','导出 JSON 包含逐项选择、方案名称和备注，可在本页导入恢复。'])
   const label=document.createElement('span');label.textContent=tips[0];cmd.append(label,document.createElement('i'))
   if(page===1)btn(cmd,near?'收起互动':'附近互动',()=>{near=!near;render()})
   if(page===1)btn(cmd,hudQuiet?'恢复提示':'模拟空闲',()=>{hudQuiet=!hudQuiet;render()})
   btn(cmd,page<refs.length?'下一项 →':page===end?'查看清单 →':'返回主菜单',()=>go((page+1)%titles.length))
   desc.textContent=tips[1]
 }
 preview()
}
$('note').oninput=()=>{state.notes[key()]=$('note').value;save()}
$('clear').onclick=()=>{delete state.choices[key()];variant=-1;save();render()}
$('choose').onclick=()=>pick(variant)
$('next').onclick=()=>go(page+1)
$('expand').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen()
$('export').onclick=()=>{
 const payload={version:1,...state,review:options.map(x=>({component:x.title,selected:x.variants[state.choices[x.key]]??null,note:state.notes[x.key]||''}))}
 const a=document.createElement('a');a.download='WorldSandbox-UI.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
$('load').onclick=()=>$('file').click()
$('file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return
 try{const data=read(await f.text());if(confirm('用文件中的选择和备注替换本机记录？')){state=data;save();go(end+1)}}catch{notify('文件格式不正确，已保留本机记录')}
 e.target.value=''
}
function shortcuts(e){
 if(e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,textarea,select'))return
 if(e.code==='KeyF'&&!(page===1&&near))$('expand').click()
 if(key()&&e.code==='KeyD'){variant=-1;render()}
 if(key()&&/^Key[ABC]$/.test(e.code)){variant=letters.indexOf(e.code[3]);render()}
 if(page===1&&near&&!d.getElementById('playerCard').open&&['KeyE','KeyF'].includes(e.code)){
   d.getElementById(e.code==='KeyE'?'btnGreet':'btnCard').click();return
 }
 if(page===2&&e.key==='Escape')go(0)
 if(page===0&&['ArrowDown','ArrowUp','Enter'].includes(e.key)){
   const list=[...d.querySelectorAll('.title-nav button')]
   const i=Math.max(0,list.indexOf(d.activeElement))
   if(e.key==='Enter'&&e.target.matches('button'))return
   e.preventDefault()
   if(e.key==='Enter')list[i].click()
   else list[(i+(e.key==='ArrowDown'?1:3))%4].focus()
 }
}
frame.onload=async()=>{
 d=frame.contentDocument
 if(reviewing){
   if(!Object.keys(state.choices).length && !Object.keys(state.notes).length){
     state=read(await (await fetch('WorldSandbox-UI-reviewed.json')).text())
     $('storage').textContent='已载入选型副本'
   }
   page=end
 }
 d.addEventListener('keydown',shortcuts);document.addEventListener('keydown',shortcuts)
 d.addEventListener('input',e=>{
   if(e.target.id==='bgmVolumeSlider')d.getElementById('bgmVolumeLabel').textContent=e.target.value+'%'
   if(e.target.closest('.range'))e.target.closest('.sample').querySelector('output').value=e.target.value+' cm'
 })
 d.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b)return
   if(b.dataset.act){interact(e);return}
   if(b.closest('.seg-control')){for(const el of b.parentNode.children)el.classList.toggle('active',el===b);return}
   switch(b.id){
     case 'btnCard':
       d.getElementById('cardName').textContent='林间漫步'
       d.getElementById('cardLocation').textContent=d.getElementById('placeDistrict').textContent
       d.getElementById('playerCard').showModal();break
     case 'btnGreet':{
       const message=d.getElementById('demoMessage')
       message.textContent='你好，林间漫步！'
       setTimeout(()=>message.textContent='',1700);break
     }
     case 'btnEnterWorld':go(1);break
     case 'titleSettingsBtn':go(2);break
     case 'titleAboutBtn':go(3);break
     case 'titleLoginBtn':go(4);break
     case 'btnCloseModal':case 'btnCenter':go(0);break
     case 'btnBackpack':go(11);break
     case 'btnChat':go(7);break
     case 'btnMap':go(12);break
     case 'btnPhone':go(8);break
     case 'fullscreen':$('expand').click();break
     case 'btnAttrib':b.parentNode.classList.toggle('open');break
     case 'btnView':{
       const l=d.getElementById('viewLabel');l.textContent=views[(views.indexOf(l.textContent)+1)%3];break
     }
     case 'btnResetLocal':{
       d.getElementById('modalSettings').replaceWith(new DOMParser().parseFromString(baseline.html,'text/html').getElementById('modalSettings'))
       d.getElementById('modalSettings').hidden=false;notify('已恢复设置样例');break
     }
   }
 })
 render()
}
frame.srcdoc='<!doctype html><meta charset="utf-8"><style>'+baseline.css+'</style><link rel="stylesheet" href="stage.css"><body>'+baseline.html+'<div id="stageLab" hidden></div><div id="demoMessage"></div></body>'
