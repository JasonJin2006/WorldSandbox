import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  detectSharedSeams,
  exportBuildPackageZip,
  validateDomainMesh,
  type DomainValidationReport,
  type PackageManifest,
} from './build-package';

const MAX_GLB_BYTES = 4 * 1024 * 1024;

export interface OsmDesignDomain {
  id: string;
  regionId: string;
  label: string;
  source: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  groundY: number;
  height: number;
  /** Real OpenStreetMap footprint polygon in local XZ coordinates (open ring, >= 3 points). */
  polygon?: [number, number][];
}

function getFootprintRing(d: OsmDesignDomain): [number, number][] {
  if (d.polygon && d.polygon.length >= 3) return d.polygon;
  return [
    [d.minX, d.minZ],
    [d.maxX, d.minZ],
    [d.maxX, d.maxZ],
    [d.minX, d.maxZ],
  ];
}

export function domainCenter(d: OsmDesignDomain): [number, number] {
  return [(d.minX + d.maxX) * 0.5, (d.minZ + d.maxZ) * 0.5];
}

export function domainDimensions(d: OsmDesignDomain): { width: number; depth: number; area: number } {
  const width = Math.max(1, d.maxX - d.minX);
  const depth = Math.max(1, d.maxZ - d.minZ);
  let area = width * depth;
  if (d.polygon && d.polygon.length >= 3) {
    let s = 0;
    for (let i = 0; i < d.polygon.length; i++) {
      const [x1, z1] = d.polygon[i];
      const [x2, z2] = d.polygon[(i + 1) % d.polygon.length];
      s += x1 * z2 - x2 * z1;
    }
    const polyArea = Math.abs(s) * 0.5;
    if (polyArea > 1) area = polyArea;
  }
  return { width, depth, area };
}

export class DesignDomainSystem {
  readonly group = new THREE.Group();
  private boundaryGroup = new THREE.Group();
  private hoverMesh: THREE.Group | null = null;
  private selectedMesh: THREE.Group | null = null;
  private previewGroup = new THREE.Group();
  private violationGroup = new THREE.Group();
  private gltfLoader = new GLTFLoader();

  private domains = new Map<string, OsmDesignDomain>();
  private domainList: OsmDesignDomain[] = [];
  private hitBoxes: Array<{ domain: OsmDesignDomain; box: THREE.Box3 }> = [];

