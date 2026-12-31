import {
  FlatElevationProvider,
  type ElevationTileProvider,
  type TileBudgetConfig,
  type TileDebugBox,
  type TileLodLevel,
  type TileProviderDebugSource,
  type TileSchedulerStats,
  type TileTask,
} from './tile-types';

interface QueuedEntry {
  task: TileTask;
  generation: number;
  enqueuedAt: number;
}

interface PendingBuild {
  key: string;
  providerId: string;
  priority: number;
  generation: number;
  bytes: number;
  loadMs: number;
  build: () => void;
}

interface RetryRecord {
  attempts: number;
  nextEligibleAt: number;
}

export const DEFAULT_TILE_BUDGET: TileBudgetConfig = {
  maxConcurrentFetches: 4,
  maxBuildsPerFrame: 2,
  maxBuildMsPerFrame: 6,
  maxMemoryBytes: 128 * 1024 * 1024, // 128 MB desktop WebGL tile budget
  maxRetries: 3,
  retryBaseMs: 800,
};

/**
 * Unified World Tile Loading & Build Scheduler.
 *
 * Domain-agnostic: coordinates curated district tiles, global whitebox tiles,
 * and future DEM elevation tiles without any city-specific logic.
 *
 * Features:
 * - Priority queue (higher score = loaded & built first)
 * - Concurrency cap + per-frame GPU/mesh build time & count budget
 * - Generation token & AbortController cancellation to discard stale async results
 * - Bounded exponential-backoff retry for failed tiles
 * - Cache hit/miss & rebuild telemetry for F3 Debug Mode
 */
export class WorldTileScheduler {
  readonly config: TileBudgetConfig;
  elevationProvider: ElevationTileProvider = new FlatElevationProvider();

  private providers = new Map<string, TileProviderDebugSource>();
  private providerGenerations = new Map<string, number>();

  private queue = new Map<string, QueuedEntry>();
  private inflight = new Map<string, { controller: AbortController; generation: number; providerId: string }>();
  private pendingBuilds: PendingBuild[] = [];
  private retries = new Map<string, RetryRecord>();

  // Telemetry counters
  private disposedTotal = 0;
  private failedTotal = 0;
  private retriedTotal = 0;
  private staleDiscardedTotal = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private loadSamples: number[] = [];
  private buildSamples: number[] = [];
  private lastLoadMs = 0;
  private lastBuildMs = 0;
  private rebuildCount = 0;
  private lastRebuildTiles = 0;
  private lastRebuildMs = 0;

  constructor(config?: Partial<TileBudgetConfig>) {
    this.config = { ...DEFAULT_TILE_BUDGET, ...config };
  }

  registerProvider(provider: TileProviderDebugSource) {
    this.providers.set(provider.providerId, provider);
    if (!this.providerGenerations.has(provider.providerId)) {
      this.providerGenerations.set(provider.providerId, 1);
    }
  }

  getGeneration(providerId: string): number {
    return this.providerGenerations.get(providerId) ?? 1;
  }

  /**
   * Increment provider generation and abort/drop all queued, inflight, and pending-build tasks
   * for that provider (e.g. on floating-origin rebase or region switch).
   */
  invalidateProvider(providerId: string) {
    const nextGen = this.getGeneration(providerId) + 1;
    this.providerGenerations.set(providerId, nextGen);

    for (const [key, entry] of this.queue) {
      if (entry.task.providerId === providerId) this.queue.delete(key);
    }
    for (const [key, active] of this.inflight) {
      if (active.providerId === providerId) {
        active.controller.abort();
        this.inflight.delete(key);
        this.staleDiscardedTotal++;
      }
    }
    const before = this.pendingBuilds.length;
    this.pendingBuilds = this.pendingBuilds.filter((b) => b.providerId !== providerId);
    this.staleDiscardedTotal += before - this.pendingBuilds.length;
  }

