import * as THREE from 'three';
import type { TileDebugBox, TileLodLevel, TileSchedulerStats } from './tile-types';

const LOD_COLOR: Record<TileLodLevel, THREE.Color> = {
  high: new THREE.Color('#22c55e'), // emerald: near refined
  low: new THREE.Color('#f59e0b'), // amber: far simplified
  whitebox: new THREE.Color('#38bdf8'), // sky: global whitebox
  hidden: new THREE.Color('#94a3b8'), // slate: cached/hidden
};

/**
 * 3D Tile Boundary Wireframe Visualizer for F3 Debug Mode.
 * Draws all active/cached tile bounding boxes in a single batched LineSegments draw call.
 */
export class TileBoundaryOverlay {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments | null = null;
  private enabled = false;
  private lastRefresh = 0;

  constructor() {
    this.group.visible = false;
    this.group.renderOrder = 10;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.group.visible = on;
    if (!on && this.lines) {
      this.clear();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private clear() {
    if (!this.lines) return;
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
    this.group.remove(this.lines);
    this.lines = null;
  }

  update(boxes: TileDebugBox[], nowMs: number) {
    if (!this.enabled) return;
    if (nowMs - this.lastRefresh < 250) return;
    this.lastRefresh = nowMs;
    this.clear();
    if (!boxes.length) return;

    const pos: number[] = [];
    const col: number[] = [];

    const pushEdge = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      c: THREE.Color
    ) => {
      pos.push(ax, ay, az, bx, by, bz);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    };

    for (const item of boxes) {
      if (item.lod === 'hidden' && item.state !== 'fetching' && item.state !== 'queued') continue;
      const [x0, y0, z0, x1, y1, z1] = item.bbox;
      const yTop = Math.max(y1, y0 + 2);
      const yBot = Math.max(y0, 0.15);
      const c = item.state === 'fetching' || item.state === 'queued'
        ? new THREE.Color('#a855f7')
        : LOD_COLOR[item.lod];

      // Bottom rect
      pushEdge(x0, yBot, z0, x1, yBot, z0, c);
      pushEdge(x1, yBot, z0, x1, yBot, z1, c);
      pushEdge(x1, yBot, z1, x0, yBot, z1, c);
      pushEdge(x0, yBot, z1, x0, yBot, z0, c);
      // Top rect
      pushEdge(x0, yTop, z0, x1, yTop, z0, c);
      pushEdge(x1, yTop, z0, x1, yTop, z1, c);
      pushEdge(x1, yTop, z1, x0, yTop, z1, c);
      pushEdge(x0, yTop, z1, x0, yTop, z0, c);
      // 4 Vertical corners
      pushEdge(x0, yBot, z0, x0, yTop, z0, c);
      pushEdge(x1, yBot, z0, x1, yTop, z0, c);
      pushEdge(x1, yBot, z1, x1, yTop, z1, c);
      pushEdge(x0, yBot, z1, x0, yTop, z1, c);
    }

    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthTest: true,
    });
    this.lines = new THREE.LineSegments(geo, mat);
    this.group.add(this.lines);
  }
}

export function formatTileDebugText(
  stats: TileSchedulerStats,
  wgs84: { lon: number; lat: number },
  originWgs84: { lon: number; lat: number }
): string {
  const memMb = (stats.estimatedMemoryBytes / (1024 * 1024)).toFixed(1);
  const budgetMb = (stats.memoryBudgetBytes / (1024 * 1024)).toFixed(0);
  const hitPct = (stats.cacheHitRate * 100).toFixed(0);
  return [
    `瓦片 活跃 ${stats.activeVisible} · 缓存 ${stats.readyCached} · 队列 ${stats.queued} · 加载中 ${stats.fetching}`,
    `LOD 高 ${stats.lodCounts.high} · 低 ${stats.lodCounts.low} · 白模 ${stats.lodCounts.whitebox}`,
    `内存 ~${memMb} / ${budgetMb} MB · 命中 ${hitPct}% · 丢弃过期 ${stats.staleDiscardedTotal}`,
    `耗时 加载 ${stats.avgLoadMs}ms · 构建 ${stats.avgBuildMs}ms · 局部重建 ${stats.lastRebuildTiles}块/${stats.lastRebuildMs}ms`,
    `WGS84 ${wgs84.lat.toFixed(5)}, ${wgs84.lon.toFixed(5)} | 原点 ${originWgs84.lat.toFixed(4)}, ${originWgs84.lon.toFixed(4)}`,
  ].join('\n');
}
