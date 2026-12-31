import * as T from 'three';

type Point = [number, number, number];
const cube = new T.BoxGeometry().toNonIndexed();
const foliage = new T.IcosahedronGeometry(1, 0);
const rod = new T.CylinderGeometry(.78, 1, 1, 6, 1, true).toNonIndexed();
const tire = new T.TorusGeometry(.326, .021, 4, 16).rotateY(Math.PI / 2).toNonIndexed();
const up = new T.Vector3(0, 1, 0);
const matte = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });

// Build small, opaque props into a single vertex-colour batch. No scene nodes
// per spoke, branch or masonry joint. Coordinates are in metres, local +Z forward.
export class Shapes {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private model = new T.Matrix4();
  private color = new T.Color();
  private point = new T.Vector3();

  at(x = 0, y = 0, z = 0, yaw = 0) {
    this.model.makeRotationY(yaw).setPosition(x, y, z);
  }

  private stamp(g: T.BufferGeometry, matrix: T.Matrix4, color: string) {
    matrix.premultiply(this.model);
    this.color.set(color);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const p = this.point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      this.xyz.push(p.x, p.y, p.z);
      this.rgb.push(this.color.r, this.color.g, this.color.b);
    }
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.stamp(cube, new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z), color);
  }

  cyl(color:string, x:number, y:number, z:number, top:number, bottom:number, height:number, sides=8) {
    const indexed = new T.CylinderGeometry(top,bottom,height,sides);
    const shape = indexed.toNonIndexed();
    this.stamp(shape,new T.Matrix4().makeTranslation(x,y,z),color);
    shape.dispose();
    indexed.dispose();
  }

  crown(color: string, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) {
    this.stamp(foliage, new T.Matrix4().makeRotationY(angle).scale(new T.Vector3(w,h,d)).setPosition(x,y,z), color);
  }

  wheel(z: number) {
    this.stamp(tire, new T.Matrix4().makeTranslation(0,.347,z), '#252833');
  }

  bar(color: string, a: Point, b: Point, radius: number, square = false) {
    const from = new T.Vector3(...a), to = new T.Vector3(...b);
    const length = from.distanceTo(to);
    const axis = new T.Quaternion().setFromUnitVectors(up, to.clone().sub(from).normalize());
    const r = square ? 2 * radius : radius;
    this.stamp(square ? cube : rod, new T.Matrix4().compose(from.lerp(to,.5), axis, new T.Vector3(r,length,r)),color);
  }

  quad(color: string, a: Point, b: Point, c: Point, d: Point) {
    this.color.set(color);
    for (const v of [a,b,c, a,c,d]) {
      const p = this.point.fromArray(v).applyMatrix4(this.model);
      this.xyz.push(p.x,p.y,p.z);
      this.rgb.push(this.color.r,this.color.g,this.color.b);
    }
  }

  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    g.computeVertexNormals();
    return g;
  }

  mesh(cast = true) {
    const m = new T.Mesh(this.geometry(), matte);
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  }
}
