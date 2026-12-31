import {classifyRings,type VectorTile} from '@mapbox/vector-tile';
import type {GeoPoint} from '@worldsandbox/world-schema';
import {EARTH_CIRC_M,HALF_EARTH_CIRC_M,mercatorToWgs84,wgs84ToMercator} from './tile-coord';
import {streetEligible} from './place-spatial';

// Ground travel in the global renderer uses extruded building AABBs, not just polygons.
export const roadWidths:Record<string,number>={motorway:16,trunk:13,primary:11,secondary:9,tertiary:7.5,minor:5.5,service:4,path:2.2};
const tileSize=EARTH_CIRC_M/16384;
type P={x:number;z:number};
type Box=[number,number,number,number];
type Segment={a:P;b:P;width:number};
function nearest(p:P,{a,b}:Segment){
  const x=b.x-a.x,z=b.z-a.z;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.z-a.z)*z)/(x*x+z*z||1)));
  return {x:a.x+t*x,z:a.z+t*z};
}
const gap=(a:P,b:P)=>Math.hypot(a.x-b.x,a.z-b.z);
export function landingField(tile:VectorTile,tx:number,ty:number){
  const left=tx*tileSize-HALF_EARTH_CIRC_M,top=HALF_EARTH_CIRC_M-ty*tileSize;
  const scale=Math.max(.15,Math.cos(mercatorToWgs84(left,top-tileSize/2)[1]*Math.PI/180));
  const width=tileSize*scale;
  const buildings:Box[]=[],hazards:Segment[]=[],paths:Segment[]=[],water:P[][]=[];
  for(const name of ['building','water','waterway','transportation']){
    const layer=tile.layers[name];if(!layer)continue;
    for(let i=0;i<layer.length;i++){
      const f=layer.feature(i),q=f.properties;
      const point=(p:{x:number;y:number})=>({x:p.x*width/f.extent,z:p.y*width/f.extent});
      if(name==='building'||name==='water'){
        if(f.type!==3||name==='building'&&(q.hide_3d||Number(q.render_min_height)>=2.2))continue;
        for(const [ring] of classifyRings(f.loadGeometry())){
          if(name==='water'){water.push(ring.map(point));continue;}
          const box:Box=[Infinity,-Infinity,Infinity,-Infinity];
          for(const raw of ring){const {x,z}=point(raw);box[0]=Math.min(box[0],x);box[1]=Math.max(box[1],x);box[2]=Math.min(box[2],z);box[3]=Math.max(box[3],z);}
          buildings.push(box);
        }
      }else if(f.type===2){
        const cls=String(q.class),walk=name==='transportation'&&['path','pedestrian','living_street'].includes(cls)&&streetEligible(q);
        for(const line of f.loadGeometry())for(let j=1;j<line.length;j++){
          const a=point(line[j-1]),b=point(line[j]);if(gap(a,b)<.4)continue;
          (walk?paths:hazards).push({a,b,width:name==='waterway'?2:(roadWidths[cls]??4)/2});
        }
      }
    }
  }
  const local=(p:GeoPoint)=>{const [mx,my]=wgs84ToMercator(p.lon,p.lat);return {x:(mx-left)*scale,z:(top-my)*scale};};
  const geo=(p:P)=>{const [lon,lat]=mercatorToWgs84(left+p.x/scale,top-p.z/scale);return {lon,lat};};
  function clear(p:P){
    // Require an interior tile margin so neighbouring clipped geometry cannot create a false exit.
    if(Math.min(p.x,p.z,width-p.x,width-p.z)<35)return false;
    if(buildings.some(([l,r,t,b])=>p.x>l-1&&p.x<r+1&&p.z>t-1&&p.z<b+1))return false;
    if(hazards.some(h=>gap(nearest(p,h),p)<h.width+.9))return false;
    for(const ring of water){
      let wet=false;
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i];
        if(gap(p,nearest(p,{a,b,width:0}))<1)return false;
        if((a.z>p.z)!==(b.z>p.z)&&p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x)wet=!wet;
      }
      if(wet)return false;
    }
    return true;
  }
  function exit(p:P){
    if(!clear(p))return null;
    let best=0,yaw:number|null=null;
    for(const line of paths){
      if(gap(nearest(p,line),p)>.18)continue;
      for(const end of [line.a,line.b]){
        const d=gap(p,end);if(d<6)continue;
        let length=0;
        for(let i=1;i<=Math.min(36,Math.floor(2*d));i++){
          if(!clear({x:p.x+(end.x-p.x)*i*.5/d,z:p.z+(end.z-p.z)*i*.5/d}))break;
          length=i*.5;
        }
        if(length>=6&&length>best){best=length;yaw=Math.atan2(end.x-p.x,end.z-p.z);}
      }
    }
    return yaw;
  }
  return {
    valid:(p:GeoPoint)=>exit(local(p))!==null,
    heading:(p:GeoPoint)=>exit(local(p)),
    find(source:GeoPoint){
      const o=local(source);
      const choices=paths.map(s=>nearest(o,s)).filter(q=>gap(q,o)<=45).sort((a,b)=>gap(o,a)-gap(o,b));
      const hit=choices.find(p=>exit(p)!==null);return hit?geo(hit):null;
    },
  };
}
