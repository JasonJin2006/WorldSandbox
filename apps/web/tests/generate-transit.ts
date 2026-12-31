// Run from apps/web via tsx. Emits a reviewable catalog on stdout, never edits source.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { haversineMeters } from '@worldsandbox/world-schema';
import { GLOBAL_PRESETS } from '../src/regions/global-presets';
import { landingField } from '../src/tiles/landing';
import { decodePlaces,placeTiles } from '../src/tiles/place-data';

async function run(){
  const {tiles}=await (await fetch('https://tiles.openfreemap.org/planet',{signal:AbortSignal.timeout(10000)})).json();
  const tpl=tiles[0];if(!tpl.startsWith('https://tiles.openfreemap.org/planet/'))throw Error('Unexpected tile URL');
  const catalog=[];
  for(const city of GLOBAL_PRESETS){
    const options=[];
    for(const {x,y} of placeTiles(city,520)){
      const resp=await fetch(tpl.replace('{z}',14).replace('{x}',x).replace('{y}',y),{signal:AbortSignal.timeout(12000)});
      if(!resp.ok)throw Error('Tile '+resp.status);
      const tile=new VectorTile(new PbfReader(await resp.arrayBuffer()));
      const field=landingField(tile,x,y);
      const pois=decodePlaces(tile,x,y).filter(p=>p.sourceId&&p.name&&['bus_stop','bus_station','station','subway_entrance','tram_stop','ferry_terminal'].includes(p.subclass||p.class)&&!p.indoor&&
        (!p.level||Number(p.level)===0)&&(!p.layer||Number(p.layer)===0)&&haversineMeters(city,p)<1250);
      for(const p of pois){
        const hit=field.find(p);if(!hit||!field.valid(hit))continue;
        if(city.id==='tokyo'&&Math.abs(hit.lat-city.lat)*111320<150&&Math.abs(hit.lon-city.lon)*90450<150)continue;
        options.push({id:`ofm-${city.id}-${p.sourceId}`,city:city.name,name:p.name.slice(0,40),...hit});
      }
    }
    const chosen:typeof options=[];
    for(const option of options.sort((a,b)=>haversineMeters(city,a)-haversineMeters(city,b)||a.id.localeCompare(b.id))){
      if(chosen.some(p=>p.name===option.name||haversineMeters(p,option)<280))continue;
      chosen.push(option);if(chosen.length===3)break;
    }
    console.error(city.id,options.length,chosen.map(p=>[p.name,Math.round(haversineMeters(city,p))]));catalog.push(...chosen);
  }
  console.log('// Generated from OpenFreeMap / © OpenStreetMap contributors (ODbL). '+tpl+'\nexport const globalStops='+JSON.stringify(catalog,null,2)+';');
}
void run();
