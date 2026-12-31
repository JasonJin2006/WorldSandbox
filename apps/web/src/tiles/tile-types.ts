import * as THREE from 'three';

export type TileLifecycleState =
  | 'unloaded'
  | 'queued'
  | 'fetching'
  | 'decoding'
  | 'ready'
  | 'visible'
  | 'disposed';

export type TileLayerType =
  | 'terrain'
  | 'roads'
  | 'water'
  | 'buildings'
  | 'vegetation'
  | 'street_furniture';

export type TileLodLevel = 'high' | 'low' | 'whitebox' | 'hidden';

export type TileBbox3D = [number, number, number, number, number, number]; // minX, minY, minZ, maxX, maxY, maxZ
export type TileGeoBbox = [number, number, number, number]; // minLon, minLat, maxLon, maxLat

export interface TileDebugBox {
  id: string;
  regionId: string;
  lod: TileLodLevel;
  state: TileLifecycleState;
  bbox: TileBbox3D;
}

export interface TileBudgetConfig {
  maxConcurrentFetches: number;
  maxBuildsPerFrame: number;
  maxBuildMsPerFrame: number;
  maxMemoryBytes: number;
  maxRetries: number;
  retryBaseMs: number;
}

export interface TileSchedulerStats {
  activeVisible: number;
  queued: number;
  fetching: number;
  decoding: number;
  readyCached: number;
  disposedTotal: number;
  failedTotal: number;
  retriedTotal: number;
  staleDiscardedTotal: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  estimatedMemoryBytes: number;
  memoryBudgetBytes: number;
  lodCounts: Record<TileLodLevel, number>;
  lastLoadMs: number;
  lastBuildMs: number;
  avgLoadMs: number;
  avgBuildMs: number;
  rebuildCount: number;
  lastRebuildTiles: number;
  lastRebuildMs: number;
  providerSummaries: Record<string, { visible: number; cached: number; fetching: number; memoryBytes: number }>;
}

/**
 * Reserved interface for future real DEM elevation tiles (Phase 2 architectural hook).
 * Keeps terrain/building vertical anchoring decoupled from flat y=0 assumptions.
 */
export interface ElevationTileProvider {
  readonly id: string;
  sampleElevation(lon: number, lat: number): number;
  prefetchRegion?(minLon: number, minLat: number, maxLon: number, maxLat: number, zoom: number): Promise<void>;
  dispose(): void;
}

export class FlatElevationProvider implements ElevationTileProvider {
  readonly id = 'flat-ellipsoid-0';
  sampleElevation(_lon: number, _lat: number): number {
    return 0;
  }
  dispose(): void {}
}

export interface TileViewContext {
  camera: THREE.PerspectiveCamera;
  frustum: THREE.Frustum;
  focusPos: THREE.Vector3;
  playerPos: THREE.Vector3;
  velocity: THREE.Vector3;
  remoteBrowsing: boolean;
  viewportHeight: number;
  nowMs: number;
}

export interface TileTask {
  key: string;
  providerId: string;
  priority: number;
  essential?: boolean;
  estimatedBytes: number;
  execute: (signal: AbortSignal) => Promise<{ bytes: number; build: () => void } | null>;
  onError?: (err: unknown, attempt: number, willRetry: boolean) => void;
}

export interface TileProviderDebugSource {
  readonly providerId: string;
  getDebugBoxes(): TileDebugBox[];
  getProviderSummary(): {
    visible: number;
    cached: number;
    fetching: number;
    memoryBytes: number;
    lodCounts: Partial<Record<TileLodLevel, number>>;
  };
}