  /** Cancel a single tile task if it left the wanted/active range. */
  cancelTask(key: string) {
    if (this.queue.delete(key)) return;
    const active = this.inflight.get(key);
    if (active) {
      active.controller.abort();
      this.inflight.delete(key);
      this.staleDiscardedTotal++;
    }
    const idx = this.pendingBuilds.findIndex((b) => b.key === key);
    if (idx !== -1) {
      this.pendingBuilds.splice(idx, 1);
      this.staleDiscardedTotal++;
    }
  }

  isPending(key: string): boolean {
    return (
      this.queue.has(key) ||
      this.inflight.has(key) ||
      this.pendingBuilds.some((b) => b.key === key)
    );
  }

  canRetry(key: string, nowMs = performance.now()): boolean {
    const rec = this.retries.get(key);
    if (!rec) return true;
    if (rec.attempts >= this.config.maxRetries) return false;
    return nowMs >= rec.nextEligibleAt;
  }

  resetRetry(key: string) {
    this.retries.delete(key);
  }

  /** Schedule or reprioritize a tile fetch/build task. */
  enqueue(task: TileTask): boolean {
    const nowMs = performance.now();
    if (this.inflight.has(task.key)) return false;
    if (this.pendingBuilds.some((b) => b.key === task.key)) return false;
    if (!this.canRetry(task.key, nowMs)) return false;

    const existing = this.queue.get(task.key);
    if (existing) {
      // Update priority if higher or changed
      existing.task.priority = Math.max(existing.task.priority, task.priority);
      return true;
    }

    const generation = this.getGeneration(task.providerId);
    this.queue.set(task.key, { task, generation, enqueuedAt: nowMs });
    this.cacheMisses++;
    return true;
  }

  recordCacheHit() {
    this.cacheHits++;
  }

  recordDisposed(count = 1) {
    this.disposedTotal += count;
  }

  recordLocalizedRebuild(affectedTiles: number, durationMs: number) {
    this.rebuildCount++;
    this.lastRebuildTiles = affectedTiles;
    this.lastRebuildMs = durationMs;
  }

  /**
   * Call once per animation frame:
   * 1. Dispatches highest-priority queued fetches up to maxConcurrentFetches
   * 2. Executes pending GPU/mesh builds within per-frame count & time budget
   */
  tick() {
    this.pumpFetches();
    this.pumpBuilds();
  }

  private pumpFetches() {
    while (this.inflight.size < this.config.maxConcurrentFetches && this.queue.size > 0) {
      // Pick highest priority entry
      let bestKey: string | null = null;
      let bestPriority = -Infinity;
      for (const [key, entry] of this.queue) {
        if (entry.task.priority > bestPriority) {
          bestPriority = entry.task.priority;
          bestKey = key;
        }
      }
      if (!bestKey) break;
      const entry = this.queue.get(bestKey)!;
      this.queue.delete(bestKey);

      // Stale generation check
      if (entry.generation !== this.getGeneration(entry.task.providerId)) {
        this.staleDiscardedTotal++;
        continue;
      }

      const controller = new AbortController();
      this.inflight.set(bestKey, {
        controller,
        generation: entry.generation,
        providerId: entry.task.providerId,
      });

      const t0 = performance.now();
      void entry.task
        .execute(controller.signal)
        .then((res) => {
          const active = this.inflight.get(bestKey!);
          if (!active || active.generation !== entry.generation) {
            this.staleDiscardedTotal++;
            return;
          }
          this.inflight.delete(bestKey!);

          if (entry.generation !== this.getGeneration(entry.task.providerId) || controller.signal.aborted) {
            this.staleDiscardedTotal++;
            return;
          }
          if (!res) return;

          this.retries.delete(bestKey!);
          const loadMs = performance.now() - t0;
          this.lastLoadMs = loadMs;
          this.loadSamples.push(loadMs);
          if (this.loadSamples.length > 60) this.loadSamples.shift();

          this.pendingBuilds.push({
            key: bestKey!,
            providerId: entry.task.providerId,
            priority: entry.task.priority,
            generation: entry.generation,
            bytes: res.bytes,
            loadMs,
            build: res.build,
          });
        })
        .catch((err) => {
          const active = this.inflight.get(bestKey!);
          if (active && active.generation === entry.generation) {
            this.inflight.delete(bestKey!);
          }
          if (controller.signal.aborted || entry.generation !== this.getGeneration(entry.task.providerId)) {
            this.staleDiscardedTotal++;
            return;
          }
          this.failedTotal++;
          const prev = this.retries.get(bestKey!)?.attempts ?? 0;
          const nextAttempts = prev + 1;
          const willRetry = nextAttempts < this.config.maxRetries;
          if (willRetry) this.retriedTotal++;
          const backoff = this.config.retryBaseMs * Math.pow(2, prev);
          this.retries.set(bestKey!, {
            attempts: nextAttempts,
            nextEligibleAt: performance.now() + backoff,
          });
          entry.task.onError?.(err, nextAttempts, willRetry);
        });
    }
  }

