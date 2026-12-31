import * as T from 'three';

export interface Paving {
  spots: Record<string,[number,number]>;
  groups: {name:string;first:number;count:number}[];
  roads: {id:number;ground:boolean;width:number;oneway:string|null}[];
  links: [string,number,number,number,number,number][];
}
const colors:Record<string,string>={steps:'#9c9283',asphalt:'#58595b',walk:'#c3b7a8',apron:'#b5a593',curb:'#a39b91',lane:'#ede8dc',crossing:'#efca61',ramp:'#c3b7a8'};
const cell=(x:number)=>Math.floor(x/10);
const key=(x:number,z:number)=>x*2048+z;

// One spatial index over exactly the triangles emitted by the offline baker.
export class MongKokStreet {
  private solid=new Map<number,number[]>();
  private surface=new Map<number,number[]>();
  private doors=new Map<number,number[]>();
  readonly group=new T.Group();
  readonly bytes:number;
  constructor(readonly paving:Paving, private v:Float32Array){
    let end=0;
    for(const {name,first,count} of paving.groups){
      if(first!==end || count%3 || first+count>v.length/3) throw Error('Invalid HK street range');
      end+=count;
      if(name!=='solid'){
        const g=new T.BufferGeometry();
        g.setAttribute('position',new T.BufferAttribute(v.subarray(first*3,end*3),3));
        g.computeVertexNormals();
        const m=new T.Mesh(g,new T.MeshLambertMaterial({color:colors[name],side:T.DoubleSide}));
        m.name='hk-'+name; m.receiveShadow=true;
        this.group.add(m);
      }
      if(!['solid','asphalt','walk','apron','ramp','steps'].includes(name)) continue;
      const index=name==='solid'?this.solid:this.surface;
      for(let i=first*3;i<end*3;i+=9){
        const x0=cell(Math.min(v[i],v[i+3],v[i+6])), x1=cell(Math.max(v[i],v[i+3],v[i+6]));
        const z0=cell(Math.min(v[i+2],v[i+5],v[i+8])),z1=cell(Math.max(v[i+2],v[i+5],v[i+8]));
        for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) this.add(index,key(x,z),i);
      }
    }
    if(end*3!==v.length) throw Error('Unmapped HK street geometry');
    paving.links.forEach(([,x,,z,u,w],i)=>{
      for(let a=cell(Math.min(x,u)-1.6);a<=cell(Math.max(x,u)+1.6);a++)
        for(let b=cell(Math.min(z,w)-1.6);b<=cell(Math.max(z,w)+1.6);b++)this.add(this.doors,key(a,b),i);
    });
    this.bytes=v.byteLength*2;
  }
  private add(index:Map<number,number[]>,k:number,i:number){
    const list=index.get(k);
    if(list) list.push(i); else index.set(k,[i]);
  }
  private sample(i:number,x:number,z:number){
    const p=this.v, dx=x-p[i],dz=z-p[i+2];
    const ax=p[i+3]-p[i],az=p[i+5]-p[i+2],bx=p[i+6]-p[i],bz=p[i+8]-p[i+2];
    const det=ax*bz-az*bx;
    if(Math.abs(det)<1e-9)return null;
    const u=(dx*bz-dz*bx)/det,w=(dz*ax-dx*az)/det;
    return u>=-1e-7 && w>=-1e-7 && u+w<=1.0000001 ? p[i+1]*(1-u-w)+p[i+4]*u+p[i+7]*w : null;
  }
  height(x:number,z:number){
    let level=Math.abs(x)<=445 && Math.abs(z)<=335 ? -.02 : 0;
    for(const i of this.surface.get(key(cell(x),cell(z)))??[]){
      const h=this.sample(i,x,z);
      if(h!==null) level=Math.max(level,h);
    }
    return level;
  }
  private near(x:number,z:number,a:number,b:number,c:number,d:number,r:number){
    const dx=c-a,dz=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
    return (x-a-t*dx)**2+(z-b-t*dz)**2<=r*r;
  }
  atEntrance(x:number,z:number){
    for(const i of this.doors.get(key(cell(x),cell(z)))??[]){
      const [,a,,b,c,d]=this.paving.links[i];
      if(this.near(x,z,a,b,c,d,1.55)) return true;
    }
    return false;
  }
  blocked(x:number,z:number,r=.34){
    const p=this.v;
    for(let a=cell(x-r);a<=cell(x+r);a++)for(let b=cell(z-r);b<=cell(z+r);b++){
      for(const i of this.solid.get(key(a,b))??[]){
        if(this.sample(i,x,z)!==null) return true;
        for(let j=0;j<9;j+=3){
          const k=i+(j+3)%9;
          if(this.near(x,z,p[i+j],p[i+j+2],p[k],p[k+2],r))return true;
        }
      }
    }
    return false;
  }
  canPlace(x:number,z:number,r:number){
    return this.height(x,z)>.13 && !this.blocked(x,z,r) && !this.atEntrance(x,z);
  }
}
