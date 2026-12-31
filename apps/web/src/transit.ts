import * as T from 'three';
import {boardingRadius,nearestStop,stops,type Stop,type GeoPoint} from '@worldsandbox/world-schema';
import type {RegionController} from './regions/types';
import {showToast} from './ui/components';

export function addStopSigns(regions:Record<string,RegionController>){
  const globalSigns:{station:Stop;sign:T.Sprite}[]=[];
  for(const station of stops){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=144;
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='#253545';ctx.fillRect(0,0,512,144);
    ctx.fillStyle='#f5f3ed';ctx.fillRect(9,9,494,126);
    ctx.fillStyle='#253545';ctx.fillRect(15,15,110,114);
    ctx.textBaseline='middle';ctx.textAlign='center';ctx.font='bold 66px sans-serif';
    ctx.fillText(station.name,310,75,340);ctx.fillStyle='white';ctx.fillText('T',70,75);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    const sign=new T.Sprite(new T.SpriteMaterial({map,toneMapped:false}));sign.scale.set(2.2,.62,1);
    sign.position.set(station.x,3.15,station.z);sign.name=station.id;sign.raycast=()=>{};
    if(station.city)globalSigns.push({station,sign});
    else regions[station.region].group.add(sign);
  }
  return (parent:T.Group,local:(lon:number,lat:number)=>[number,number],enabled:boolean)=>{
    for(const {station,sign} of globalSigns){
      const [x,z]=local(station.lon,station.lat);
      if(!enabled||Math.hypot(x,z)>3000){sign.removeFromParent();continue;}
      sign.position.set(x,3.15,z);if(sign.parent!==parent)parent.add(sign);
    }
  };
}

type Route={from:Stop;to:Stop;goal:GeoPoint};
export class TransitGuide {
  route?:Route;
  private hint=document.getElementById('transitHint')!;
  private next=0;
  private text='';
  clear(){this.route=undefined;this.hint.hidden=true;}
  update(region:string,p:T.Vector3,heading:number,visible:boolean,riding:boolean,geo:GeoPoint,local:(lon:number,lat:number)=>[number,number]){
    if(!visible){this.hint.hidden=true;return;}
    if(performance.now()<this.next)return;
    this.next=performance.now()+120;
    const route=this.route;
    const station=route?.from??(region==='global-whitebox'?nearestStop(geo,region)?.stop:nearestLocal(region,p));
    if(!station||station.region!==region){this.hint.hidden=true;return;}
    const [sx,sz]=station.city?local(station.lon,station.lat):[station.x,station.z];
    const dx=sx-p.x,dz=sz-p.z,d=Math.hypot(dx,dz);
    if(!route&&d>boardingRadius){this.hint.hidden=true;return;}
    const arrow='↑↗→↘↓↙←↖'[(Math.round((heading-Math.atan2(dx,dz))*4/Math.PI)+16)%8];
    const text=d>boardingRadius?`${arrow} 到 ${station.name}　${Math.ceil(d)} m`:
      `${station.name}　${riding?'请先下车':route&&route.from.id!==route.to.id?'M 继续乘车':'M 公共交通'}`;
    this.hint.hidden=false;
    if(this.text!==text){this.text=text;this.hint.textContent=text;}
  }
  plan(player:GeoPoint,region:string,to:Stop,goal:GeoPoint){
    const from=nearestStop(player,region);
    if(!from){showToast('附近暂无已开放的公共交通');return;}
    this.route={from:from.stop,to,goal};
    showToast(from.stop.id===to.id?'目的地就在最近站附近，请步行前往':`先到${from.stop.name}，再按 M 乘车`);
  }
}
function nearestLocal(region:string,p:T.Vector3){
  let best:Stop|undefined,d=Infinity;
  for(const s of stops)if(s.region===region){
    const n=Math.hypot(p.x-s.x,p.z-s.z);if(n<d){d=n;best=s;}
  }
  return best;
}