  private pumpBuilds() {
    if (!this.pendingBuilds.length) return;
    this.pendingBuilds.sort((a, b) => b.priority - a.priority);

    const frameStart = performance.now();
    let built = 0;
    while (this.pendingBuilds.length > 0 && built < this.config.maxBuildsPerFrame) {
      if (built > 0 && performance.now() - frameStart >= this.config.maxBuildMsPerFrame) {
        break;
      }
      const item = this.pendingBuilds.shift()!;
      if (item.generation !== this.getGeneration(item.providerId)) {
        this.staleDiscardedTotal++;
        continue;
      }
      const t0 = performance.now();
      try {
        item.build();
      } catch {
        this.failedTotal++;
      }
      const buildMs = performance.now() - t0;
      this.lastBuildMs = buildMs;
      this.buildSamples.push(buildMs);
      if (this.buildSamples.length > 60) this.buildSamples.shift();
      built++;
    }
  }

  getAllDebugBoxes(): TileDebugBox[] {
    const out: TileDebugBox[] = [];
    for (const p of this.providers.values()) {
      out.push(...p.getDebugBoxes());
    }
    return out;
  }

  getStats(): TileSchedulerStats {
    let activeVisible = 0;
    let readyCached = 0;
    let estimatedMemoryBytes = 0;
    const lodCounts: Record<TileLodLevel, number> = {
      high: 0,
      low: 0,
      whitebox: 0,
      hidden: 0,
    };
    const providerSummaries: TileSchedulerStats['providerSummaries'] = {};

    for (const p of this.providers.values()) {
      const s = p.getProviderSummary();
      activeVisible += s.visible;
      readyCached += s.cached;
      estimatedMemoryBytes += s.memoryBytes;
      for (const k of ['high', 'low', 'whitebox', 'hidden'] as TileLodLevel[]) {
        lodCounts[k] += s.lodCounts[k] ?? 0;
      }
      providerSummaries[p.providerId] = {
        visible: s.visible,
        cached: s.cached,
        fetching: s.fetching,
        memoryBytes: s.memoryBytes,
      };
    }

    const totalLookups = this.cacheHits + this.cacheMisses;
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

    return {
      activeVisible,
      queued: this.queue.size,
      fetching: this.inflight.size,
      decoding: this.pendingBuilds.length,
      readyCached,
      disposedTotal: this.disposedTotal,
      failedTotal: this.failedTotal,
      retriedTotal: this.retriedTotal,
      staleDiscardedTotal: this.staleDiscardedTotal,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheHitRate: totalLookups > 0 ? this.cacheHits / totalLookups : 1,
      estimatedMemoryBytes,
      memoryBudgetBytes: this.config.maxMemoryBytes,
      lodCounts,
      lastLoadMs: +this.lastLoadMs.toFixed(2),
      lastBuildMs: +this.lastBuildMs.toFixed(2),
      avgLoadMs: +avg(this.loadSamples).toFixed(2),
      avgBuildMs: +avg(this.buildSamples).toFixed(2),
      rebuildCount: this.rebuildCount,
      lastRebuildTiles: this.lastRebuildTiles,
      lastRebuildMs: +this.lastRebuildMs.toFixed(2),
      providerSummaries,
    };
  }
}
