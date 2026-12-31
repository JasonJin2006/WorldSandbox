import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

function envInt(name: string, fallback: number, min = 1, max = 100000): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export const SERVER_CONFIG = {
  port: envInt('PORT', 2567, 1, 65535),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(process.env.WS_DATA_DIR || path.join(serverRoot, 'data')),
  dbPath: path.resolve(process.env.WS_DB_PATH || path.join(serverRoot, 'data', 'worldsandbox.sqlite')),
  tilesDir: path.resolve(process.env.WS_TILES_DIR || path.join(serverRoot, 'data', 'tiles')),
  staticWebDir: path.resolve(process.env.WS_STATIC_WEB_DIR || path.join(serverRoot, '../web/dist')),
  serveStaticWeb: process.env.WS_SERVE_WEB !== '0',

  // Shard & real-time sync capacity (roadshow default: 120 so 50-100 players stay in one shard)
  maxShardClients: envInt('WS_MAX_SHARD_CLIENTS', 120, 2, 500),
  softShardCapacity: envInt('WS_SOFT_SHARD_CAPACITY', 80, 2, 500),
  patchRateMs: envInt('WS_PATCH_RATE_MS', 50, 20, 500),
  reconnectGraceSec: envInt('WS_RECONNECT_GRACE_SEC', 45, 5, 300),
  persistThrottleMs: envInt('WS_PERSIST_THROTTLE_MS', 2000, 200, 30000),

  // Spatial grid & validation
  cellSizeM: envInt('WS_CELL_SIZE_M', 500, 50, 5000),
  syncRadiusM: envInt('WS_SYNC_RADIUS_M', 300, 30, 5000),
  maxMoveSpeedMps: envInt('WS_MAX_MOVE_SPEED_MPS', 45, 5, 500),
  chatRateLimitMs: envInt('WS_CHAT_RATE_LIMIT_MS', 700, 100, 10000),
  inviteTtlSec: envInt('WS_INVITE_TTL_SEC', 24 * 3600, 60, 30 * 24 * 3600),

  // Reviewer / admin token for co-creation merge & revert (guests can NEVER merge/revert)
  adminToken: (process.env.WS_ADMIN_TOKEN || '').trim(),
};
