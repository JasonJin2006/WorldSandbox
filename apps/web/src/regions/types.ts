import * as THREE from 'three';
import type { DynamicCollider } from '../collision';

export interface RegionLandmark {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  kind: 'landmark' | 'transit' | 'plaza';
}

export interface RegionViewPreset {
  overview: { pos: [number, number, number]; target: [number, number, number] };
  street: { pos: [number, number, number]; target: [number, number, number] };
}

export interface Map2DContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  scale: number;
  toX: (x: number) => number;
  toY: (z: number) => number;
  revisions: any[];
  showLayerPR: boolean;
}

export interface RegionController {
  readonly regionId: string;
  readonly group: THREE.Group;
  readonly views: RegionViewPreset;
  readonly landmarks: RegionLandmark[];
  readonly moveSpeed: number;
  readonly characterScale: number;
  load(): Promise<void>;
  setVisible(visible: boolean): void;
  update(nowSec: number, cameraDistance: number, camera?: THREE.PerspectiveCamera, velocity?: THREE.Vector3): void;
  applyRevisions(revisions: any[], apiBase: string): Promise<void>;
  resolveMove?(prevX: number, prevZ: number, nextX: number, nextZ: number, radius: number): { x: number; z: number };
  getDynamicColliders?(): DynamicCollider[];
  setPlayerPosition?(x: number, z: number): void;
  drawMap2D(m: Map2DContext): void;
  worldFromMapClick(normX: number, normY: number): { x: number; z: number };
}
