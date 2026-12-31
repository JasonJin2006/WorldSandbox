import {classifyRings,type VectorTile} from '@mapbox/vector-tile';
import type {GeoPoint} from '@worldsandbox/world-schema';
import {EARTH_CIRC_M,HALF_EARTH_CIRC_M,mercatorToWgs84,wgs84ToMercator} from './tile-coord';
import {PLACE_ZOOM,type TilePlace} from './place-data';

type P={x:number;y:number}; // east, south in metres around the queried POI
export type Footprint={ref:string;source:string;rings:P[][]};
export type Road={ref:string;kind:string;a:P;b:P;name?:string};
export type Surroundings={buildings:Footprint[];water:P[][][];roads:Road[];labels:Road[]};
export interface Association {
  match:'inside'|'nearby'|'ambiguous'|'none';buildingRef:string|null;sourceBuilding:string|null;
  outline:GeoPoint[][];roadRef:string|null;roadClass:string|null;roadName:string|null;
  frontage:GeoPoint|null;accessPoint:GeoPoint|null;roadPoint:GeoPoint|null;
  distanceToBuilding:number|null;distanceToRoad:number|null;
  reason:'incomplete'|'level'|'ambiguous'|'no-road'|'blocked'|'candidate';
}
const origin={x:0,y:0},count=2**PLACE_ZOOM,size=EARTH_CIRC_M/count;
const dist=(a:P,b:P)=>Math.hypot(a.x-b.x,a.y-b.y);
const mix=(a:P,b:P,t:number)=>({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});
function project(p:P,a:P,b:P){
  const x=b.x-a.x,y=b.y-a.y;
  return mix(a,b,Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1))));
}
function insideRing(p:P,r:P[]){
  let yes=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[i],b=r[j];
    if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)yes=!yes;
  }
  return yes;
}
function inside(p:P,poly:P[][]){return insideRing(p,poly[0])&&!poly.slice(1).some(r=>insideRing(p,r));}
function closest(p:P,ring:P[]){
  let best=ring[0],d=Infinity;
  for(let i=1;i<ring.length;i++){
    const q=project(p,ring[i-1],ring[i]),gap=dist(q,p);
    if(gap<d){d=gap;best=q;}
  }
  return best;
}
function cross(a:P,b:P,c:P){return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);}
function cuts(a:P,b:P,r:P[]){
  for(let i=1;i<r.length;i++){
    const c=r[i-1],d=r[i];
    if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return true;
  }
  return false;
}
const widths:Record<string,number>={primary:11,secondary:9,tertiary:7.5,minor:5.5,service:4,path:2.2,pedestrian:3,living_street:4};
export function streetEligible(q:Record<string,unknown>){
  return Object.hasOwn(widths,String(q.class))&&!q.brunnel&&(q.layer==null||Number(q.layer)===0)&&(q.level==null||Number(q.level)===0)&&
    !['1','true','yes'].includes(String(q.indoor))&&!['private','no','customers'].includes(String(q.access))&&
    !['private','no'].includes(String(q.foot))&&!['steps','cycleway','via_ferrata'].includes(String(q.subclass));
}
// MVT features merge many unrelated footprints. Keep a separate per-polygon key,
// independent of ring start and direction; never write it to a permanent save.
function partKey(ring:P[],tx:number,ty:number,extent:number){
  let sum=0,xor=0;
  for(let i=1;i<ring.length;i++){
    const x=((tx*extent+ring[i].x)%(count*extent)+count*extent)%(count*extent);
    const y=ty*extent+ring[i].y,h=Math.imul(x,73856093)^Math.imul(y,19349663);
    sum=(sum+h)|0;xor^=h;
  }
  return `${ring.length}-${(sum>>>0).toString(36)}-${(xor>>>0).toString(36)}`;
}

