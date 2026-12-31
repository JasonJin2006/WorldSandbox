import { StreetField } from './street-field';
import * as T from 'three';

type Item = {id:string; first:number; count:number; color:string; rings:number[][][]};

export function shibuyaOrigin(lat:number,lon:number) {
  if (!['localhost','127.0.0.1'].includes(location.hostname) ||
      !new URLSearchParams(location.search).has('plateau')) return null;
  const origin={lat:35.6595,lon:139.7016};
  return Math.abs(lat-origin.lat)*111320<128 && Math.abs(lon-origin.lon)*90450<128 ? origin : null;
}

// Opt-in local evaluation only. No third-party tiles are bundled with the client.
export class PlateauSample {
  private road?:T.Mesh;
  private detail?:T.Mesh;
  private shells?:T.Mesh;
  private generated: {id:string; rings:number[][][]; first:number; bodyEnd:number; end:number; windows:number; door:number[]|null}[]=[];
  private ranges: {id:string; shellEnd:number; detailEnd:number}[]=[];
  private footprints: number[][][]=[];
  readonly group = new T.Group();
  private constructor(readonly street:StreetField, readonly mesh:T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>, readonly items:Item[]) {}

  static async load(signal:AbortSignal) {
    const root='/local-evaluation/shibuya/';
    const [meta,bin,ground,foot,facades,attributes]=await Promise.all(['manifest.json','mesh.bin','street.json','foundations.bin','facades.bin','facades.json'].map(file=>fetch(root+file,{signal})));
    if(!meta.ok || !bin.ok || !ground.ok || !foot.ok || !facades.ok || !attributes.ok) throw Error('Missing local PLATEAU sample');
    const {items,origin,credit}=await meta.json() as {items:Item[]; origin:number[];credit:string};
    const positions=new Float32Array(await bin.arrayBuffer());
    if(origin[0]!==139.7016 || origin[1]!==35.6595 || !positions.every(Number.isFinite)) throw Error('Unexpected PLATEAU coordinates');
    const data=await ground.json();
    const street=new StreetField();
    street.setData(data);
    const colors=new Float32Array(positions.length);
    let end=0;
    for(const item of items){
      if(item.first!==end || !Number.isInteger(item.count) || item.count<=0) throw Error('Invalid feature range');
      end+=item.count;
      if(end*9>positions.length) throw Error('Missing feature vertices');
      const color=new T.Color(item.color);
      const base=street.base(item.id);
      if(!Number.isFinite(data.bases[item.id])) throw Error('Missing PLATEAU foundation');
      for(let i=item.first*9;i<end*9;i+=3) {
        color.toArray(colors,i);
        positions[i+1]+=base;
      }
    }
    if(end*9!==positions.length) throw Error('Unmapped feature vertices');
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(positions,3));
    geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    const mesh=new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
    mesh.name=credit;
    mesh.castShadow=mesh.receiveShadow=true;
    const sample=new PlateauSample(street,mesh,items);
    sample.group.add(mesh);
    const add=(geometry:T.BufferGeometry,color:number,offset=0)=>{
      const layer=new T.Mesh(geometry,new T.MeshLambertMaterial({color,side:T.DoubleSide}));
      layer.position.y=offset;
      layer.receiveShadow=true;
      sample.group.add(layer);
      return layer;
    };
    const terrain=new T.PlaneGeometry(256,256,128,128).rotateX(-Math.PI/2);
    const p=terrain.getAttribute('position');
    for(let i=0;i<p.count;i++) p.setY(i,street.height(p.getX(i),p.getZ(i)));
    terrain.computeVertexNormals();
    add(terrain,0xbcb6ac,-.08);
    sample.road=add(street.drape(data.road,1.5),0x717985);
    const walls=new T.BufferGeometry();
    walls.setAttribute('position',new T.BufferAttribute(new Float32Array(await foot.arrayBuffer()),3));
    walls.computeVertexNormals();
    add(walls,0x88837d);
    sample.generated=(await attributes.json()).items;
    sample.footprints=[...items,...sample.generated].flatMap(item=>item.rings);
    const buffer=new Float32Array(await facades.arrayBuffer());
    if(!buffer.every(Number.isFinite)) throw Error('Invalid facade vertex');
    const shell:number[]=[], detail:number[]=[];
    let cursor=0;
    for(const item of sample.generated){
      if(item.first!==cursor || item.bodyEnd<cursor || item.end<item.bodyEnd || item.end*18>buffer.length) throw Error('Invalid facade ranges');
      for(let i=item.first*18;i<item.end*18;i++) (i<item.bodyEnd*18?shell:detail).push(buffer[i]);
      sample.ranges.push({id:item.id,shellEnd:shell.length/18,detailEnd:detail.length/18});
      cursor=item.end;
    }
    if(cursor*18!==buffer.length) throw Error('Unmapped facade vertices');
    const batch=(raw:number[])=>{
      const geometry=new T.BufferGeometry();
      const xyz=[],rgb=[];
      for(let i=0;i<raw.length;i+=6){
        xyz.push(raw[i],raw[i+1],raw[i+2]); rgb.push(raw[i+3],raw[i+4],raw[i+5]);
      }
      geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
      geometry.computeVertexNormals();
      const layer=new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
      layer.receiveShadow=true;
      sample.group.add(layer);
      return layer;
    };
    sample.shells=batch(shell);
    sample.detail=batch(detail);
    return sample;
  }

  update(camera:T.Camera){
    if(this.detail) this.detail.visible=camera.position.length()<(this.detail.visible?230:190);
  }

  facadeStats(){
    return {count:this.generated.length, windows:this.generated.reduce((n,b)=>n+b.windows,0),
      doors:this.generated.filter(b=>b.door).length, near:this.detail?.visible};
  }

  roadAt(x:number,z:number){
    if(!this.road) return null;
    const ray=new T.Raycaster(new T.Vector3(x,200,z),new T.Vector3(0,-1,0));
    return ray.intersectObject(this.road,false)[0]?.point.y ?? null;
  }

  get geometryBytes(){
    let bytes=0;
    for(const child of this.group.children){
      if(!(child instanceof T.Mesh)) continue;
      const g:T.BufferGeometry=child.geometry;
      for(const attr of Object.values(g.attributes)) bytes+=attr.array.byteLength;
      bytes+=g.index?.array.byteLength ?? 0;
    }
    return bytes;
  }

  covers(x:number,z:number){
    if(Math.abs(x)>150 || Math.abs(z)>150) return false;
    return this.footprints.some(ring=>{
      let inside=false;
      for(let i=1;i<ring.length;i++){
        const [a,b]=ring[i-1], [c,d]=ring[i];
        if((b>z)!==(d>z) && x<a+(z-b)*(c-a)/(d-b)) inside=!inside;
      }
      return inside;
    });
  }

  pickGenerated(ray:T.Raycaster){
    if(!this.shells || !this.detail) return null;
    const hit=ray.intersectObjects(this.detail.visible?[this.shells,this.detail]:[this.shells],false)[0];
    const face=hit?.faceIndex;
    if(face==null) return null;
    const key=hit.object===this.shells?'shellEnd':'detailEnd';
    return this.ranges.find(r=>face<r[key])?.id ?? null;
  }

  pick(ray:T.Raycaster){
    const face=ray.intersectObject(this.mesh,false)[0]?.faceIndex;
    if(face==null) return null;
    return this.items.find(item=>face>=item.first && face<item.first+item.count)?.id ?? null;
  }

  dispose(){
    this.group.removeFromParent();
    for(const child of this.group.children) {
      if(child instanceof T.Mesh){ child.geometry.dispose(); child.material.dispose(); }
    }
    this.group.clear();
  }
}
