import * as T from 'three';

interface StreetData { version: number; gridMM: number[]; bases: Record<string,number>; datumNAP?: number }

export class StreetField {
  private data?: StreetData;
  async load() {
    const r = await fetch('/regions/nl-amsterdam/street.json');
    if (!r.ok) throw Error('Street field unavailable');
    this.setData(await r.json());
  }
  setData(data: StreetData) {
    if (data.version !== 1 || data.gridMM.length !== 129*129 || !data.gridMM.every(Number.isFinite)) throw Error('Invalid street field');
    this.data = data;
  }
  base(id: string) { return this.data?.bases[id] ?? 0; }
  height(x: number, z: number) {
    if (!this.data || Math.max(Math.abs(x),Math.abs(z)) >= 128) return 0;
    const u=(x+128)/2, v=(z+128)/2, col=Math.floor(u), row=Math.floor(v);
    const a=u-col, b=v-row, i=row*129+col, h=this.data.gridMM;
    return ((h[i]*(1-a)+h[i+1]*a)*(1-b)+(h[i+129]*(1-a)+h[i+130]*a)*b)/1000;
  }
  // Subdivision depends only on the two endpoints, so shared edges agree.
  drape(points: number[][], maxEdge = 3.5) {
    const positions: number[] = [], indices: number[] = [];
    const vertices = new Map<string, number>();
    const vertex = (x: number, z: number) => {
      const key = `${x}:${z}`;
      const cached = vertices.get(key);
      if (cached !== undefined) return cached;
      const id = positions.length / 3;
      positions.push(x, this.height(x,z), z);
      vertices.set(key,id);
      return id;
    };
    // Always split the longest edge. Selecting a shorter edge on a skinny
    // triangle can produce a non-terminating sequence of near-identical faces.
    const edge = (a: number, b: number) =>
      (positions[3*a]-positions[3*b])**2 + (positions[3*a+2]-positions[3*b+2])**2;
    const tri = (a:number,b:number,c:number) => {
      const ab=edge(a,b), bc=edge(b,c), ca=edge(c,a);
      if (Math.max(ab,bc,ca) <= maxEdge*maxEdge) {
        indices.push(a,b,c);
        return;
      }
      if (bc>ab && bc>=ca) [a,b,c]=[b,c,a];
      else if (ca>ab && ca>bc) [a,b,c]=[c,a,b];
      const m=vertex((positions[3*a]+positions[3*b])/2,(positions[3*a+2]+positions[3*b+2])/2);
      tri(a,m,c); tri(m,b,c);
    };
    const ids = points.map(([x,,z])=>vertex(x,z));
    for (let i=0;i<ids.length;i+=3) tri(ids[i],ids[i+1],ids[i+2]);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }
  liftProps(group:T.Object3D) {
    const matrix=new T.Matrix4();
    group.traverse(obj=>{
      if(obj instanceof T.InstancedMesh) {
        for(let i=0;i<obj.count;i++) {
          obj.getMatrixAt(i,matrix);
          matrix.elements[13]+=this.height(matrix.elements[12],matrix.elements[14]);
          obj.setMatrixAt(i,matrix);
        }
        obj.instanceMatrix.needsUpdate=true;
      } else if(obj instanceof T.Mesh) {
        const p=obj.geometry.getAttribute('position');
        for(let i=0;i<p.count;i++) {
          const y=p.getY(i);
          if(y> -1) p.setY(i,y+this.height(p.getX(i),p.getZ(i)));
        }
        p.needsUpdate=true;
      }
    });
  }
}
