// pnpm --filter @worldsandbox/web exec tsx tests/place-spatial.ts
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PMTiles} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {decodePlaces,filterPlaces,placeTiles,type TilePlace} from '../src/tiles/place-data';
import {associate,streetEligible,spatialIndex,type Surroundings} from '../src/tiles/place-spatial';

const poi={lat:0,lon:0,category:'food',class:'cafe',subclass:'cafe'} as TilePlace;
const rect=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([x,y])=>({x,y}));
const block={ref:'a',source:'mvt:1',rings:[rect(-5,-5,10,10)]};
const road={ref:'r',kind:'minor',a:{x:12,y:-10},b:{x:12,y:10}};
const scene:Surroundings={buildings:[block],water:[],roads:[road],labels:[{...road,name:'Example'}]};
const hit=associate(poi,scene);assert.equal(hit.match,'inside');assert.equal(hit.roadName,'Example');
assert(hit.accessPoint&&hit.roadPoint&&hit.frontage&&hit.accessPoint.lon<hit.roadPoint.lon&&hit.accessPoint.lon>hit.frontage.lon);
assert.equal(associate({...poi,level:'2'},scene).reason,'level');
assert.equal(associate(poi,scene,false).accessPoint,null);
assert.equal(associate(poi,{...scene,water:[[rect(7,-5,.15,10)]]}).reason,'blocked');
assert.equal(associate(poi,{...scene,buildings:[block,{...block,ref:'second',rings:[rect(7,-1,1,2)]}]}).accessPoint,null);
assert.equal(associate(poi,{...scene,buildings:[block,{...block,ref:'overlap'}]}).match,'ambiguous');
assert.equal(associate(poi,{...scene,buildings:[{...block,rings:[...block.rings,rect(-1,-1,2,2)]}]}).match,'none');
for(const rule of [{foot:'no'},{brunnel:'bridge'},{brunnel:'tunnel'},{layer:-1},{access:'private'},{class:'motorway'}])assert(!streetEligible({class:'path',...rule}));
async function check(region:string,lat:number,lon:number){
  const bytes=readFileSync(`public/tiles/${region}.pmtiles`);
  const archive=new PMTiles({getKey:()=>region,getBytes:async(offset,length)=>({data:Uint8Array.from(bytes.subarray(offset,offset+length)).buffer})});
  const center={lat,lon},rows:TilePlace[]=[],parts=new Map<string,ReturnType<typeof spatialIndex>>();
  for(const {x,y} of placeTiles(center,1000)){
    const tile=await archive.getZxy(14,x,y);assert(tile);
    const vt=new VectorTile(new PbfReader(tile.data));rows.push(...decodePlaces(vt,x,y));parts.set(`${x}/${y}`,spatialIndex(vt,x,y));
  }
  const sample=filterPlaces(rows.filter(p=>!!p.name&&['food','shop'].includes(p.category)),center,850,'',undefined,80);
  let inside=0,near=0,access=0,seam=0,named=0;
  for(const place of sample){
    const data:Surroundings={buildings:[],water:[],roads:[],labels:[]};
    const neighbours=placeTiles(place,90);if(neighbours.length>1)seam++;
    for(const {x,y} of neighbours)parts.get(`${x}/${y}`)!(place,data);
    const result=associate(place,data);
    if(result.match==='inside')inside++;
    if(result.match==='nearby')near++;
    if(result.roadName)named++;
    if(result.accessPoint){access++;assert(result.roadRef&&Number.isFinite(result.accessPoint.lon));}
    assert.equal(result.buildingRef,associate(place,{...data,buildings:[...data.buildings].reverse()}).buildingRef);
  }
  assert(sample.length&&inside&&access);console.log(region,{sample:sample.length,inside,near,access,named,seam});
}
async function run(){
  await check('beijing',40.0024,116.3267);
  await check('hongkong',22.3253,114.16335);
  await check('amsterdam',52.37073,4.88943);
}
void run();
