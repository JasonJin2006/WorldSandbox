import type {GeoPoint} from '@worldsandbox/world-schema';
import {categories,type Category,type TilePlace} from './tiles/place-data';
import {nearbyPlaces} from './tiles/place-layer';

export function showNearby(body:HTMLElement,center:GeoPoint,select:(place:TilePlace)=>void,back:()=>void){
  const root=document.createElement('div');root.className='travel-log';
  const title=document.createElement('strong');title.textContent='角色附近';
  const controls=document.createElement('div');controls.className='nearby-filter';
  const category=document.createElement('select');category.setAttribute('aria-label','地点类别');
  category.add(new Option('全部类别',''));
  for(const [key,value] of Object.entries(categories))category.add(new Option(value,key));
  const exit=document.createElement('button');exit.type='button';exit.className='ui-text';exit.textContent='返回足迹';exit.onclick=back;
  controls.append(category,exit);
  const note=document.createElement('p'),rows=document.createElement('div');
  const credit=document.createElement('small');credit.textContent='© OpenStreetMap contributors · 地点仅作参考，不代表已开放互动。';
  root.append(title,controls,note,rows,credit);body.replaceChildren(root);
  let seq=0;
  async function refresh(){
    const version=++seq;rows.replaceChildren();note.textContent='正在读取附近街区…';
    const result=await nearbyPlaces(center,{category:(category.value||undefined) as Category|undefined,limit:30}).catch(()=>null);
    if(version!==seq||!root.isConnected)return;
    if(!result?.loaded){note.textContent='附近没有可用的街区瓦片，请检查网络或离线覆盖。';return;}
    note.textContent=`${Math.round(result.radius)} 米内 · ${result.places.length?'最近 '+result.places.length+' 处，点选查看地图':'暂无此类地点'}${result.loaded<result.total?' · 部分覆盖':''}`;
    for(const p of result.places){
      const row=document.createElement('button');row.type='button';
      const name=document.createElement('b'),distance=document.createElement('span'),description=document.createElement('small');
      name.textContent=p.name||p.label;distance.textContent=`${Math.round(p.distance)} m`;
      description.textContent=[p.name?p.label:categories[p.category],p.indoor?'室内':'',p.level?'楼层 '+p.level:''].filter(Boolean).join(' · ');
      row.append(name,distance,description);row.onclick=()=>select(p);rows.append(row);
    }
  }
  category.onchange=()=>void refresh();void refresh();
}
