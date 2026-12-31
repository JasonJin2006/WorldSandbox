import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import type {GeoPoint} from '@worldsandbox/world-schema';
import {getVectorTile,isOfflineOnly} from '../tile-source';
import {decodePlaces,filterPlaces,placeTiles,PLACE_ZOOM,type Category,type TilePlace} from './place-data';

// Separate from render meshes: queries work before a 3D city is visited and after eviction.
const cache=new Map<string,TilePlace[]>();
const pending=new Map<string,Promise<TilePlace[]|null>>();
const key=(x:number,y:number)=>`${Number(isOfflineOnly())}:${x}/${y}`;
function remember(id:string,rows:TilePlace[]){
  cache.delete(id);cache.set(id,rows);
  if(cache.size>24)cache.delete(cache.keys().next().value!);
  return rows;
}
export function indexSceneTile(tile:VectorTile,x:number,y:number,offline:boolean){
  if(offline!==isOfflineOnly())return;
  const id=key(x,y);
  if(!cache.has(id)&&!pending.has(id)){
    try{remember(id,decodePlaces(tile,x,y));}catch{/* A malformed POI must not prevent geometry loading. */}
  }
}
function read(x:number,y:number){
  const id=key(x,y),hit=cache.get(id);
  if(hit)return Promise.resolve(remember(id,hit));
  const existing=pending.get(id);if(existing)return existing;
  const task=getVectorTile(PLACE_ZOOM,x,y).then(buf=>{
    if(!buf||id!==key(x,y))return null;
    return remember(id,decodePlaces(new VectorTile(new PbfReader(buf)),x,y));
  }).catch(()=>null).finally(()=>pending.delete(id));
  pending.set(id,task);return task;
}
export async function nearbyPlaces(center:GeoPoint,options:{radius?:number;query?:string;category?:Category;limit?:number}={}){
  if(!Number.isFinite(center.lon)||!Number.isFinite(center.lat)||Math.abs(center.lat)>85.0511)throw Error('超出瓦片覆盖范围');
  const radius=Math.min(1000,Math.max(1,options.radius??700),Math.max(250,2000*Math.cos(center.lat*Math.PI/180)));
  const tiles=placeTiles(center,radius);
  const data=await Promise.all(tiles.map(({x,y})=>read(x,y)));
  const rows=data.flatMap(r=>r??[]);
  return {radius,loaded:data.filter(Boolean).length,total:tiles.length,
    places:filterPlaces(rows,center,radius,options.query,options.category,options.limit)};
}

import {associate,spatialIndex,type Surroundings} from './place-spatial';
type Index=ReturnType<typeof spatialIndex>;
const indexes=new Map<string,Promise<Index|null>>();
function vicinity(x:number,y:number){
  const id=key(x,y);
  let task=indexes.get(id);
  if(!task){
    task=getVectorTile(PLACE_ZOOM,x,y).then(buf=>{
      if(!buf||id!==key(x,y))return null;
      return spatialIndex(new VectorTile(new PbfReader(buf)),x,y);
    }).catch(()=>null);
    const current=task;
    void task.then(index=>{if(!index&&indexes.get(id)===current)indexes.delete(id);});
  }
  indexes.delete(id);indexes.set(id,task);
  if(indexes.size>6)indexes.delete(indexes.keys().next().value!);
  return task;
}
// Resolve only visible detail requests. Nearby lists may contain thousands of candidates.
export async function resolvePlace(place:TilePlace){
  const offline=isOfflineOnly();
  const parts=await Promise.all(placeTiles(place,90).map(t=>vicinity(t.x,t.y)));
  const data:Surroundings={buildings:[],water:[],roads:[],labels:[]};
  for(const part of parts)part?.(place,data);
  const association=associate(place,data,parts.every(Boolean)&&offline===isOfflineOnly());
  return {...place,...association};
}