type Shape={layer:'building'|'water'|'transportation'|'transportation_name';ref:string;source:string;kind:string;name:string;rings:P[][]};
const cell=96;
// Sparse grid in tile-local Mercator metres. Build only on a detail query, not on every rendered tile.
export function spatialIndex(tile:VectorTile,tx:number,ty:number){
  const grid=new Map<string,Shape[]>();
  for(const layer of ['building','water','transportation','transportation_name'] as const){
    const l=tile.layers[layer];if(!l)continue;
    for(let i=0;i<l.length;i++){
      const f=l.feature(i),q=f.properties,polygon=layer==='building'||layer==='water';
      if(polygon?f.type!==3:f.type!==2||!streetEligible(q))continue;
      if(layer==='building'&&(q.hide_3d||Number(q.render_min_height)>2.2))continue;
      const source=Number.isSafeInteger(f.id)?`mvt:${f.id}`:`tile:${tx}:${ty}:${i}`;
      const name=String(q.name||q.name_en||'').slice(0,120);
      if(layer==='transportation_name'&&!name)continue;
      const geom=f.loadGeometry(),parts=polygon?classifyRings(geom):geom.map(r=>[r]);
      for(const rings of parts){
        if(!rings[0]||rings[0].length<(polygon?4:2))continue;
        const ref=layer==='building'?`osm::${source}:part:${partKey(rings[0],tx,ty,f.extent)}`:`${layer}:${source}`;
        let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
        const local=rings.map(r=>r.map(p=>{
          const x=p.x*size/f.extent,y=p.y*size/f.extent;
          x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);return {x,y};
        }));
        const shape:Shape={layer,source,ref,name,kind:String(q.class),rings:local};
        for(let x=Math.floor(x0/cell);x<=Math.floor(x1/cell);x++)for(let y=Math.floor(y0/cell);y<=Math.floor(y1/cell);y++){
          const key=x+':'+y;let bucket=grid.get(key);if(!bucket){bucket=[];grid.set(key,bucket);}bucket.push(shape);
        }
      }
    }
  }
  return (center:GeoPoint,into:Surroundings)=>{
    const [mx,my]=wgs84ToMercator(center.lon,center.lat),scale=Math.cos(center.lat*Math.PI/180);
    let x=mx+HALF_EARTH_CIRC_M-tx*size;
    if(x>HALF_EARTH_CIRC_M)x-=EARTH_CIRC_M;if(x< -HALF_EARTH_CIRC_M)x+=EARTH_CIRC_M;
    const y=HALF_EARTH_CIRC_M-my-ty*size,pad=84/scale,seen=new Set<Shape>();
    const local=(p:P)=>({x:(p.x-x)*scale,y:(p.y-y)*scale});
    for(let a=Math.floor((x-pad)/cell);a<=Math.floor((x+pad)/cell);a++)for(let b=Math.floor((y-pad)/cell);b<=Math.floor((y+pad)/cell);b++){
      for(const shape of grid.get(a+':'+b)??[]){
        if(seen.has(shape))continue;seen.add(shape);
        const {layer,ref,source,kind,name,rings}=shape;
        if(layer==='building'||layer==='water'){
          const poly=rings.map(r=>r.map(local));
          if(!insideRing(origin,poly[0])&&dist(origin,closest(origin,poly[0]))>84)continue;
          if(layer==='building'){
            if(!into.buildings.some(v=>v.ref===ref))into.buildings.push({ref,source,rings:poly});
          }else into.water.push(poly);
        }else{
          const line=rings[0].map(local);
          for(let j=1;j<line.length;j++){
            const a=line[j-1],b=line[j];if(dist(a,b)<.1||dist(origin,project(origin,a,b))>70)continue;
            (layer==='transportation'?into.roads:into.labels).push({ref,kind,name,a,b});
          }
        }
      }
    }
  };
}

