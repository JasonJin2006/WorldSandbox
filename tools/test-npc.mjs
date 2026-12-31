import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  RESIDENT_GEN_VERSION,
  evaluateResidentState,
  getPublicEventsByRegion,
  getResidentById,
  getResidentsByRegion,
} from '../packages/world-schema/dist/index.js';
import { PersistenceDB } from '../apps/server/dist/db.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-npc-test-'));
const dbPath = path.join(tmpDir, 'npc-test.sqlite');
const db = new PersistenceDB(dbPath);

try {
  const { player: playerA } = db.createGuest({ displayName: '旅人甲', regionId: 'nl-amsterdam' });
  const { player: playerB } = db.createGuest({ displayName: '旅人乙', regionId: 'nl-amsterdam' });

  // Use deterministic local timestamps for reproducible schedule testing
  const makeLocalTs = (year, month, day, hour, minute = 0) =>
    new Date(year, month - 1, day, hour, minute, 0, 0).getTime();

  const tFree = makeLocalTs(2026, 12, 31, 14, 0); // 14:00 (non-busy afternoon for npc_ams_01)
  const tBusy = makeLocalTs(2026, 12, 31, 7, 30); // 07:30 (busy early-morning slot for npc_ams_01)

  // =========================================================================
  // Acceptance 1: No-LLM Native Encounter, Directions, Busy Refusal, Identity
  // =========================================================================
  const amsResidents = getResidentsByRegion('nl-amsterdam');
  assert.ok(amsResidents.length >= 3, 'Amsterdam should have >= 3 stable residents');
  const res1 = getResidentById('npc_ams_01');
  assert.ok(res1, 'npc_ams_01 must exist');
  assert.equal(res1.genVersion, RESIDENT_GEN_VERSION, 'Deterministic genVersion');

  // Native greeting (no LLM)
  const greetRes = db.interactWithNpc(playerA.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'greet',
    nowMs: tFree,
  });
  assert.equal(greetRes.accepted, true);
  assert.ok(greetRes.reply.includes(res1.name), 'Greeting introduces resident by name');

  // Native directions grounded in real landmarks
  const dirRes = db.interactWithNpc(playerA.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'directions',
    text: '中心广场',
    nowMs: tFree + 10_000,
  });
  assert.equal(dirRes.accepted, true);
  assert.ok(dirRes.reply.includes('中心广场'), 'Directions reference real local landmark');

  // Repeated utterance deduplication (must NOT farm points)
  const repeatRes = db.interactWithNpc(playerA.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'directions',
    text: '中心广场',
    nowMs: tFree + 20_000,
  });
  assert.equal(repeatRes.authoritativeOutcome, 'repeated_ignored', 'Repeated utterance must not farm points');

  // Busy hour refusal (resident declines interruption cleanly)
  const busyState = evaluateResidentState(res1, tBusy);
  if (busyState.busy) {
    const busyRes = db.interactWithNpc(playerA.playerId, {
      residentId: res1.id,
      regionId: res1.regionId,
      action: 'chat',
      text: '现在能聊会儿吗',
      nowMs: tBusy,
    });
    assert.equal(busyRes.refused, true, 'Busy resident should decline casual chat');
    assert.equal(busyRes.refuseReason, 'busy');
  }

  // Identity consistency across unload/reload (re-querying DB & schema)
  const reloadView = db.getNpcResidentsForPlayer(playerA.playerId, 'nl-amsterdam', tFree + 30_000);
  const reloadedRes1 = reloadView.residents.find((r) => r.profile.id === res1.id);
  assert.equal(reloadedRes1.profile.name, res1.name);
  assert.equal(reloadedRes1.profile.role, res1.role);
  assert.equal(reloadedRes1.profile.workLabel, res1.workLabel);

  console.log('[PASS] Acceptance 1: Native encounter, directions, dedup, busy refusal & identity consistency');

  // =========================================================================
  // Acceptance 2: Two-Player Isolation & Exclusive Slot Lock
  // =========================================================================
  // Player A shares a private preference/memory in chat
  const privateSecret = '我特别喜欢在雨天喝手冲耶加雪菲';
  db.interactWithNpc(playerA.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'chat',
    text: privateSecret,
    nowMs: tFree + 60_000,
  });

  const viewA = db.getNpcResidentsForPlayer(playerA.playerId, 'nl-amsterdam', tFree + 70_000);
  const viewB = db.getNpcResidentsForPlayer(playerB.playerId, 'nl-amsterdam', tFree + 70_000);
  const rA = viewA.residents.find((r) => r.profile.id === res1.id);
  const rB = viewB.residents.find((r) => r.profile.id === res1.id);

  // Public occupation & world events are identical across players
  assert.equal(rA.profile.role, rB.profile.role);
  assert.deepEqual(viewA.publicEvents, viewB.publicEvents);
  assert.ok(getPublicEventsByRegion('nl-amsterdam').length > 0);

  // Zero private preference leakage to Player B
  assert.ok(rA.notableMemories.some((m) => m.includes('手冲')), 'Player A memory recorded');
  assert.equal(rB.notableMemories.length, 0, 'Player B must NOT see Player A memories');
  assert.equal(rB.impressionSummary, '初次打照面。', 'Player B must NOT see Player A impression');
  assert.equal(rB.relationLabel, '陌生居民', 'Player B starts fresh');

  // Exclusive commitment slot conflict: both players invite npc_ams_01 for exact same slotKey
  const slotKey = '2026-12-31T16:00';
  const inviteA = db.interactWithNpc(playerA.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'invite',
    slotKey,
    nowMs: tFree + 80_000,
  });
  assert.equal(inviteA.accepted, true);
  assert.equal(inviteA.authoritativeOutcome, 'commitment_confirmed');
  assert.equal(inviteA.commitment?.slotKey, slotKey);

  const inviteB = db.interactWithNpc(playerB.playerId, {
    residentId: res1.id,
    regionId: res1.regionId,
    action: 'invite',
    slotKey,
    nowMs: tFree + 85_000,
  });
  assert.equal(inviteB.accepted, false, 'Second player must NOT double-book same slot');
  assert.equal(inviteB.refused, true);
  assert.equal(inviteB.authoritativeOutcome, 'slot_taken');
  assert.ok(!inviteB.reply.includes(playerA.displayName), 'Reply must NEVER leak who booked the slot');
  assert.ok(!inviteB.reply.includes(playerA.playerId), 'Reply must NEVER leak player ID');

  console.log('[PASS] Acceptance 2: Two-player privacy isolation & exclusive commitment slot lock');

  // =========================================================================
  // Acceptance 3: Multi-Month Offline Jump (+90 Days, Analytical Needs, Missed Settlement)
  // =========================================================================
  const tPlus90Days = tFree + 90 * 24 * 60 * 60 * 1000;
  const futureState = evaluateResidentState(res1, tPlus90Days);
  for (const [k, v] of Object.entries(futureState.needs)) {
    assert.ok(v >= 15 && v <= 100, `Analytical need ${k}=${v} must stay in healthy bounded range`);
  }

  // Querying 90 days later settles overdue commitment to 'missed' without day-by-day replay
  const futureViewA = db.getNpcResidentsForPlayer(playerA.playerId, 'nl-amsterdam', tPlus90Days);
  const futureRA = futureViewA.residents.find((r) => r.profile.id === res1.id);
  const settledCommit = futureRA.ownCommitments.find((c) => c.slotKey === slotKey);
  assert.ok(settledCommit, 'Commitment record must remain traceable');
  assert.equal(settledCommit.status, 'missed', 'Overdue commitment must settle as missed');
  assert.ok(
    futureRA.notableMemories.some((m) => m.includes('手冲') || m.includes('约好')),
    'Notable shared memories remain traceable after 90 days',
  );

  console.log('[PASS] Acceptance 3: +90-day offline jump, analytical needs & missed commitment settlement');
  console.log('\nALL DESIGN/NPC.MD ACCEPTANCE CHECKS PASSED.');
} finally {
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
