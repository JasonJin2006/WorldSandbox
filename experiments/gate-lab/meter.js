export function meter(renderer){
 const gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
 let frames=[],gpu=[],pending=[],last=0,current
 function reset(){
  frames=[];gpu=[];last=0
  pending.forEach(q=>gl.deleteQuery(q));pending=[]
 }
 function begin(now){
  if(last)frames.push(now-last)
  last=now
  if(frames.length>240)frames.shift()
  if(!ext)return
  if(gl.getParameter(ext.GPU_DISJOINT_EXT))reset()
  while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
   const q=pending.shift()
   gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
   if(gpu.length>240)gpu.shift()
   gl.deleteQuery(q)
  }
  if(pending.length<6){
   current=gl.createQuery()
   gl.beginQuery(ext.TIME_ELAPSED_EXT,current)
  }
 }
 function end(){
  if(!current)return
  gl.endQuery(ext.TIME_ELAPSED_EXT)
  pending.push(current);current=null
 }
 function quantile(a,p){
  return a.length?[...a].sort((a,b)=>a-b)[Math.floor(p*a.length)].toFixed(2):'—'
 }
 function read(){return '帧间隔 P95 '+quantile(frames,.95)+' ms　GPU 中位 '+quantile(gpu,.5)+' ms'}
 return {begin,end,reset,read}
}
