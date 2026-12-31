import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { Client } = require(path.join(repoRoot, 'apps/web/node_modules/colyseus.js'));
const { haversineMeters } = require(path.join(repoRoot, 'packages/world-schema/dist/index.js'));

const TEST_PORT = 2667;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const WS_URL = `ws://127.0.0.1:${TEST_PORT}`;
const ADMIN_TOKEN = 'e2e-roadshow-admin-secret';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error('Server did not become healthy in time');
}

function startServer(tmpDir) {
  const serverEntry = path.join(repoRoot, 'apps/server/dist/index.js');
  const child = spawn(process.execPath, [serverEntry], {
    cwd: path.join(repoRoot, 'apps/server'),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      HOST: '127.0.0.1',
      WS_DATA_DIR: tmpDir,
      WS_TEST_TRAVEL: '1',
      WS_DB_PATH: path.join(tmpDir, 'test.sqlite'),
      WS_ADMIN_TOKEN: ADMIN_TOKEN,
      WS_MAX_SHARD_CLIENTS: '120',
      WS_RECONNECT_GRACE_SEC: '10',
      WS_PERSIST_THROTTLE_MS: '300',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  return { child, getLogs: () => logs };
}

async function stopServer(child) {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
  });
}

async function createGuest(displayName, regionId = 'nl-amsterdam') {
  const res = await fetch(`${BASE_URL}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName, regionId }),
  });
  assert.equal(res.status, 201);
  return await res.json();
}

async function waitForMessage(room, type, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for message: ${type}`)), timeoutMs);
    room.onMessage(type, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

async function waitForCondition(fn, timeoutMs = 5000, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

const results = [];
async function runTest(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    const ms = Date.now() - t0;
    results.push({ name, passed: true, ms });
    console.log(`✅ [PASS] ${name} (${ms} ms)`);
  } catch (err) {
    const ms = Date.now() - t0;
    results.push({ name, passed: false, ms, error: err?.message || String(err) });
    console.error(`❌ [FAIL] ${name} (${ms} ms):`, err?.message || err);
    throw err;
  }
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'worldsandbox-e2e-'));
  let srv = startServer(tmpDir);

  try {
    await waitForHealth();
    const colyseusA = new Client(WS_URL);
    const colyseusB = new Client(WS_URL);
    const colyseusA2 = new Client(WS_URL);

    let guestA;
    let guestB;
    let roomA;
    let roomB;
    let shardIdA;

    await runTest('T1: 游客身份创建、Token 复用、资料更新与预留账号绑定', async () => {
      guestA = await createGuest('阿姆旅人A', 'nl-amsterdam');
      assert.ok(guestA.player.playerId.startsWith('pl_'));
      assert.ok(guestA.token.length >= 24);
      assert.equal(guestA.canReview, false);

      // Token reuse returns exact same playerId
      const reuseRes = await fetch(`${BASE_URL}/api/auth/guest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${guestA.token}` },
      });
      assert.equal(reuseRes.status, 200);
      const reuseData = await reuseRes.json();
      assert.equal(reuseData.player.playerId, guestA.player.playerId);
      assert.equal(reuseData.reused, true);

      // Profile patch persists
      const patchRes = await fetch(`${BASE_URL}/api/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guestA.token}`,
        },
        body: JSON.stringify({ displayName: '运河探索者A' }),
      });
      assert.equal(patchRes.status, 200);
      const patched = await patchRes.json();
      assert.equal(patched.player.displayName, '运河探索者A');

      // Reserved formal account binding keeps original playerId
      const bindRes = await fetch(`${BASE_URL}/api/auth/bind`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guestA.token}`,
        },
        body: JSON.stringify({ provider: 'demo_oauth', providerSubject: 'uid_001' }),
      });
      assert.equal(bindRes.status, 201);
      const bindData = await bindRes.json();
      assert.equal(bindData.binding.playerId, guestA.player.playerId);
    });

    await runTest('T2: 邀请链接生成、校验、同分线会合与防重叠落点（含无效邀请拒绝）', async () => {
      // Invalid invite returns 404
      const badInv = await fetch(`${BASE_URL}/api/invites/INVALID99`);
      assert.equal(badInv.status, 404);

      roomA = await colyseusA.joinOrCreate('world_shard', {
        worldId: 'earth-lowpoly-main',
        token: guestA.token,
        displayName: '运河探索者A',
      });
      const welcomeA = await waitForMessage(roomA, 'welcome');
      shardIdA = welcomeA.shardId;
      assert.equal(welcomeA.playerId, guestA.player.playerId);

      // Create invite from A
      const invRes = await fetch(`${BASE_URL}/api/invites`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guestA.token}`,
        },
        body: JSON.stringify({ shardId: shardIdA }),
      });
      assert.equal(invRes.status, 201);
      const { invite } = await invRes.json();
      assert.ok(invite.inviteCode.length >= 6);

      // Resolve invite
      const resolveRes = await fetch(`${BASE_URL}/api/invites/${invite.inviteCode}`);
      assert.equal(resolveRes.status, 200);
      const resolved = await resolveRes.json();
      assert.equal(resolved.creatorOnline, true);
      assert.equal(resolved.shardFull, false);
      assert.equal(resolved.shardId, shardIdA);

      // Existing guest B joins via invite and keeps their own playerId
      guestB = await createGuest('同行者B', 'cn-bj-tsinghua');
      const originalIdB = guestB.player.playerId;
      roomB = await colyseusB.joinById(resolved.shardId, {
        worldId: 'earth-lowpoly-main',
        token: guestB.token,
        inviteCode: invite.inviteCode,
        displayName: '同行者B',
      });
      const welcomeB = await waitForMessage(roomB, 'welcome');
      assert.equal(welcomeB.playerId, originalIdB, 'Existing guest must keep original playerId');
      assert.equal(welcomeB.shardId, shardIdA, 'Invitee must land in inviter shard');
      assert.equal(welcomeB.regionId, 'nl-amsterdam', 'Invitee must land in inviter region');

      const dist = haversineMeters(
        { lon: welcomeA.lon, lat: welcomeA.lat },
        { lon: welcomeB.lon, lat: welcomeB.lat }
      );
      assert.ok(dist >= 2.0 && dist <= 6.5, `Expected non-overlapping ring offset 2-6.5m, got ${dist.toFixed(2)}m`);

      // Verify mutual visibility in state
      const mutual = await waitForCondition(
        () => roomA.state.players.has(guestB.player.playerId) && roomB.state.players.has(guestA.player.playerId)
      );
      assert.ok(mutual, 'Both players must see each other in shard state');
    });

    await runTest('T3: 移动、姿态、聊天、改名同步与服务端超速校验', async () => {
      const pA0 = roomA.state.players.get(guestA.player.playerId);
      const nextLon = pA0.lon + 0.00005; // ~3.4m east
      const nextLat = pA0.lat + 0.00003; // ~3.3m north
      roomA.send('move', { lon: nextLon, lat: nextLat, alt: 0, yaw: 1.2, pose: 'walk', regionId: 'nl-amsterdam' });
      roomA.send('chat', { text: '路演测试消息 Hello!' });
      roomA.send('rename', { displayName: '运河向导A' });

      const synced = await waitForCondition(() => {
        const seenA = roomB.state.players.get(guestA.player.playerId);
        return (
          seenA &&
          Math.abs(seenA.lon - nextLon) < 1e-6 &&
          seenA.chatText === '路演测试消息 Hello!' &&
          seenA.displayName === '运河向导A' &&
          seenA.pose === 'walk'
        );
      });
      assert.ok(synced, 'Move, chat, rename, and pose must sync to peer');

      for (const pose of ['run', 'idle', 'wave', 'idle']) {
        roomA.send('move', { lon: nextLon, lat: nextLat, alt: 0, yaw: 1.2, pose, regionId: 'nl-amsterdam' });
        const received = await waitForCondition(() => roomB.state.players.get(guestA.player.playerId)?.pose === pose);
        assert.ok(received, 'Peer missed pose transition to ' + pose);
      }

      // Speed hack attempt via move should trigger position_correction
      const corrPromise = waitForMessage(roomA, 'position_correction', 3000);
      roomA.send('move', { lon: 116.3267, lat: 40.0024, alt: 0, yaw: 0, pose: 'run', regionId: 'nl-amsterdam' });
      const corr = await corrPromise;
      assert.equal(corr.reason, 'speed_limit');
    });

    await runTest('T4: 同身份重复登录踢出旧连接且无重复角色', async () => {
      const replacedPromise = waitForMessage(roomA, 'session_replaced', 3000);
      const roomA2 = await colyseusA2.joinById(shardIdA, {
        worldId: 'earth-lowpoly-main',
        token: guestA.token,
        displayName: '运河向导A',
      });
      const replaced = await replacedPromise;
      assert.equal(replaced.reason, 'duplicate_login');
      await sleep(250);

      // Still only 2 players in shard (no duplicate avatar for A)
      assert.equal(roomA2.state.players.size, 2, 'Duplicate login must not create duplicate player entry');
      roomA = roomA2;
    });

    await runTest('T5: 跨越精修边界进入全球漫游、跨城出行同分线与跨城距离隔离', async () => {
      // Simulate walking across Amsterdam boundary into global-whitebox via travel/move
      const globalLon = 4.915;
      const globalLat = 52.385;
      roomA.send('testTravel', { lon: globalLon, lat: globalLat, alt: 0, yaw: 0.5, regionId: 'global-whitebox' });
      const inGlobal = await waitForCondition(() => {
        const p = roomB.state.players.get(guestA.player.playerId);
        return p && p.regionId === 'global-whitebox' && Math.abs(p.lon - globalLon) < 1e-5;
      });
      assert.ok(inGlobal, 'Crossing to global-whitebox must stay in same shard and sync WGS-84');

      // Travel across continents to Tsinghua Beijing while staying in same shard
      const bjLon = 116.3267;
      const bjLat = 40.0024;
      roomA.send('testTravel', { lon: bjLon, lat: bjLat, alt: 50, yaw: 0, regionId: 'cn-bj-tsinghua' });
      const inBj = await waitForCondition(() => {
        const p = roomB.state.players.get(guestA.player.playerId);
        return p && p.regionId === 'cn-bj-tsinghua' && Math.abs(p.lon - bjLon) < 1e-4;
      });
      assert.ok(inBj, 'Cross-city travel must update global coords and regionId');

      const pA = roomB.state.players.get(guestA.player.playerId);
      const pB = roomB.state.players.get(guestB.player.playerId);
      const crossCityDistM = haversineMeters({ lon: pA.lon, lat: pA.lat }, { lon: pB.lon, lat: pB.lat });
      assert.ok(crossCityDistM > 7_000_000, `Amsterdam-Beijing distance must be >7000km, got ${crossCityDistM}`);
    });

    await runTest('T6: 共建提案关联 playerId、普通游客越权 403 拦截、审核合并/回退广播', async () => {
      // Guest submits a Mong Kok block PR
      const submitRes = await fetch(`${BASE_URL}/api/revisions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guestA.token}`,
        },
        body: JSON.stringify({
          regionId: 'cn-hk-mongkok',
          author: '运河向导A',
          x: 20,
          z: 30,
          width: 24,
          depth: 18,
          height: 42,
          roofStyle: 'flat',
          colorTone: 'terracotta',
          note: 'E2E 共建测试楼',
        }),
      });
      assert.equal(submitRes.status, 201);
      const rec = await submitRes.json();
      assert.equal(rec.status, 'pending_review');
      assert.equal(rec.authorPlayerId, guestA.player.playerId);

      // Normal guest tries to merge -> MUST be 403 Forbidden
      const guestMerge = await fetch(`${BASE_URL}/api/revisions/${rec.revisionId}/merge`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${guestA.token}` },
      });
      assert.equal(guestMerge.status, 403, 'Normal guest must receive 403 on merge');

      // Admin/reviewer merges -> 200 + broadcast to online clients
      const revBroadcastPromise = waitForMessage(roomB, 'revisions_updated', 3000);
      const adminMerge = await fetch(`${BASE_URL}/api/revisions/${rec.revisionId}/merge`, {
        method: 'POST',
        headers: { 'X-Admin-Token': ADMIN_TOKEN },
      });
      assert.equal(adminMerge.status, 200);
      const broadcast = await revBroadcastPromise;
      assert.equal(broadcast.regionId, 'cn-hk-mongkok');
      assert.ok(broadcast.revisions.some((r) => r.revisionId === rec.revisionId && r.status === 'merged'));

      // Normal guest tries to revert -> MUST be 403 Forbidden
      const guestRevert = await fetch(`${BASE_URL}/api/revisions/${rec.revisionId}/revert`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${guestA.token}` },
      });
      assert.equal(guestRevert.status, 403, 'Normal guest must receive 403 on revert');

      // Admin/reviewer reverts -> 200 + broadcast
      const revBroadcast2 = waitForMessage(roomB, 'revisions_updated', 3000);
      const adminRevert = await fetch(`${BASE_URL}/api/revisions/${rec.revisionId}/revert`, {
        method: 'POST',
        headers: { 'X-Admin-Token': ADMIN_TOKEN },
      });
      assert.equal(adminRevert.status, 200);
      const b2 = await revBroadcast2;
      assert.ok(b2.revisions.some((r) => r.revisionId === rec.revisionId && r.status === 'reverted'));
    });

    await runTest('T7: 服务端重启后游客身份、位置、昵称与共建历史完整恢复', async () => {
      // Cleanly leave and restart server
      await roomA.leave(true);
      await roomB.leave(true);
      await sleep(300);
      await stopServer(srv.child);

      srv = startServer(tmpDir);
      await waitForHealth();

      // Re-authenticate A with original token after restart
      const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${guestA.token}` },
      });
      assert.equal(meRes.status, 200);
      const me = await meRes.json();
      assert.equal(me.player.playerId, guestA.player.playerId);
      assert.equal(me.player.displayName, '运河向导A');
      assert.equal(me.player.regionId, 'cn-bj-tsinghua');
      assert.ok(Math.abs(me.player.lon - 116.3267) < 1e-3);
      assert.ok(Math.abs(me.player.lat - 40.0024) < 1e-3);
      assert.equal(me.bindings.length, 1);

      // Rejoin shard and verify welcome restores Beijing position
      const colyseusAfter = new Client(WS_URL);
      const roomAfter = await colyseusAfter.joinOrCreate('world_shard', {
        worldId: 'earth-lowpoly-main',
        token: guestA.token,
      });
      const wAfter = await waitForMessage(roomAfter, 'welcome');
      assert.equal(wAfter.regionId, 'cn-bj-tsinghua');
      assert.ok(Math.abs(wAfter.lon - 116.3267) < 1e-3);
      await roomAfter.leave(true);

      // Verify revisions persisted across restart
      const revRes = await fetch(`${BASE_URL}/api/revisions?regionId=cn-hk-mongkok`);
      const revData = await revRes.json();
      assert.ok(revData.revisions.length >= 1 && revData.revisions[0].status === 'reverted');
    });

    await runTest('T8: 单机生产静态前端托管验证 (GET /)', async () => {
      const htmlRes = await fetch(`${BASE_URL}/`);
      assert.equal(htmlRes.status, 200);
      const ct = htmlRes.headers.get('content-type') || '';
      assert.ok(ct.includes('text/html'), `Expected text/html, got ${ct}`);
    });

    console.log(`\n🎉 All ${results.length} E2E test suites PASSED!`);
  } finally {
    await stopServer(srv.child);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('\nE2E suite failed:', err);
  process.exit(1);
});
