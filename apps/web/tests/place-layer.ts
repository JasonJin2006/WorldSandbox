// pnpm --filter @worldsandbox/web exec tsx tests/place-layer.ts
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PMTiles} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {decodePlaces,filterPlaces,placeTiles} from '../src/tiles/place-data';

async function check(name:string,lat:number,lon:number,query:string){
  const bytes=readFileSync(`public/tiles/${name}.pmtiles`);
  const archive=new PMTiles({getKey:()=>name,getBytes:async(offset,length)=>({data:Uint8Array.from(bytes.subarray(offset,offset+length)).buffer})});
  const center={lat,lon};
  const rows=[];
  for(const {x,y} of placeTiles(center,1000)){
    const tile=await archive.getZxy(14,x,y);assert(tile);
    rows.push(...decodePlaces(new VectorTile(new PbfReader(tile.data)),x,y));
  }
  const hits=filterPlaces(rows,center,1000,query);
  assert(hits.length>0);assert.equal(new Set(rows.map(p=>p.key)).size,rows.length);
  assert.deepEqual(filterPlaces([...rows,...rows],center,1000,query),hits);
  assert(hits.every((p,i)=>p.distance<=1000&&(!i||p.distance>=hits[i-1].distance)&&p.accessPoint===null&&p.buildingRef===null));
  assert(hits.some(p=>p.name&&p.capabilities.length));
  console.log(name,rows.length,'core POIs;',query,hits.length);
}
async function run(){
  await check('beijing',40.0024,116.3267,'咖啡馆');
  await check('hongkong',22.3253,114.16335,'便利店');
  await check('amsterdam',52.37073,4.88943,'餐厅');
  const wrapped=placeTiles({lat:0,lon:179.9999},700);
  assert(wrapped.some(t=>t.x===0)&&wrapped.some(t=>t.x===16383));
}
void run();