  hovered: OsmDesignDomain | null = null;
  selected: OsmDesignDomain | null = null;
  draftBuffer: ArrayBuffer | null = null;
  lastValidation: DomainValidationReport | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = 'osm-design-domain-system';
    this.group.visible = false;
    this.group.add(this.boundaryGroup, this.previewGroup, this.violationGroup);
    scene.add(this.group);
  }

  get domainCount(): number {
    return this.domainList.length;
  }

  private clearGroup(g: THREE.Group) {
    while (g.children.length) {
      const obj = g.children[0];
      g.remove(obj);
      obj.traverse((child: any) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m: THREE.Material) => m.dispose());
          else child.material.dispose();
        }
      });
    }
  }

  /** Activate using real OpenStreetMap / cadastral building footprints for the current region. */
  activate(domains: OsmDesignDomain[]) {
    this.domains.clear();
    this.domainList = domains;
    this.hitBoxes = [];
    this.clearGroup(this.boundaryGroup);
    this.setHovered(null);
    this.setSelected(null);

    const pts: number[] = [];
    for (const d of domains) {
      this.domains.set(d.id, d);
      const h = Math.max(3, d.height);
      this.hitBoxes.push({
        domain: d,
        box: new THREE.Box3(
          new THREE.Vector3(d.minX - 0.3, d.groundY - 0.5, d.minZ - 0.3),
          new THREE.Vector3(d.maxX + 0.3, d.groundY + h + 0.6, d.maxZ + 0.3)
        ),
      });

      const ring = getFootprintRing(d);
      const y0 = d.groundY + 0.35;
      const tickTop = y0 + 1.5;
      for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i];
        const [x1, z1] = ring[(i + 1) % ring.length];
        // Footprint perimeter edge
        pts.push(x0, y0, z0, x1, y0, z1);
        // Vertical corner marker (cap density on dense polygons)
        if (ring.length <= 8 || i % 2 === 0) {
          pts.push(x0, y0, z0, x0, tickTop, z0);
        }
      }
    }

    if (pts.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.renderOrder = 8;
      this.boundaryGroup.add(lines);
    }

    this.group.visible = true;
  }

  deactivate() {
    this.group.visible = false;
    this.setHovered(null);
    this.setSelected(null);
    this.clearPreview();
  }

  findById(id: string): OsmDesignDomain | null {
    return this.domains.get(id) ?? null;
  }

  /** Raycast directly against real OSM building design domain volumes. */
  pick(raycaster: THREE.Raycaster): OsmDesignDomain | null {
    if (!this.group.visible || !this.hitBoxes.length) return null;
    const hitPoint = new THREE.Vector3();
    let best: OsmDesignDomain | null = null;
    let bestDistSq = Infinity;
    for (const entry of this.hitBoxes) {
      if (raycaster.ray.intersectBox(entry.box, hitPoint)) {
        const dSq = raycaster.ray.origin.distanceToSquared(hitPoint);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = entry.domain;
        }
      }
    }
    return best;
  }

  private buildDomainVolumeGeometry(d: OsmDesignDomain, extraPad: number, height: number): THREE.BufferGeometry {
    const ring = getFootprintRing(d);
    if (d.polygon && d.polygon.length >= 3) {
      const shape = new THREE.Shape();
      // Shape is in XY; rotateX(-PI/2) maps (x, y) -> (x, 0, -y), so use -z for shape Y
      shape.moveTo(ring[0][0], -ring[0][1]);
      for (let i = 1; i < ring.length; i++) {
        shape.lineTo(ring[i][0], -ring[i][1]);
      }
      shape.closePath();
      const extrude = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      extrude.rotateX(-Math.PI / 2);
      extrude.translate(0, d.groundY + 0.25, 0);
      return extrude;
    }
    const w = Math.max(1, d.maxX - d.minX) + extraPad * 2;
    const dep = Math.max(1, d.maxZ - d.minZ) + extraPad * 2;
    const [cx, cz] = domainCenter(d);
    const box = new THREE.BoxGeometry(w, height, dep);
    box.translate(cx, d.groundY + 0.25 + height * 0.5, cz);
    return box;
  }

  private buildHighlightVolume(d: OsmDesignDomain, selected: boolean): THREE.Group {
    const grp = new THREE.Group();
    const h = Math.max(3, d.height) + (selected ? 0.9 : 0.4);
    const volGeo = this.buildDomainVolumeGeometry(d, selected ? 0.35 : 0.22, h);

    // Translucent frosted ice-white highlight volume enveloping the OSM building domain
    const volMat = new THREE.MeshBasicMaterial({
      color: selected ? 0xe8f3ff : 0xffffff,
      transparent: true,
      opacity: selected ? 0.28 : 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const volMesh = new THREE.Mesh(volGeo, volMat);
    volMesh.renderOrder = selected ? 11 : 10;
    grp.add(volMesh);

    // Crisp luminous white 3D contour edges
    const edges = new THREE.EdgesGeometry(volGeo, 20);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: selected ? 0.98 : 0.78,
      depthWrite: false,
    });
    const wire = new THREE.LineSegments(edges, lineMat);
    wire.renderOrder = selected ? 12 : 11;
    grp.add(wire);

    return grp;
  }

  setHovered(d: OsmDesignDomain | null) {
    const next = d && d.id !== this.selected?.id ? d : null;
    if (next?.id === this.hovered?.id) return;
    this.hovered = next;
    if (this.hoverMesh) {
      this.group.remove(this.hoverMesh);
      this.clearGroup(this.hoverMesh);
      this.hoverMesh = null;
    }
    if (next && this.group.visible) {
      this.hoverMesh = this.buildHighlightVolume(next, false);
      this.group.add(this.hoverMesh);
    }
  }

  setSelected(d: OsmDesignDomain | null) {
    this.selected = d;
    this.draftBuffer = null;
    this.lastValidation = null;
    this.clearPreview();
    this.clearViolations();
    if (this.hovered?.id === d?.id) this.setHovered(null);
    if (this.selectedMesh) {
      this.group.remove(this.selectedMesh);
      this.clearGroup(this.selectedMesh);
      this.selectedMesh = null;
    }
    if (d && this.group.visible) {
      this.selectedMesh = this.buildHighlightVolume(d, true);
      this.group.add(this.selectedMesh);
    }
  }

  clearPreview() {
    this.clearGroup(this.previewGroup);
  }

  clearViolations() {
    this.clearGroup(this.violationGroup);
  }

  renderViolations(d: OsmDesignDomain, report: DomainValidationReport) {
    this.clearViolations();
    const [cx, cz] = domainCenter(d);

    // 1. Out-of-bounds / overhang / height violation vertices
    if (report.outOfBoundsPoints.length > 0) {
      const pts = new Float32Array(report.outOfBoundsPoints.length * 3);
      for (let i = 0; i < report.outOfBoundsPoints.length; i++) {
        const [x, y, z] = report.outOfBoundsPoints[i];
        pts[i * 3] = cx + x;
        pts[i * 3 + 1] = d.groundY + y;
        pts[i * 3 + 2] = cz + z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const mat = new THREE.PointsMaterial({
        color: 0xff5c5c,
        size: 0.72,
        sizeAttenuation: true,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const cloud = new THREE.Points(geo, mat);
      cloud.renderOrder = 14;
      this.violationGroup.add(cloud);
    }

    // 2. Shared-seam / wall-foot continuity gap segments
    if (report.seamGapSegments.length > 0) {
      const segs = new Float32Array(report.seamGapSegments.length * 6);
      for (let i = 0; i < report.seamGapSegments.length; i++) {
        const [a, b] = report.seamGapSegments[i];
        segs[i * 6] = cx + a[0];
        segs[i * 6 + 1] = d.groundY + a[1];
        segs[i * 6 + 2] = cz + a[2];
        segs[i * 6 + 3] = cx + b[0];
        segs[i * 6 + 4] = d.groundY + b[1];
        segs[i * 6 + 5] = cz + b[2];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xff5c5c,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.renderOrder = 14;
      this.violationGroup.add(lines);
    }

    // 3. Grounding / floating warning ring at groundY
    if (report.floatingGapM > 0.25) {
      const ring = getFootprintRing(d);
      const pts: number[] = [];
      const y = d.groundY + 0.14;
      for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i];
        const [x1, z1] = ring[(i + 1) % ring.length];
        pts.push(x0, y, z0, x1, y, z1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xff5c5c,
        depthTest: false,
        transparent: true,
        opacity: 0.92,
      });
      const ringLines = new THREE.LineSegments(geo, mat);
      ringLines.renderOrder = 14;
      this.violationGroup.add(ringLines);
    }
  }

  /** Export a full 6-file Build Package (.zip) for the selected OSM building domain. */
  async exportPackage(d: OsmDesignDomain, baseRevisionId: string | null) {
    const [cx, cz] = domainCenter(d);
    const h = Math.max(3, d.height);
    const geo = this.buildDomainVolumeGeometry(d, 0, h);
    geo.translate(-cx, -(d.groundY + 0.25), -cz);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe2e4e8, roughness: 0.88 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = d.id;
    mesh.userData = { id: d.id, domainId: d.id, regionId: d.regionId };
    try {
      return await exportBuildPackageZip({
        domain: d,
        siblings: this.domainList,
        modelObject: mesh,
        baseRevisionId,
      });
    } finally {
      geo.dispose();
      mat.dispose();
    }
  }

  /** Export a 1:1 .glb of the selected OSM building footprint centered at local origin (0,0,0), ground at Y=0. */
  async exportDomainGlb(d: OsmDesignDomain) {
    const [cx, cz] = domainCenter(d);
    const h = Math.max(3, d.height);
    const geo = this.buildDomainVolumeGeometry(d, 0, h);
    geo.translate(-cx, -(d.groundY + 0.25), -cz);

    const mat = new THREE.MeshStandardMaterial({ color: 0xe2e4e8, roughness: 0.88 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = d.id;
    const dims = domainDimensions(d);
    mesh.userData = {
      domainId: d.id,
      regionId: d.regionId,
      source: d.source,
      footprintMeters: [Number(dims.width.toFixed(2)), Number(dims.depth.toFixed(2))],
      heightMeters: Number(h.toFixed(2)),
      center: [Number(cx.toFixed(2)), Number(d.groundY.toFixed(2)), Number(cz.toFixed(2))],
      note: 'WorldSandbox OSM Design Domain export. Keep footprint within boundary, ground at Y=0.',
    };

    const bytes = (await new GLTFExporter().parseAsync(mesh, { binary: true })) as ArrayBuffer;
    const blob = new Blob([bytes], { type: 'model/gltf-binary' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${d.id.replace(/[^a-zA-Z0-9._-]/g, '_')}.glb`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    geo.dispose();
    mat.dispose();
  }

  /** Load, preview, and run full geometric continuity & boundary validation on an imported GLB. */
  async previewAndValidateBuffer(
    d: OsmDesignDomain,
    buffer: ArrayBuffer,
    manifest: PackageManifest | null,
    currentBaseRevisionId: string | null
  ): Promise<DomainValidationReport> {
    if (buffer.byteLength > MAX_GLB_BYTES) {
      throw new Error('GLB 文件超过 4 MB 上限');
    }
    const gltf = await new Promise<any>((resolve, reject) => {
      this.gltfLoader.parse(buffer.slice(0), '', resolve, reject);
    });
    const root: THREE.Object3D = gltf.scene || gltf.scenes?.[0];
    if (!root) throw new Error('GLB 中未找到有效 3D 场景');

    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);

    const extracted: number[] = [];
    const tmp = new THREE.Vector3();
    root.traverse((obj: any) => {
      if (obj.isLight) {
        obj.visible = false;
        return;
      }
      if (obj.isMesh && obj.geometry) {
        const g = obj.geometry as THREE.BufferGeometry;
        const pos = g.attributes.position;
        if (!pos) return;
        const idx = g.index;
        if (idx) {
          for (let i = 0; i < idx.count; i++) {
            const vi = idx.getX(i);
            tmp.fromBufferAttribute(pos, vi).applyMatrix4(obj.matrixWorld);
            extracted.push(tmp.x, tmp.y, tmp.z);
          }
        } else {
          for (let i = 0; i < pos.count; i++) {
            tmp.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            extracted.push(tmp.x, tmp.y, tmp.z);
          }
        }
        // Strip external bitmaps so imported models match WorldSandbox daylight matte aesthetic
        const hasVcol = Boolean(g.attributes.color);
        const origMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const baseCol = origMat?.color ? origMat.color.clone() : new THREE.Color(0xdcdad4);
        obj.material = new THREE.MeshStandardMaterial({
          color: hasVcol ? 0xffffff : baseCol,
          vertexColors: hasVcol,
          roughness: 0.88,
          metalness: 0.04,
        });
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    const positions = new Float32Array(extracted);
    const seams = detectSharedSeams(d, this.domainList);
    const report = validateDomainMesh({
      domain: d,
      seams,
      positions,
      byteLength: buffer.byteLength,
      manifest,
      currentBaseRevisionId,
    });

    const [cx, cz] = domainCenter(d);
    root.position.set(cx, d.groundY, cz);
    this.clearPreview();
    this.previewGroup.add(root);
    this.lastValidation = report;
    this.draftBuffer = report.ok ? buffer : null;
    if (!report.ok) {
      this.renderViolations(d, report);
    } else {
      this.clearViolations();
    }
    return report;
  }

  /** Load & validate a player-imported .glb against the selected OSM building domain footprint. */
  async previewGlbBuffer(d: OsmDesignDomain, buffer: ArrayBuffer): Promise<{ tris: number; sizeText: string }> {
    const report = await this.previewAndValidateBuffer(d, buffer, null, null);
    return { tris: report.tris, sizeText: report.sizeText };
  }

  async previewGlbUrl(d: OsmDesignDomain, url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('无法拉取该版本的 GLB 文件');
    const ab = await res.arrayBuffer();
    const prevDraft = this.draftBuffer;
    const prevVal = this.lastValidation;
    const info = await this.previewGlbBuffer(d, ab);
    this.clearViolations();
    this.draftBuffer = prevDraft;
    this.lastValidation = prevVal;
    return info;
  }
}
