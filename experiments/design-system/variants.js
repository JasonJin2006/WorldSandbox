// All entries here are alternatives, never production defaults.
const options=[
 ['primary','主要操作','文字与箭头','下划线','白底反色','试按「保存穿搭」，观察悬停、按下和完成反馈。'],
 ['switch','二元开关','开关文字','方形勾选','圆点与短线','点击切换玩家昵称。比较状态是否一眼可辨。'],
 ['range','连续滑块','圆点细轨','竖线标尺','步进数字','试着把身高调到 175 cm。支持方向键微调。'],
 ['input','文本输入','底线','侧线','通透填充','试填昵称，观察聚焦、清空与确认后的反馈。'],
 ['select','单项选择','横向文字','左右轮换','展开列表','把视角切换到第三人称。对照同一功能占用的空间。'],
 ['colors','配色色样','圆形','方形','连续色带','选择服装颜色。颜色来自衣物，界面保持中性。'],
 ['multi','兴趣多选','字重','勾选','短下划线','点击增减兴趣。留意多选状态和文字间距。'],
 ['item','物品陈列','悬浮与细线','四角定位','局部透光','选中相机、照片或咖啡。示例插画只用于比较选择框和间距。'],
 ['surface','信息层','无框渐暗','局部毛玻璃','全景虚化','比较同一份地点信息对背景的遮挡，点击收藏可切换状态。'],
 ['confirm','二次确认','左侧无框','中央无框','轻玻璃','试按返回或放弃。仅模拟，不会删除实验选择。'],
 ['toast','短时通知','顶部文字','底部细线','局部虚化','点击拍照，观察提示出现的位置和消失过程。'],
 ['motion','过渡动效','淡入 160 ms','上移 240 ms','横移 320 ms','点击切换地点，比较切换方向、幅度和速度。']
].map(([key,title,...v])=>({key,title,variants:v.slice(0,3),hint:v[3]}))
const cameraArt='<svg viewBox="0 0 100 80"><path fill="#92979a" d="M8 23h21l8-10h23l7 10h24v43H8z"/><path fill="#26282b" d="M8 31h83v31H8z"/><path fill="#dadad8" d="M10 22h17v-6H10zm62 4h13v-4H72z"/><circle cx="47" cy="46" r="23" fill="#bbb"/><circle cx="47" cy="46" r="20" fill="#191b1d"/><circle cx="47" cy="46" r="14" fill="#485266"/><circle cx="47" cy="46" r="10" fill="#151922"/><circle cx="43" cy="40" r="4" fill="#ffffff80"/></svg>'
const cupArt='<svg viewBox="0 0 100 80"><path fill="#f4f1ea" d="M29 19h42l-6 52H35z"/><path fill="#b6835d" d="M30 33h40l-3 25H33z"/><path fill="#343334" d="M25 23v-6h4v-6h42v6h4v6z"/><path fill="#2123292b" d="M54 23h17l-6 48H51z"/></svg>'
const views=['第一人称','第三人称','俯瞰全景']
const choice=(list,multi=false)=>list.map((v,i)=>'<button data-act="'+(multi?'multi':'radio')+'" aria-pressed="'+(i===0)+'">'+v+'</button>').join('')
function sample(key,v){
 const action=(text,act='save')=>'<button data-act="'+act+'" class="mainAction">'+text+'</button>'
 switch(key){
 case 'primary':return action('保存穿搭')
 case 'switch':return '<div class="pair">显示昵称<button data-act="toggle" role="switch" aria-checked="true"></button></div>'
 case 'range':return '<div class="pair">身高<output>170 cm</output></div><div class="track">'+(v===2?'<button data-act="minus">−</button>':'')+'<input type="range" aria-label="身高" min="145" max="195" value="170">'+(v===2?'<button data-act="plus">＋</button>':'')+'</div>'
 case 'input':return '<label>旅人昵称<input type="text" maxlength="16" value="林间漫步"></label><button data-act="commit">保存</button>'
 case 'select':return '<p>漫游视角</p>'+(v===0?choice(views):v===1?'<div class="pair"><button data-act="prev">‹</button><output>第一人称</output><button data-act="next">›</button></div>':'<details><summary>第一人称</summary>'+choice(views)+'</details>')
 case 'colors':return '<p>上衣配色　<output>亚麻</output></p><div class="swatches">'+['#e9dbc2','#8195a2','#324357','#995949','#333132'].map((c,i)=>'<button data-act="radio" aria-label="'+['亚麻','雾蓝','藏青','砖红','炭灰'][i]+'" aria-pressed="'+(!i)+'" style="background:'+c+'"></button>').join('')+'</div>'
 case 'multi':return '<p>兴趣</p>'+choice(['摄影','骑行','建筑','旅行'],true)
 case 'item':return '<div class="objects">'+choice([cameraArt,'<img alt="运河照片" src="bridge.png">',cupArt])+'</div><output>随身相机</output>'
 case 'surface':return '<small>荷兰　/　阿姆斯特丹</small><h3>辛格尔运河</h3><button data-act="toggle" aria-checked="false"></button>'
 case 'confirm':return '<h3>放弃本次修改？</h3><p>未保存的穿搭将丢失。</p><button data-act="cancel">返回</button><button data-act="discard">放弃修改</button>'
 case 'toast':return '<button data-act="photo">拍照</button><output hidden>照片已保存</output>'
 case 'motion':return '<div class="moving"><small>北京</small><h3>清华园</h3></div><button data-act="animate">切换地点　→</button>'
 }
}
function renderSample(key,v){
 return '<div class="sample '+key+' v'+v+'">'+sample(key,v)+'</div>'
}
function interact(e){
 const el=e.target.closest('button[data-act]')
 if(!el)return
 const row=el.closest('.sample'),out=row.querySelector('output')
 const act=el.dataset.act,buttons=[...el.parentNode.querySelectorAll('button')]
 const active=el.getAttribute('aria-pressed')==='true'
 function feedback(label){
   const old=el.innerHTML;el.disabled=true;el.textContent=label
   setTimeout(()=>{el.innerHTML=old;el.disabled=false},1100)
 }
 switch(act){
 case 'save':feedback('已保存 ✓');break
 case 'toggle':el.setAttribute('aria-checked',el.getAttribute('aria-checked')!=='true');break
 case 'minus':case 'plus':{
   const input=row.querySelector('input')
   if(act==='plus')input.stepUp();else input.stepDown()
   out.value=input.value+' cm';break
 }
 case 'commit':feedback(row.querySelector('input').value.trim()?'已保存':'请填写昵称');break
 case 'radio':
   buttons.forEach(b=>b.setAttribute('aria-pressed',b===el))
   if(row.classList.contains('colors'))out.value=el.getAttribute('aria-label')
   if(row.classList.contains('item'))out.value=['随身相机','运河照片','热咖啡'][buttons.indexOf(el)]
   if(row.querySelector('details')){row.querySelector('summary').textContent=el.textContent;row.querySelector('details').open=false}
   break
 case 'multi':el.setAttribute('aria-pressed',!active);break
 case 'next':case 'prev':out.value=views[(views.indexOf(out.value)+(act==='next'?1:2))%3];break
 case 'cancel':case 'discard':feedback(act==='cancel'?'已返回':'已放弃');break
 case 'photo':
   clearTimeout(out.timer);out.hidden=false;out.timer=setTimeout(()=>out.hidden=true,1800);break
 case 'animate':{
   const a=row.querySelector('.moving')
   a.innerHTML=a.textContent.includes('北京')?'<small>香港</small><h3>旺角</h3>':'<small>北京</small><h3>清华园</h3>'
   const v=+row.className.slice(-1)
   a.animate([{opacity:0,transform:['none','translateY(14px)','translateX(-26px)'][v]},{opacity:1,transform:'none'}],{duration:[160,240,320][v],easing:'ease-out'})
 }
 }
}