export function associate(p:TilePlace,data:Surroundings,complete=true):Association{
  const [mx,my]=wgs84ToMercator(p.lon,p.lat),scale=Math.cos(p.lat*Math.PI/180);
  function geo(q:P){const [lon,lat]=mercatorToWgs84(mx+q.x/scale,my-q.y/scale);return {lon,lat};}
  const result:Association={match:'none',buildingRef:null,sourceBuilding:null,outline:[],roadRef:null,roadClass:null,roadName:null,frontage:null,roadPoint:null,accessPoint:null,distanceToBuilding:null,distanceToRoad:null,reason:'no-road'};
  const outdoor=p.category==='transport'||p.category==='outdoor'||['bench','gate','waste_basket','drinking_water'].includes(p.subclass||p.class);
  const candidates=data.buildings.map(b=>({b,hit:inside(origin,b.rings),gap:dist(origin,closest(origin,b.rings[0]))}))
    .filter(v=>{
      if(v.hit)return true;
      if(outdoor||v.gap>5||insideRing(origin,v.b.rings[0]))return false;
      const wall=closest(origin,v.b.rings[0]);
      return !data.water.some(poly=>inside(origin,poly)||poly.some(r=>cuts(origin,wall,r)))&&
        !data.roads.some(r=>!['path','pedestrian'].includes(r.kind)&&cuts(origin,wall,[r.a,r.b]));
    })
    .sort((a,b)=>Number(b.hit)-Number(a.hit)||a.gap-b.gap||a.b.ref.localeCompare(b.b.ref));
  const first=candidates[0],second=candidates[1];
  if(first&&second&&first.hit===second.hit&&(first.hit||second.gap-first.gap<1)){
    result.match='ambiguous';result.reason='ambiguous';return result;
  }
  const building=first?.b;
  if(building){
    result.match=first.hit?'inside':'nearby';result.buildingRef=building.ref;result.sourceBuilding=building.source;
    result.outline=building.rings.map(r=>r.map(geo));result.distanceToBuilding=first.hit?0:first.gap;
  }
  if(!complete){result.reason='incomplete';return result;}
  if(p.indoor||p.level!=null&&Number(p.level)!==0||p.layer!=null&&Number(p.layer)!==0){result.reason='level';return result;}
  const obstacles=[...data.buildings.map(b=>b.rings),...data.water];
  const clear=(q:P)=>!obstacles.some(poly=>inside(q,poly));
  const roads=data.roads.map(road=>({road,q:project(origin,road.a,road.b)}))
    .filter(v=>dist(v.q,origin)<=65).sort((a,b)=>dist(a.q,origin)-dist(b.q,origin));
  let best=Infinity;
  if(roads.length)result.reason='blocked';
  for(const {road,q} of roads){
    const wall=building?closest(q,building.rings[0]):origin;
    const len=dist(wall,q),walk=road.kind==='path'||road.kind==='pedestrian';
    const curb=walk?0:widths[road.kind]/2+.8;
    if(!Number.isFinite(curb)||len>40||building&&len<curb+.85||!clear(q))continue;
    const access=len>curb?mix(wall,q,1-curb/len):wall;
    const start=building?mix(wall,q,.15/len):wall;
    if(!clear(start)||!clear(access)||obstacles.some(poly=>poly.some(r=>cuts(start,q,r))))continue;
    if(![access,{x:access.x+.55,y:access.y},{x:access.x-.55,y:access.y},{x:access.x,y:access.y+.55},{x:access.x,y:access.y-.55}].every(clear))continue;
    if(data.roads.some(r=>r!==road&&!['path','pedestrian'].includes(r.kind)&&cuts(start,access,[r.a,r.b])))continue;
    if(data.roads.some(r=>!['path','pedestrian'].includes(r.kind)&&dist(access,project(access,r.a,r.b))<widths[r.kind]/2+.25))continue;
    const score=dist(origin,wall)+len+(walk?0:3);
    if(score>=best)continue;
    best=score;result.roadRef=road.ref;result.roadClass=road.kind;result.roadPoint=geo(q);
    result.frontage=building?geo(wall):null;result.accessPoint=geo(access);result.distanceToRoad=len;result.reason='candidate';
    const parallel=data.labels.filter(l=>l.kind===road.kind&&Math.abs((l.b.x-l.a.x)*(road.b.x-road.a.x)+(l.b.y-l.a.y)*(road.b.y-road.a.y))>.9*dist(l.a,l.b)*dist(road.a,road.b))
      .map(l=>({name:l.name,d:dist(q,project(q,l.a,l.b))})).filter(l=>l.d<3).sort((a,b)=>a.d-b.d);
    result.roadName=parallel[0]?.name||null;
  }
  return result;
}
