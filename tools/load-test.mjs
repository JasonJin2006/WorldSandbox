/**
 * Protocol-level simulated multi-client load benchmark for WorldSandbox Phase 1.
 * NOTE: This script tests server capacity, Colyseus sync latency, CPU, memory, and drop rate
 * using simulated protocol bots. It does NOT measure real browser WebGL rendering FPS.
 *
 * Usage:
 *   node tools/load-test.mjs [--tiers=10,30,50,80,100] [--duration=15] [--port=2668]
 */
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

function parseArgs() {
  const args = { tiers: [10, 30, 50, 80, 100], durationSec: 15, port: 2668, moveHz: 10 };
  for (const a of process.argv.slice(2)) {
    if (a.startsWith('--tiers=')) {
      args.tiers = a
        .slice(8)
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
    } else if (a.startsWith('--duration=')) {
      args.durationSec = Math.max(5, Number(a.slice(11)) || 15);
    } else if (a.startsWith('--port=')) {
      args.port = Number(a.slice(7)) || 2668;
    } else if (a.startsWith('--move-hz=')) {
      args.moveHz = Math.max(1, Number(a.slice(10)) || 10);
    }
  }
  return args;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[idx];
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error('Server health check timed out');
}

function startServer(port, tmpDir) {
  const serverEntry = path.join(repoRoot, 'apps/server/dist/index.js');
  const child = spawn(process.execPath, [serverEntry], {
    cwd: path.join(repoRoot, 'apps/server'),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      WS_DATA_DIR: tmpDir,
      WS_DB_PATH: path.join(tmpDir, 'loadtest.sqlite'),
      WS_MAX_SHARD_CLIENTS: '120',
      WS_PATCH_RATE_MS: '50',
      WS_PERSIST_THROTTLE_MS: '3000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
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

async function runTier(baseUrl, wsUrl, count, durationSec, moveHz) {
  const bots = [];
  const rttSamples = [];
  let joinErrors = 0;
  let unexpectedDrops = 0;
  let statePatchesReceived = 0;
  let movesSent = 0;

  const baseLon = 4.88943;
  const baseLat = 52.37073;
  const joinStart = Date.now();

  // Staggered ramp-up in batches of 10 to mimic real roadshow audience joining
  for (let i = 0; i < count; i += 10) {
    const batch = [];
    for (let j = i; j < Math.min(i + 10, count); j++) {
      batch.push(
        (async () => {
          try {
            const authRes = await fetch(`${baseUrl}/api/auth/guest`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ displayName: `Bot-${j + 1}`, regionId: 'nl-amsterdam' }),
            });
            if (!authRes.ok) throw new Error(`auth ${authRes.status}`);
            const { token, player } = await authRes.json();

            const client = new Client(wsUrl);
            const room = await client.joinOrCreate('world_shard', {
              worldId: 'earth-lowpoly-main',
              token,
              displayName: player.displayName,
            });

            const bot = {
              id: j,
              playerId: player.playerId,
              room,
              lon: player.lon,
              lat: player.lat,
              angle: (j / count) * Math.PI * 2,
              closing: false,
            };

            room.onMessage('welcome', (w) => {
              if (typeof w?.lon === 'number') bot.lon = w.lon;
              if (typeof w?.lat === 'number') bot.lat = w.lat;
            });
            room.onMessage('position_correction', (c) => {
              if (typeof c?.lon === 'number') bot.lon = c.lon;
              if (typeof c?.lat === 'number') bot.lat = c.lat;
            });
            room.onStateChange(() => {
              statePatchesReceived++;
            });
            room.onMessage('pong', (msg) => {
              if (typeof msg?.t === 'number') {
                rttSamples.push(performance.now() - msg.t);
              }
            });
            room.onLeave(() => {
              if (!bot.closing) unexpectedDrops++;
            });

            bots.push(bot);
          } catch {
            joinErrors++;
          }
        })()
      );
    }
    await Promise.all(batch);
    await sleep(60);
  }

  const joinDurationMs = Date.now() - joinStart;
  const mBefore = await (await fetch(`${baseUrl}/api/metrics`)).json();
  const wallStart = Date.now();

  const moveIntervalMs = Math.round(1000 / moveHz);
  const moveTimer = setInterval(() => {
    for (const bot of bots) {
      bot.angle += 0.08;
      // Walk smoothly ~0.5m per tick (5 m/s at 10Hz) around spawn point
      bot.lon += Math.cos(bot.angle) * 0.000007;
      bot.lat += Math.sin(bot.angle) * 0.0000045;
      try {
        bot.room.send('move', {
          lon: bot.lon,
          lat: bot.lat,
          alt: 0,
          yaw: bot.angle,
          pose: 'walk',
          regionId: 'nl-amsterdam',
        });
        movesSent++;
      } catch {
        // ignore if closing
      }
    }
  }, moveIntervalMs);

  const pingTimer = setInterval(() => {
    // Sample up to 20 bots per second for RTT
    const step = Math.max(1, Math.floor(bots.length / 20));
    for (let i = 0; i < bots.length; i += step) {
      try {
        bots[i].room.send('ping', { t: performance.now() });
      } catch {}
    }
  }, 1000);

  // Sample metrics at midpoint and end
  let peakRssMB = mBefore.memory.rssMB;
  let peakHeapMB = mBefore.memory.heapUsedMB;
  const sampleTimer = setInterval(async () => {
    try {
      const m = await (await fetch(`${baseUrl}/api/metrics`)).json();
      peakRssMB = Math.max(peakRssMB, m.memory.rssMB);
      peakHeapMB = Math.max(peakHeapMB, m.memory.heapUsedMB);
    } catch {}
  }, 2000);

  await sleep(durationSec * 1000);

  clearInterval(moveTimer);
  clearInterval(pingTimer);
  clearInterval(sampleTimer);

  const mAfter = await (await fetch(`${baseUrl}/api/metrics`)).json();
  const wallMs = Date.now() - wallStart;
  peakRssMB = Math.max(peakRssMB, mAfter.memory.rssMB);
  peakHeapMB = Math.max(peakHeapMB, mAfter.memory.heapUsedMB);

  const cpuDeltaUs =
    (mAfter.cpuUsageUs.user - mBefore.cpuUsageUs.user) +
    (mAfter.cpuUsageUs.system - mBefore.cpuUsageUs.system);
  const cpuPct = Number(((cpuDeltaUs / (wallMs * 1000)) * 100).toFixed(1));

  const sortedRtt = [...rttSamples].sort((a, b) => a - b);
  const moveDelta = mAfter.counters.moveMessages - mBefore.counters.moveMessages;
  const rejectedDelta = mAfter.counters.rejectedMoves - mBefore.counters.rejectedMoves;

  const summary = {
    tierClients: count,
    connectedClients: bots.length,
    joinErrors,
    joinDurationMs,
    unexpectedDrops,
    dropRatePct: Number(((unexpectedDrops / Math.max(1, bots.length)) * 100).toFixed(2)),
    shardsUsed: mAfter.shards.length,
    maxClientsInShard: Math.max(0, ...mAfter.shards.map((s) => s.clients)),
    durationSec: Number((wallMs / 1000).toFixed(1)),
    serverCpuPct: cpuPct,
    peakRssMB: Number(peakRssMB.toFixed(1)),
    peakHeapMB: Number(peakHeapMB.toFixed(1)),
    movesSent,
    movesProcessed: moveDelta,
    rejectedMoves: rejectedDelta,
    movesPerSec: Number((moveDelta / (wallMs / 1000)).toFixed(1)),
    statePatchesPerSecTotal: Number((statePatchesReceived / (wallMs / 1000)).toFixed(1)),
    rttP50Ms: Number(quantile(sortedRtt, 0.5).toFixed(2)),
    rttP95Ms: Number(quantile(sortedRtt, 0.95).toFixed(2)),
    rttP99Ms: Number(quantile(sortedRtt, 0.99).toFixed(2)),
    rttMaxMs: Number((sortedRtt[sortedRtt.length - 1] ?? 0).toFixed(2)),
    rttSamples: sortedRtt.length,
  };

  // Cleanly disconnect all bots before next tier
  await Promise.all(
    bots.map(async (b) => {
      b.closing = true;
      try {
        await b.room.leave(true);
      } catch {}
    })
  );
  await sleep(1200);

  return summary;
}

