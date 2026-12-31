import type { StreetField } from './street-field';
import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { Shapes } from './ams-shapes';

// Y in metres. The BGT layers overlap (notably on the bridge) and object key
// order is not a height specification. Keep footways close to the doorsteps.
export const WATER = -2.15;
const surfaces: Record<string, [number, string]> = {
  begroeidterreindeel: [-.082, '#839963'], ondersteunendwegdeel: [-.068, '#8f9971'],
  overbruggingsdeel: [-.105, '#a89e91'], voetpad: [-.009, '#c7b6a4'],
  'rijbaan lokale weg': [-.051, '#898586'], parkeervlak: [-.035, '#a5988c'],
  inrit: [-.022, '#b3a290'], fietspad: [-.041, '#ad6c56'], 'OV-baan': [-.061, '#908d86'],
};

// An actual cutout for the canal, rather than a blue film on top of the road.
// Eliminate internal edges and walk the perimeter, ignoring the two pier holes.
function canalOutline(points: number[][]) {
  const edges = new Map<string, [T.Vector2, T.Vector2]>();
  for (let i = 0; i < points.length; i++) {
    const [x,,z] = points[i], [u,,v] = points[i % 3 === 2 ? i-2 : i+1];
    const key = [`${x},${z}`,`${u},${v}`].sort().join(':');
    if (!edges.delete(key)) edges.set(key,[new T.Vector2(x,-z),new T.Vector2(u,-v)]);
  }
  const remaining = [...edges.values()];
  const outline = [remaining.flat().reduce((a,b) => a.x < b.x ? a : b)];
  while (remaining.length) {
    const p = outline[outline.length-1];
    const i = remaining.findIndex(([a,b]) => p.equals(a) || p.equals(b));
    if (i < 0) throw new Error('Open BGT water boundary');
    const [a,b] = remaining.splice(i,1)[0];
    const next = p.equals(a) ? b : a;
    if (next.equals(outline[0])) break;
    outline.push(next);
  }
  return outline;
}

