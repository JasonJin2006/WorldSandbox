import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { Server, matchMaker } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_WORLD, type PlayerProfile } from '@worldsandbox/world-schema';
import { SERVER_CONFIG } from './config.js';
import { PersistenceDB } from './db.js';
import { RegionRoom } from './rooms/RegionRoom.js';
import {
  WorldShardRoom,
  findOnlinePlayerAcrossShards,
  getActiveShards,
  setRoomPersistenceDb,
  shardMetrics,
} from './rooms/WorldShardRoom.js';
import { RevisionStore, type BlockPayload } from './revisions.js';

const db = new PersistenceDB(SERVER_CONFIG.dbPath);
setRoomPersistenceDb(db);
const store = new RevisionStore();
const startedAt = Date.now();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.pmtiles': 'application/vnd.pmtiles',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

function readJsonBody(req: http.IncomingMessage, maxBytes = 6 * 1024 * 1024): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: any) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function extractBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function authenticateRequest(req: http.IncomingMessage): PlayerProfile | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return db.authenticateToken(token);
}

function hasReviewerPermission(req: http.IncomingMessage, player: PlayerProfile | null): boolean {
  if (player && (player.role === 'reviewer' || player.role === 'admin')) {
    return true;
  }
  const adminHeader = String(req.headers['x-admin-token'] || '').trim();
  if (SERVER_CONFIG.adminToken && adminHeader && adminHeader === SERVER_CONFIG.adminToken) {
    return true;
  }
  return false;
}

function serveFileWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string,
  contentType: string,
  cacheControl = 'public, max-age=86400'
) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const etag = `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
  const rangeHeader = req.headers.range;

  if (rangeHeader) {
    const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const start = Number(m[1]);
    const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1),
      'Cache-Control': cacheControl,
      ETag: etag,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(total),
    'Cache-Control': cacheControl,
    ETag: etag,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

async function broadcastRegionRevisions(regionId: string) {
  try {
    const list = await store.list(regionId);
    // Broadcast to unified WorldShard rooms
    for (const shard of getActiveShards()) {
      shard.notifyRevisionsChanged(regionId, list);
    }
    // Also broadcast to any legacy RegionRoom instances
    const rooms = await matchMaker.query({ name: 'region' });
    for (const roomInfo of rooms) {
      if (roomInfo.metadata?.regionId === regionId) {
        await matchMaker.remoteRoomCall(roomInfo.roomId, 'notifyRevisionsChanged', [list]);
      }
    }
  } catch (e) {
    console.warn('broadcastRegionRevisions failed:', e);
  }
}

const httpServer = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,X-Admin-Token,Range,If-Match,If-None-Match'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges,Content-Length,Content-Range,ETag');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${SERVER_CONFIG.port}`);

  try {
    // Health check
    if (req.method === 'GET' && url.pathname === '/health') {
      const shards = getActiveShards().map((s) => s.getShardSnapshot());
      const onlinePlayers = shards.reduce((sum, s) => sum + s.clients, 0);
      sendJson(res, 200, {
        ok: true,
        service: 'worldsandbox-server',
        time: Date.now(),
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        shards: shards.length,
        onlinePlayers,
      });
      return;
    }

    // Guest identity: create new guest or validate existing Bearer token
    if (req.method === 'POST' && url.pathname === '/api/auth/guest') {
      const existing = authenticateRequest(req);
      if (existing) {
        sendJson(res, 200, {
          player: existing,
          canReview: hasReviewerPermission(req, existing),
          reused: true,
        });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const { player, token } = db.createGuest({
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        regionId: typeof body.regionId === 'string' ? body.regionId : undefined,
        worldId: typeof body.worldId === 'string' ? body.worldId : DEFAULT_WORLD.worldId,
        avatarVariant: typeof body.avatarVariant === 'string' ? body.avatarVariant : undefined,
        avatarTint: typeof body.avatarTint === 'string' ? body.avatarTint : undefined,
      });
      sendJson(res, 201, {
        player,
        token,
        canReview: hasReviewerPermission(req, player),
        reused: false,
      });
      return;
    }

    // Current authenticated player profile
    if (req.method === 'GET' && url.pathname === '/api/auth/me') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '无效或缺失的游客凭证' });
        return;
      }
      sendJson(res, 200, {
        player,
        canReview: hasReviewerPermission(req, player),
        bindings: db.listBindings(player.playerId),
      });
      return;
    }

    // Update profile (nickname / avatar)
    if (req.method === 'PATCH' && url.pathname === '/api/profile') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const updated = db.updatePlayer(player.playerId, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        avatarVariant: typeof body.avatarVariant === 'string' ? body.avatarVariant : undefined,
        avatarTint: typeof body.avatarTint === 'string' ? body.avatarTint : undefined,
      });
      const life = updated && db.getOrCreatePlayerLife(updated.playerId);
      if (life) for (const shard of getActiveShards()) shard.syncPlayerAppearance(life.playerId, life);
      sendJson(res, 200, { player: updated });
      return;
    }

    // Player Life State (Phase 1: Character Customization, Wallet, Skills, Inventory, Album)
    if (req.method === 'GET' && url.pathname === '/api/life') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const life = db.getOrCreatePlayerLife(player.playerId);
      const photos = db.listPlayerPhotos(player.playerId);
      sendJson(res, 200, { life, photos });
      return;
    }

    if (req.method === 'PATCH' && url.pathname === '/api/life/profile') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const result = db.updatePlayerLifeProfile(player.playerId, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        avatarVariant: typeof body.avatarVariant === 'string' ? body.avatarVariant : undefined,
        avatarTint: typeof body.avatarTint === 'string' ? body.avatarTint : undefined,
        bottomTint: typeof body.bottomTint === 'string' ? body.bottomTint : undefined,
        skinTone: typeof body.skinTone === 'string' ? body.skinTone : undefined,
        hairStyle: typeof body.hairStyle === 'string' ? body.hairStyle : undefined,
        hairColor: typeof body.hairColor === 'string' ? body.hairColor : undefined,
        browStyle: typeof body.browStyle === 'string' ? body.browStyle : undefined,
        heightScale: typeof body.heightScale === 'number' ? body.heightScale : undefined,
        interests: Array.isArray(body.interests) ? body.interests : undefined,
      });
      if (!result) {
        sendJson(res, 404, { error: 'NOT_FOUND', message: '未找到玩家存档' });
        return;
      }
      for (const shard of getActiveShards()) {
        shard.syncPlayerAppearance(player.playerId, {
          displayName: result.player.displayName,
          avatar: result.life.avatar,
        });
      }
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/life/photos') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 1.2 * 1024 * 1024);
      try {
        const result = db.createPlayerPhoto(player.playerId, {
          title: typeof body.title === 'string' ? body.title : undefined,
          regionId: typeof body.regionId === 'string' ? body.regionId : 'global-whitebox',
          cityName: typeof body.cityName === 'string' ? body.cityName : '世界某处',
          districtName: typeof body.districtName === 'string' ? body.districtName : '',
          lon: typeof body.lon === 'number' ? body.lon : player.lon,
          lat: typeof body.lat === 'number' ? body.lat : player.lat,
          dataUrl: typeof body.dataUrl === 'string' ? body.dataUrl : '',
        },findOnlinePlayerAcrossShards(player.playerId));
        if (!result) {
          sendJson(res, 404, { error: 'NOT_FOUND', message: '未找到玩家存档' });
          return;
        }
        sendJson(res, 201, result);
      } catch (e: any) {
        sendJson(res, 400, { error: 'INVALID_PHOTO', message: e?.message || '照片数据无效或过大' });
      }
      return;
    }

    if (req.method === 'DELETE' && url.pathname.startsWith('/api/life/photos/')) {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const photoId = decodeURIComponent(url.pathname.slice('/api/life/photos/'.length)).trim();
      if (!photoId) {
        sendJson(res, 400, { error: 'INVALID_PHOTO_ID', message: '缺少照片编号' });
        return;
      }
      const result = db.deletePlayerPhoto(player.playerId, photoId);
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/life/inventory/use') {
      const player=authenticateRequest(req);
      if(!player){sendJson(res,401,{message:'请先登录'});return;}
      const body=await readJsonBody(req,8192);
      const life=db.useFood(player.playerId,typeof body?.itemId==='string'?body.itemId:'');
      if(!life){sendJson(res,409,{message:'没有可用物品，或使用后状态将超过 30 分钟'});return;}
      sendJson(res,200,{life});return;
    }

    if (req.method === 'POST' && url.pathname === '/api/life/inventory/toggle') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 8 * 1024);
      const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
      if (!itemId) {
        sendJson(res, 400, { error: 'INVALID_ITEM_ID', message: '缺少物品 ID' });
        return;
      }
      const life = db.toggleInventoryEquip(player.playerId, itemId);
      if (!life) {
        sendJson(res, 404, { error: 'NOT_FOUND', message: '未找到该物品' });
        return;
      }
      sendJson(res, 200, { life });
      return;
    }

    // Reserved interface for future formal account binding (preserves playerId)
    if (req.method === 'POST' && url.pathname === '/api/auth/bind') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const provider = String(body.provider || '').trim();
      const providerSubject = String(body.providerSubject || '').trim();
      if (!provider || !providerSubject) {
        sendJson(res, 400, { error: 'INVALID_BINDING', message: '缺少 provider 或 providerSubject' });
        return;
      }
      try {
        const binding = db.bindAccount(player.playerId, provider, providerSubject);
        sendJson(res, 201, { binding, bindings: db.listBindings(player.playerId) });
      } catch (e: any) {
        sendJson(res, 409, { error: 'BINDING_CONFLICT', message: e?.message || '该外部账号已绑定' });
      }
      return;
    }

    // Create invite link for current player's world, shard, and location
    if (req.method === 'POST' && url.pathname === '/api/invites') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先连接后再生成邀请链接' });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const live = findOnlinePlayerAcrossShards(player.playerId);
      const shardId = live?.shardId || (typeof body.shardId === 'string' ? body.shardId : '') || player.lastShardId;
      const worldId = live?.worldId || player.worldId || DEFAULT_WORLD.worldId;
      const regionId = live?.regionId || (typeof body.regionId === 'string' ? body.regionId : player.regionId);
      const lon = live?.lon ?? (typeof body.lon === 'number' ? body.lon : player.lon);
      const lat = live?.lat ?? (typeof body.lat === 'number' ? body.lat : player.lat);
      const alt = live?.alt ?? (typeof body.alt === 'number' ? body.alt : player.alt);

      const invite = db.createInvite({
        creatorPlayerId: player.playerId,
        creatorName: player.displayName,
        worldId,
        shardId,
        regionId,
        lon,
        lat,
        alt,
      });
      sendJson(res, 201, { invite });
      return;
    }

    // Resolve invite code with explicit status (expired / offline / shard full)
    const inviteMatch = url.pathname.match(/^\/api\/invites\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && inviteMatch) {
      const invite = db.getInvite(inviteMatch[1]);
      if (!invite) {
        sendJson(res, 404, { error: 'INVITE_NOT_FOUND', message: '邀请链接无效或不存在' });
        return;
      }
      if (Date.parse(invite.expiresAt) <= Date.now()) {
        sendJson(res, 410, { error: 'INVITE_EXPIRED', message: '邀请链接已过期', invite });
        return;
      }

      const liveCreator = findOnlinePlayerAcrossShards(invite.creatorPlayerId);
      const targetShardId = liveCreator?.shardId || invite.shardId;
      const shardRoom = getActiveShards().find((s) => s.roomId === targetShardId);
      const shardAlive = Boolean(shardRoom);
      const shardFull = shardRoom ? shardRoom.clients.length >= shardRoom.maxClients : false;

      sendJson(res, 200, {
        invite,
        creatorOnline: Boolean(liveCreator),
        shardAlive,
        shardFull,
        shardId: shardAlive ? targetShardId : '',
        targetPosition: liveCreator
          ? {
              regionId: liveCreator.regionId,
              lon: liveCreator.lon,
              lat: liveCreator.lat,
              alt: liveCreator.alt,
            }
          : {
              regionId: invite.regionId,
              lon: invite.lon,
              lat: invite.lat,
              alt: invite.alt,
            },
      });
      return;
    }

    // Active shards overview
    if (req.method === 'GET' && url.pathname === '/api/shards') {
      sendJson(res, 200, {
        shards: getActiveShards().map((s) => s.getShardSnapshot()),
      });
      return;
    }

    // Runtime metrics for roadshow monitoring & load tests
    if (req.method === 'GET' && url.pathname === '/api/metrics') {
      const shards = getActiveShards().map((s) => s.getShardSnapshot());
      const mem = process.memoryUsage();
      const cpu = process.cpuUsage();
      sendJson(res, 200, {
        time: Date.now(),
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        onlinePlayers: shards.reduce((sum, s) => sum + s.clients, 0),
        shards,
        memory: {
          rssMB: Number((mem.rss / 1024 / 1024).toFixed(2)),
          heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(2)),
          heapTotalMB: Number((mem.heapTotal / 1024 / 1024).toFixed(2)),
          externalMB: Number((mem.external / 1024 / 1024).toFixed(2)),
        },
        cpuUsageUs: { user: cpu.user, system: cpu.system },
        db: db.getStats(),
        counters: { ...shardMetrics },
        config: {
          maxShardClients: SERVER_CONFIG.maxShardClients,
          softShardCapacity: SERVER_CONFIG.softShardCapacity,
          patchRateMs: SERVER_CONFIG.patchRateMs,
          syncRadiusM: SERVER_CONFIG.syncRadiusM,
          cellSizeM: SERVER_CONFIG.cellSizeM,
          reconnectGraceSec: SERVER_CONFIG.reconnectGraceSec,
        },
      });
      return;
    }

    // Serve self-hosted PMTiles archives with HTTP Range support
    const tileMatch = url.pathname.match(/^\/api\/tiles\/([A-Za-z0-9._-]+\.pmtiles)$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && tileMatch) {
      const filePath = path.join(SERVER_CONFIG.tilesDir, tileMatch[1]);
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      serveFileWithRange(req, res, filePath, 'application/vnd.pmtiles', 'public, max-age=86400');
      return;
    }

    // Serve uploaded GLB models
    const uploadMatch = url.pathname.match(/^\/api\/uploads\/([A-Za-z0-9._-]+\.glb)$/);
    if (req.method === 'GET' && uploadMatch) {
      const buf = await store.readUpload(uploadMatch[1]);
      if (!buf) {
        sendJson(res, 404, { error: 'GLB not found' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(buf);
      return;
    }

    // List revisions for a region
    if (req.method === 'GET' && url.pathname === '/api/revisions') {
      const regionId = url.searchParams.get('regionId') || 'nl-amsterdam';
      const revisions = await store.list(regionId);
      sendJson(res, 200, { regionId, revisions });
      return;
    }

    // Submit a building GLB / calibration PR
    if (req.method === 'POST' && url.pathname === '/api/revisions/glb') {
      const player = authenticateRequest(req);
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const regionId = String(body.regionId || 'nl-amsterdam');
      const author = String(body.author || player?.displayName || '共建者');
      const buildingId = String(body.buildingId || '');
      const heightScale = Number(body.heightScale ?? 100);
      const roofColor = String(body.roofColor || '#98594c');
      const note = String(body.note || '');
      const baseRevisionId =
        body.baseRevisionId === undefined ? undefined : body.baseRevisionId ? String(body.baseRevisionId) : null;
      const clientChecks = Array.isArray(body.validationChecks) ? body.validationChecks : undefined;
      const glbBuf = body.glbBase64 ? Buffer.from(String(body.glbBase64), 'base64') : undefined;
      const rec = await store.submitBuildingGlb(
        regionId,
        author,
        buildingId,
        heightScale,
        roofColor,
        note,
        glbBuf,
        player?.playerId,
        baseRevisionId,
        clientChecks
      );
      await broadcastRegionRevisions(regionId);
      sendJson(res, 201, rec);
      return;
    }

    // Submit a legacy parametric block PR
    if (req.method === 'POST' && url.pathname === '/api/revisions') {
      const player = authenticateRequest(req);
      const body = await readJsonBody(req, 128 * 1024);
      const regionId = String(body.regionId || 'cn-hk-mongkok');
      const author = String(body.author || player?.displayName || '共建者');
      const payload: BlockPayload = {
        kind: 'block',
        x: Number(body.x),
        z: Number(body.z),
        width: Number(body.width),
        depth: Number(body.depth),
        height: Number(body.height),
        roofStyle: ['flat', 'gabled', 'pyramid'].includes(body.roofStyle) ? body.roofStyle : 'flat',
        colorTone: ['terracotta', 'sandstone', 'slate'].includes(body.colorTone) ? body.colorTone : 'terracotta',
        note: String(body.note || ''),
      };
      const rec = await store.submitBlock(regionId, author, payload, player?.playerId);
      await broadcastRegionRevisions(regionId);
      sendJson(res, 201, rec);
      return;
    }

    // Community upvote / unvote on a pending revision (auto-merges when voteThreshold is reached)
    const voteMatch = url.pathname.match(/^\/api\/revisions\/([^/]+)\/vote$/);
    if (req.method === 'POST' && voteMatch) {
      const player = authenticateRequest(req);
      const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
      const voterKey = player?.playerId || String(body?.voter || req.socket.remoteAddress || 'guest');
      const rec = await store.toggleVote(voteMatch[1], voterKey);
      if (!rec) {
        sendJson(res, 404, { error: 'Revision not found or not open for voting' });
        return;
      }
      await broadcastRegionRevisions(rec.regionId);
      sendJson(res, 200, rec);
      return;
    }

    // Merge a passing PR into main (SERVER-ENFORCED REVIEWER/ADMIN ONLY)
    const mergeMatch = url.pathname.match(/^\/api\/revisions\/([^/]+)\/merge$/);
    if (req.method === 'POST' && mergeMatch) {
      const player = authenticateRequest(req);
      if (!hasReviewerPermission(req, player)) {
        sendJson(res, 403, {
          error: 'FORBIDDEN',
          message: '普通游客无权审核合并建筑修订，仅审核员或管理员可执行此操作',
        });
        return;
      }
      const rec = await store.merge(mergeMatch[1]);
      if (!rec) {
        sendJson(res, 404, { error: 'Revision not found or not mergeable' });
        return;
      }
      await broadcastRegionRevisions(rec.regionId);
      sendJson(res, 200, rec);
      return;
    }

    // Revert a merged PR (SERVER-ENFORCED REVIEWER/ADMIN ONLY)
    const revertMatch = url.pathname.match(/^\/api\/revisions\/([^/]+)\/revert$/);
    if (req.method === 'POST' && revertMatch) {
      const player = authenticateRequest(req);
      if (!hasReviewerPermission(req, player)) {
        sendJson(res, 403, {
          error: 'FORBIDDEN',
          message: '普通游客无权回退已发布建筑修订，仅审核员或管理员可执行此操作',
        });
        return;
      }
      const rec = await store.revert(revertMatch[1]);
      if (!rec) {
        sendJson(res, 404, { error: 'Revision not found or not merged' });
        return;
      }
      await broadcastRegionRevisions(rec.regionId);
      sendJson(res, 200, rec);
      return;
    }

    // AI NPC Residents (design/NPC.md): private per-player relationship & exclusive commitment slots
    if (req.method === 'GET' && url.pathname === '/api/npc/residents') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const regionId = (url.searchParams.get('regionId') || player.regionId || 'nl-amsterdam').trim();
      const nowParam = url.searchParams.get('nowMs');
      const nowMs = nowParam && Number.isFinite(Number(nowParam)) ? Number(nowParam) : Date.now();
      const payload = db.getNpcResidentsForPlayer(player.playerId, regionId, nowMs);
      sendJson(res, 200, payload);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/npc/interact') {
      const player = authenticateRequest(req);
      if (!player) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '请先初始化游客身份' });
        return;
      }
      const body = await readJsonBody(req, 32 * 1024);
      const residentId = typeof body.residentId === 'string' ? body.residentId.trim() : '';
      const regionId = typeof body.regionId === 'string' ? body.regionId.trim() : player.regionId;
      const action = typeof body.action === 'string' ? body.action.trim() : 'chat';
      if (!residentId) {
        sendJson(res, 400, { error: 'MISSING_RESIDENT_ID', message: '缺少居民编号' });
        return;
      }
      const result = db.interactWithNpc(player.playerId, {
        residentId,
        regionId,
        action: action as any,
        text: typeof body.text === 'string' ? body.text.slice(0, 400) : undefined,
        slotKey: typeof body.slotKey === 'string' ? body.slotKey.slice(0, 40) : undefined,
        nowMs: typeof body.nowMs === 'number' && Number.isFinite(body.nowMs) ? body.nowMs : undefined,
        proposedReply: typeof body.proposedReply === 'string' ? body.proposedReply.slice(0, 600) : undefined,
        proposedIntent: typeof body.proposedIntent === 'string' ? (body.proposedIntent as any) : undefined,
      });
      sendJson(res, 200, result);
      return;
    }

    // Production single-server static frontend serving (apps/web/dist)
    if (
      SERVER_CONFIG.serveStaticWeb &&
      (req.method === 'GET' || req.method === 'HEAD') &&
      !url.pathname.startsWith('/api/') &&
      fs.existsSync(SERVER_CONFIG.staticWebDir)
    ) {
      const cleanRel = path.posix.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      let candidate = path.join(SERVER_CONFIG.staticWebDir, cleanRel === '/' ? 'index.html' : cleanRel);
      if (!candidate.startsWith(SERVER_CONFIG.staticWebDir)) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
        // SPA fallback for routes without file extension
        if (!path.extname(cleanRel)) {
          candidate = path.join(SERVER_CONFIG.staticWebDir, 'index.html');
        }
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const mime = MIME_TYPES[ext] || 'application/octet-stream';
        const cache = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
        serveFileWithRange(req, res, candidate, mime, cache);
        return;
      }
      // Do not let a missing binary or JSON asset become a 200 text greeting.
      if (path.extname(cleanRel)) {
        res.writeHead(404, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
    }
  } catch (e: any) {
    sendJson(res, 400, { error: e?.message || 'Bad request' });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('WorldSandbox Colyseus Server');
});

const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

// Unified continuous-Earth shard room (Phase 1 Multiplayer)
gameServer.define('world_shard', WorldShardRoom).filterBy(['worldId']);

// Keep legacy region room registered for backward compatibility
gameServer.define('region', RegionRoom).filterBy(['worldId', 'regionId']);

httpServer.listen(SERVER_CONFIG.port, SERVER_CONFIG.host, () => {
  console.log(
    `WorldSandbox server listening on http://${SERVER_CONFIG.host}:${SERVER_CONFIG.port} (maxShardClients=${SERVER_CONFIG.maxShardClients}, patchRate=${SERVER_CONFIG.patchRateMs}ms, db=${SERVER_CONFIG.dbPath})`
  );
  if (SERVER_CONFIG.serveStaticWeb && fs.existsSync(SERVER_CONFIG.staticWebDir)) {
    console.log(`Serving static frontend from ${SERVER_CONFIG.staticWebDir}`);
  }
});

function shutdown() {
  try {
    db.close();
  } catch {
    // ignore
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