async function main() {
  const args = parseArgs();
  const baseUrl = `http://127.0.0.1:${args.port}`;
  const wsUrl = `ws://127.0.0.1:${args.port}`;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'worldsandbox-load-'));
  const server = startServer(args.port, tmpDir);

  console.log(
    `Starting protocol-level load test: tiers=${args.tiers.join(',')} duration=${args.durationSec}s moveHz=${args.moveHz}`
  );

  try {
    await waitForHealth(baseUrl);
    const results = [];
    for (const tier of args.tiers) {
      console.log(`\n--- Running tier: ${tier} concurrent simulated bots (${args.durationSec}s) ---`);
      const res = await runTier(baseUrl, wsUrl, tier, args.durationSec, args.moveHz);
      results.push(res);
      console.log(
        `Tier ${tier}: connected=${res.connectedClients}/${tier} shards=${res.shardsUsed} drop=${res.dropRatePct}% ` +
          `CPU=${res.serverCpuPct}% RSS=${res.peakRssMB}MB Heap=${res.peakHeapMB}MB ` +
          `moves/s=${res.movesPerSec} RTT(p50/p95/p99)=${res.rttP50Ms}/${res.rttP95Ms}/${res.rttP99Ms}ms`
      );
    }

    const reportPath = path.join(repoRoot, process.env.WS_PHASE3_TEST === '1' ? 'docs/runs/phase3-load.json' : 'docs/runs/load-test-results.json');
    await fs.mkdir(path.dirname(reportPath), { recursive: true });
    await fs.writeFile(
      reportPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          nodeVersion: process.version,
          platform: `${process.platform} ${process.arch}`,
          cpus: os.cpus().length,
          note: 'Simulated Colyseus protocol bots only; does NOT represent real browser WebGL rendering FPS.',
          args,
          results,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`\nSaved load test results to ${reportPath}`);
  } finally {
    await stopServer(server);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