// Draw the reflected street into a modest target only near the water, using
// the existing cached shadow map. Far views retain a calm diffuse water colour.
function canal(g: T.BufferGeometry, time: T.IUniform<number>) {
  const m = new Reflector(g.rotateX(Math.PI / 2), {
    textureWidth: 512, textureHeight: 288, multisample: 0, clipBias: .001,
    shader: {
      uniforms: { color: {value:null}, tDiffuse: {value:null}, textureMatrix: {value:null}, uTime:{value:0}, strength:{value:0} },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 proj; varying vec3 world;
        void main(){
          world=(modelMatrix*vec4(position,1.)).xyz;
          proj=textureMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime,strength;
        varying vec4 proj; varying vec3 world;
        void main(){
          vec2 p=world.xz;
          vec3 viewDir=normalize(cameraPosition-world);
          float t=uTime*.9;
          float waves=sin(p.y*8.1+p.x*2.2+t+sin(p.x*2.6-t))+.5*sin(p.y*16.3+p.x*5.7-1.42*t)+.3*cos(p.x*13.+p.y*4.6+t);
          vec2 ripple=vec2(.003*sin(p.y*13.+t),.005*waves);
          vec3 reflection=texture2D(tDiffuse,clamp(proj.xy/proj.w+ripple,.002,.998)).rgb;
          float angle=1.-clamp(viewDir.y,0.,1.);
          float bank=abs(p.x+83.7+.124*p.y);
          vec3 water=mix(vec3(.039,.128,.134),vec3(.073,.195,.216),angle);
          water*=1.-.48*smoothstep(9.,14.,bank);
          water=mix(water,reflection*vec3(.70,.83,.84),strength*(.12+.41*angle*angle));
          water+=.006*waves+.032*smoothstep(1.36,1.78,waves)*strength;
          gl_FragColor=vec4(water,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  m.rotation.x = -Math.PI/2;
  m.position.y = WATER;
  const mat = m.material as T.ShaderMaterial;
  mat.side = T.DoubleSide;
  mat.uniforms.uTime = time;
  const drawReflection = m.onBeforeRender.bind(m);
  const lastCamPos = new T.Vector3(Infinity, Infinity, Infinity);
  const lastCamQuat = new T.Quaternion();
  let frameTick = 0;
  let hasReflection = false;
  m.onBeforeRender = (...args) => {
    const cam = args[2];
    const p = cam.position;
    const distance = Math.hypot(p.x+83.7+.124*p.z, p.y);
    mat.uniforms.strength.value = 1 - T.MathUtils.smoothstep(distance, 34, 54);
    if (distance < 54) {
      frameTick++;
      const moved = p.distanceToSquared(lastCamPos) > 0.08 || lastCamQuat.angleTo(cam.quaternion) > 0.02;
      if (!hasReflection || (moved && frameTick % 3 === 0) || frameTick % 18 === 0) {
        drawReflection(...args);
        lastCamPos.copy(p);
        lastCamQuat.copy(cam.quaternion);
        hasReflection = true;
      }
    }
  };
  return m;
}

// Mipmapped paving, oriented with the two main streets. Mortar is only a
// fraction of the contrast of the building silhouette, including at grazing angles.
function paving(sidewalk: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = sidewalk ? '#b0aca8' : '#a5a2a0'; ctx.fillRect(0,0,512,512);
  let seed = 712;
  const w = sidewalk ? 64 : 32, h = sidewalk ? 64 : 16;
  for (let y=0;y<512;y+=h) {
    const shift = !sidewalk && y/h%2 ? -w/2 : 0;
    for (let x=shift;x<512;x+=w) {
      seed = seed*16807%2147483647;
      const c = 239 + seed%15;
      ctx.fillStyle = `rgb(${c},${c},${c-1})`;
      ctx.fillRect(x+1, y+1, w-1, h-1);
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.anisotropy=4;
  return tex;
}

export function buildGround(group: T.Group, layers: Record<string,number[][]>, time: T.IUniform<number>, street: StreetField) {
  const edge = canalOutline(layers.waterdeel);
  const base = new T.Shape([new T.Vector2(-140,-141),new T.Vector2(-140,159),new T.Vector2(140,159),new T.Vector2(140,-141)]);
  base.holes.push(new T.Path(edge));
  const flat = new T.ShapeGeometry(base).rotateX(-Math.PI/2);
  const a = flat.getAttribute('position');
  const points = Array.from(flat.index!.array,i=>[a.getX(i),0,a.getZ(i)]);
  const skin = street.drape(points,4);
  flat.dispose();
  const slab = new T.Mesh(skin,new T.MeshLambertMaterial({color:'#bcb3a4'}));
  slab.position.y=-.125;
  slab.receiveShadow=true;
  group.add(slab);
  const quay = new Shapes();
  for (let i=0;i<edge.length;i++) {
    const a=edge[i], b=edge[(i+1)%edge.length];
    if (Math.abs(a.y)===127 && a.y===b.y) continue;
    const length = a.distanceTo(b);
    quay.at((a.x+b.x)/2,0,-(a.y+b.y)/2,Math.atan2(b.x-a.x,a.y-b.y));
    quay.box('#955c47',0,-1.19,0,.24,2.35,length+.02);
    if (Math.abs(a.y-b.y)>8 && Math.abs(a.y-b.y)<11 && a.y<-50 && b.y<-50) continue;
    quay.box('#d6c9b5',0,.012,0,.46,.19,length+.012);
    quay.box('#514e46',0,-1.99,0,.29,.38,length+.01);
  }
  const bank=quay.mesh();
  street.liftProps(bank);
  group.add(bank);
  const pavingStone = paving(true), pavers = paving(false);
  for (const [key,points] of Object.entries(layers)) {
    if (key==='waterdeel') {
      const water = new T.BufferGeometry();
      water.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3));
      group.add(canal(water,time));
      continue;
    }
    const g = street.drape(points);
    const coords = g.getAttribute('position').array;
    const [y,color] = surfaces[key] ?? [-.095,'#aba495'];
    const paved = key==='voetpad' || key==='inrit';
    const map = key.includes('terreindeel') || key==='ondersteunendwegdeel' ? null : paved ? pavingStone : pavers;
    if (map) {
      const uv=new Float32Array(coords.length/3*2);
      for(let i=0,j=0;i<coords.length;i+=3) {
        const x=coords[i], z=coords[i+2];
        uv[j++]=(x*.99+z*.145)/4.8; uv[j++]=(z*.99-x*.145)/4.8;
      }
      g.setAttribute('uv',new T.BufferAttribute(uv,2));
    }
    const mesh = new T.Mesh(g, new T.MeshLambertMaterial({color,map,side:T.DoubleSide}));
    mesh.position.y=y;
    mesh.receiveShadow=true;
    group.add(mesh);
  }
}
