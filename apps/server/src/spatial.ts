import {
  DEFAULT_CELL_SIZE_M,
  geoToCell,
  getNeighborCellIds,
  haversineMeters,
  type CellCoord,
  type GeoCoord,
} from '@worldsandbox/world-schema';

export interface SpatialEntityEntry {
  playerId: string;
  lon: number;
  lat: number;
  alt: number;
  cell: CellCoord;
}

/**
 * In-memory spatial grid index for Interest Management (AOI) inside a WorldShard.
 * Phase 1 uses a single-process 500m cell grid; future phases can swap this interface
 * for distributed cell routing without changing client/server coordinate contracts.
 */
export class SpatialGrid {
  private cells = new Map<string, Set<string>>();
  private entities = new Map<string, SpatialEntityEntry>();

  constructor(readonly cellSizeM = DEFAULT_CELL_SIZE_M) {}

  upsert(playerId: string, lon: number, lat: number, alt = 0): CellCoord {
    const nextCell = geoToCell({ lon, lat, alt }, this.cellSizeM);
    const prev = this.entities.get(playerId);
    if (prev && prev.cell.id !== nextCell.id) {
      const oldBucket = this.cells.get(prev.cell.id);
      oldBucket?.delete(playerId);
      if (oldBucket && oldBucket.size === 0) this.cells.delete(prev.cell.id);
    }
    let bucket = this.cells.get(nextCell.id);
    if (!bucket) {
      bucket = new Set();
      this.cells.set(nextCell.id, bucket);
    }
    bucket.add(playerId);
    this.entities.set(playerId, { playerId, lon, lat, alt, cell: nextCell });
    return nextCell;
  }

  remove(playerId: string): void {
    const prev = this.entities.get(playerId);
    if (!prev) return;
    const bucket = this.cells.get(prev.cell.id);
    bucket?.delete(playerId);
    if (bucket && bucket.size === 0) this.cells.delete(prev.cell.id);
    this.entities.delete(playerId);
  }

  queryNearby(center: GeoCoord, radiusM: number, excludePlayerId?: string): { playerId: string; distM: number }[] {
    const centerCell = geoToCell(center, this.cellSizeM);
    const cellRadius = Math.max(1, Math.ceil(radiusM / this.cellSizeM));
    const cellIds = getNeighborCellIds(centerCell, cellRadius);
    const results: { playerId: string; distM: number }[] = [];

    for (const cid of cellIds) {
      const bucket = this.cells.get(cid);
      if (!bucket) continue;
      for (const pid of bucket) {
        if (pid === excludePlayerId) continue;
        const e = this.entities.get(pid);
        if (!e) continue;
        const distM = haversineMeters(center, e);
        if (distM <= radiusM) {
          results.push({ playerId: pid, distM });
        }
      }
    }
    return results;
  }

  getActiveCellCount(): number {
    return this.cells.size;
  }

  getEntityCount(): number {
    return this.entities.size;
  }
}
