import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ALL_AVATAR_VARIANT_IDS,
  AVATAR_BOTTOM_PALETTE,
  AVATAR_HAIR_PALETTE,
  AVATAR_SKIN_PALETTE,
  AVATAR_TINT_PALETTE,
  DEFAULT_WORLD,
  MAX_PLAYER_PHOTOS,
  PHOTO_REWARD_COINS,
  PHOTO_REWARD_XP, activeBuff, consume, withUmbrella,
  clampHeightScale,
  createStarterLifeState, buyGroceries, type Receipt,
  getRegionById,
  isValidAvatarVariant,
  isValidBrowStyle,
  isHaircut,
  isValidHexTint,
  localToWgs84,
  sanitizeInterests,
  residences, starterHome, validLayout, type Home, type Furniture,
  quests,questHere,letterReward,type QuestCommand,type QuestProgress,type QuestReply,
  xpToSkillLevel, stampXP, type Visit, type VisitResult,
  type AccountBindingRecord,
  type CreatePhotoInput,
  type InviteRecord,
  type PlayerLifeState,
  type PlayerPhotoRecord,
  type PlayerProfile,
  type PlayerRole,
  type UpdateLifeProfileInput,
  arbitrateNpcInteraction,
  createDefaultRelationship,
  evaluateResidentState,
  getPublicEventsByRegion,
  relationshipQualitativeLabel,
  getResidentById,
  getResidentsByRegion,
  type NpcCommitmentRecord,
  type NpcInteractRequest,
  type NpcInteractResponse,
  type NpcRelationshipRecord,
} from '@worldsandbox/world-schema';
import { SERVER_CONFIG } from './config.js';

const AVATAR_VARIANTS: readonly string[] = ALL_AVATAR_VARIANT_IDS;
const AVATAR_TINTS: readonly string[] = AVATAR_TINT_PALETTE.map((c) => c.hex);

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function randomId(prefix: string, bytes = 8): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

function randomInviteCode(): string {
  return crypto.randomBytes(5).toString('base64url').slice(0, 8).toUpperCase();
}

function rowToPlayer(row: any): PlayerProfile {
  return {
    playerId: String(row.player_id),
    role: (row.role || 'guest') as PlayerRole,
    displayName: String(row.display_name),
    avatarVariant: String(row.avatar_variant),
    avatarTint: String(row.avatar_tint),
    worldId: String(row.world_id),
    regionId: String(row.region_id),
    lon: Number(row.lon),
    lat: Number(row.lat),
    alt: Number(row.alt ?? 0),
    yaw: Number(row.yaw ?? 0),
    lastShardId: String(row.last_shard_id ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastSeenAt: String(row.last_seen_at),
  };
}

export class PersistenceDB {
  private db: DatabaseSync;

  constructor(private dbPath = SERVER_CONFIG.dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS players (
        player_id TEXT PRIMARY KEY,
        token_hash TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL DEFAULT 'guest',
        display_name TEXT NOT NULL,
        avatar_variant TEXT NOT NULL,
        avatar_tint TEXT NOT NULL,
        world_id TEXT NOT NULL,
        region_id TEXT NOT NULL,
        lon REAL NOT NULL,
        lat REAL NOT NULL,
        alt REAL NOT NULL DEFAULT 0,
        yaw REAL NOT NULL DEFAULT 0,
        last_shard_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS account_bindings (
        binding_id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        provider_subject TEXT NOT NULL,
        bound_at TEXT NOT NULL,
        UNIQUE(provider, provider_subject)
      );

      CREATE TABLE IF NOT EXISTS invites (
        invite_code TEXT PRIMARY KEY,
        creator_player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
        creator_name TEXT NOT NULL,
        world_id TEXT NOT NULL,
        shard_id TEXT NOT NULL,
        region_id TEXT NOT NULL,
        lon REAL NOT NULL,
        lat REAL NOT NULL,
        alt REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_invites_expires ON invites(expires_at);

      CREATE TABLE IF NOT EXISTS homes (player_id TEXT PRIMARY KEY,unit TEXT NOT NULL,items TEXT NOT NULL,revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS player_quests (
        player_id TEXT NOT NULL, id TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0,
        claimed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(player_id,id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_quest ON player_quests(player_id) WHERE claimed=0;
      CREATE TABLE IF NOT EXISTS player_visits (
        player_id TEXT NOT NULL, place_id TEXT NOT NULL,
        discovered_at TEXT NOT NULL, stamped_at TEXT,
        PRIMARY KEY(player_id,place_id)
      );
      CREATE TABLE IF NOT EXISTS mart_orders (
        player_id TEXT NOT NULL, order_id TEXT NOT NULL,
        PRIMARY KEY(player_id,order_id)
      );
      CREATE TABLE IF NOT EXISTS player_life (
        player_id TEXT PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
        height_scale REAL NOT NULL DEFAULT 1,
        avatar_meta_json TEXT NOT NULL DEFAULT '{}',
        interests_json TEXT NOT NULL DEFAULT '[]',
        coins INTEGER NOT NULL DEFAULT 500,
        skills_json TEXT NOT NULL DEFAULT '{}',
        buffs_json TEXT NOT NULL DEFAULT '[]',
        inventory_json TEXT NOT NULL DEFAULT '[]',
        transactions_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS player_photos (
        photo_id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        region_id TEXT NOT NULL,
        city_name TEXT NOT NULL,
        district_name TEXT NOT NULL,
        lon REAL NOT NULL,
        lat REAL NOT NULL,
        data_url TEXT NOT NULL,
        taken_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_player_photos_player ON player_photos(player_id, taken_at DESC);

      CREATE TABLE IF NOT EXISTS npc_relationships (
        player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
        resident_id TEXT NOT NULL,
        familiarity REAL NOT NULL DEFAULT 0,
        affection REAL NOT NULL DEFAULT 50,
        trust REAL NOT NULL DEFAULT 40,
        impression_summary TEXT NOT NULL DEFAULT '',
        notable_memories_json TEXT NOT NULL DEFAULT '[]',
        last_spoken_at INTEGER NOT NULL DEFAULT 0,
        last_utterance_hash TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (player_id, resident_id)
      );

      CREATE TABLE IF NOT EXISTS npc_commitments (
        id TEXT PRIMARY KEY,
        resident_id TEXT NOT NULL,
        player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        region_id TEXT NOT NULL,
        place_label TEXT NOT NULL,
        x REAL NOT NULL,
        z REAL NOT NULL,
        slot_key TEXT NOT NULL,
        scheduled_for INTEGER NOT NULL,
        deadline_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_npc_commit_player ON npc_commitments(player_id, resident_id, status);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_npc_commit_slot ON npc_commitments(resident_id, slot_key) WHERE status = 'pending';
    `);

    try {
      this.db.exec(`ALTER TABLE player_life ADD COLUMN avatar_meta_json TEXT NOT NULL DEFAULT '{}'`);
    } catch {
      // Column already exists
    }
  }

  close() {
    this.db.close();
  }

  createGuest(initial?: {
    displayName?: string;
    regionId?: string;
    worldId?: string;
    avatarVariant?: string;
    avatarTint?: string;
  }): { player: PlayerProfile; token: string } {
    const playerId = randomId('pl', 8);
    const token = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256(token);
    const now = new Date().toISOString();

    const region = getRegionById(initial?.regionId || 'nl-amsterdam');
    const spawnGeo = localToWgs84(
      { x: region.spawn[0], y: region.spawn[1], z: region.spawn[2] },
      region.origin
    );
    const displayName =
      (initial?.displayName || '').trim().slice(0, 16) ||
      `旅人-${playerId.slice(-4).toUpperCase()}`;
    const avatarVariant =
      initial?.avatarVariant && AVATAR_VARIANTS.includes(initial.avatarVariant)
        ? initial.avatarVariant
        : AVATAR_VARIANTS[crypto.randomInt(AVATAR_VARIANTS.length)];
    const avatarTint =
      initial?.avatarTint && /^#[0-9a-fA-F]{6}$/.test(initial.avatarTint)
        ? initial.avatarTint
        : AVATAR_TINTS[crypto.randomInt(AVATAR_TINTS.length)];

    const worldId = initial?.worldId || DEFAULT_WORLD.worldId;

    this.db
      .prepare(
        `INSERT INTO players (
          player_id, token_hash, role, display_name, avatar_variant, avatar_tint,
          world_id, region_id, lon, lat, alt, yaw, last_shard_id, created_at, updated_at, last_seen_at
        ) VALUES (?, ?, 'guest', ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)`
      )
      .run(
        playerId,
        tokenHash,
        displayName,
        avatarVariant,
        avatarTint,
        worldId,
        region.regionId,
        spawnGeo.lon,
        spawnGeo.lat,
        spawnGeo.alt ?? 0,
        now,
        now,
        now
      );

    const player = this.getPlayerById(playerId)!;
    return { player, token };
  }

  authenticateToken(token: string | undefined | null): PlayerProfile | null {
    if (!token || typeof token !== 'string' || token.length < 16) return null;
    const hash = sha256(token.trim());
    const row = this.db.prepare('SELECT * FROM players WHERE token_hash = ?').get(hash);
    if (!row) return null;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE players SET last_seen_at = ? WHERE player_id = ?').run(now, (row as any).player_id);
    return rowToPlayer({ ...(row as any), last_seen_at: now });
  }

  getPlayerById(playerId: string): PlayerProfile | null {
    const row = this.db.prepare('SELECT * FROM players WHERE player_id = ?').get(playerId);
    return row ? rowToPlayer(row) : null;
  }

  updatePlayer(
    playerId: string,
    patch: Partial<{
      displayName: string;
      avatarVariant: string;
      avatarTint: string;
      worldId: string;
      regionId: string;
      lon: number;
      lat: number;
      alt: number;
      yaw: number;
      lastShardId: string;
      role: PlayerRole;
    }>
  ): PlayerProfile | null {
    const cur = this.getPlayerById(playerId);
    if (!cur) return null;
    const now = new Date().toISOString();

    const next = {
      displayName:
        patch.displayName !== undefined
          ? patch.displayName.trim().slice(0, 16) || cur.displayName
          : cur.displayName,
      avatarVariant:
        patch.avatarVariant && AVATAR_VARIANTS.includes(patch.avatarVariant)
          ? patch.avatarVariant
          : cur.avatarVariant,
      avatarTint:
        patch.avatarTint && /^#[0-9a-fA-F]{6}$/.test(patch.avatarTint)
          ? patch.avatarTint
          : cur.avatarTint,
      worldId: patch.worldId || cur.worldId,
      regionId: patch.regionId || cur.regionId,
      lon: typeof patch.lon === 'number' && Number.isFinite(patch.lon) ? patch.lon : cur.lon,
      lat: typeof patch.lat === 'number' && Number.isFinite(patch.lat) ? patch.lat : cur.lat,
      alt: typeof patch.alt === 'number' && Number.isFinite(patch.alt) ? patch.alt : cur.alt,
      yaw: typeof patch.yaw === 'number' && Number.isFinite(patch.yaw) ? patch.yaw : cur.yaw,
      lastShardId: patch.lastShardId !== undefined ? patch.lastShardId : cur.lastShardId,
      role: patch.role ?? cur.role,
    };

    this.db
      .prepare(
        `UPDATE players SET
          display_name = ?, avatar_variant = ?, avatar_tint = ?,
          world_id = ?, region_id = ?, lon = ?, lat = ?, alt = ?, yaw = ?,
          last_shard_id = ?, role = ?, updated_at = ?, last_seen_at = ?
        WHERE player_id = ?`
      )
      .run(
        next.displayName,
        next.avatarVariant,
        next.avatarTint,
        next.worldId,
        next.regionId,
        next.lon,
        next.lat,
        next.alt,
        next.yaw,
        next.lastShardId,
        next.role,
        now,
        now,
        playerId
      );

    return this.getPlayerById(playerId);
  }

  /** Reserved interface for future formal account binding while keeping the original playerId. */
  bindAccount(playerId: string, provider: string, providerSubject: string): AccountBindingRecord {
    const cleanProvider = provider.trim().toLowerCase().slice(0, 32);
    const cleanSubject = providerSubject.trim().slice(0, 128);
    if (!cleanProvider || !cleanSubject) throw new Error('Invalid provider or subject');
    const bindingId = randomId('bind', 8);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO account_bindings (binding_id, player_id, provider, provider_subject, bound_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(bindingId, playerId, cleanProvider, cleanSubject, now);
    return { bindingId, playerId, provider: cleanProvider, providerSubject: cleanSubject, boundAt: now };
  }

  listBindings(playerId: string): AccountBindingRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM account_bindings WHERE player_id = ? ORDER BY bound_at DESC')
      .all(playerId);
    return rows.map((r: any) => ({
      bindingId: String(r.binding_id),
      playerId: String(r.player_id),
      provider: String(r.provider),
      providerSubject: String(r.provider_subject),
      boundAt: String(r.bound_at),
    }));
  }

  createInvite(params: {
    creatorPlayerId: string;
    creatorName: string;
    worldId: string;
    shardId: string;
    regionId: string;
    lon: number;
    lat: number;
    alt?: number;
    ttlSec?: number;
  }): InviteRecord {
    const inviteCode = randomInviteCode();
    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + (params.ttlSec ?? SERVER_CONFIG.inviteTtlSec) * 1000).toISOString();

    this.db
      .prepare(
        `INSERT INTO invites (
          invite_code, creator_player_id, creator_name, world_id, shard_id,
          region_id, lon, lat, alt, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        inviteCode,
        params.creatorPlayerId,
        params.creatorName,
        params.worldId,
        params.shardId,
        params.regionId,
        params.lon,
        params.lat,
        params.alt ?? 0,
        createdAt,
        expiresAt
      );

    return {
      inviteCode,
      creatorPlayerId: params.creatorPlayerId,
      creatorName: params.creatorName,
      worldId: params.worldId,
      shardId: params.shardId,
      regionId: params.regionId,
      lon: params.lon,
      lat: params.lat,
      alt: params.alt ?? 0,
      createdAt,
      expiresAt,
    };
  }

  getInvite(inviteCode: string): InviteRecord | null {
    const row = this.db
      .prepare('SELECT * FROM invites WHERE invite_code = ?')
      .get(inviteCode.trim().toUpperCase());
    if (!row) return null;
    const r = row as any;
    return {
      inviteCode: String(r.invite_code),
      creatorPlayerId: String(r.creator_player_id),
      creatorName: String(r.creator_name),
      worldId: String(r.world_id),
      shardId: String(r.shard_id),
      regionId: String(r.region_id),
      lon: Number(r.lon),
      lat: Number(r.lat),
      alt: Number(r.alt ?? 0),
      createdAt: String(r.created_at),
      expiresAt: String(r.expires_at),
    };
  }

  getOrCreatePlayerLife(playerId: string): PlayerLifeState | null {
    const player = this.getPlayerById(playerId);
    if (!player) return null;

    const row = this.db.prepare('SELECT * FROM player_life WHERE player_id = ?').get(playerId) as any;
    const photosCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM player_photos WHERE player_id = ?').get(playerId) as any)?.c ?? 0
    );

    if (!row) {
      const starter = createStarterLifeState(
        player.playerId,
        player.displayName,
        player.avatarVariant,
        player.avatarTint
      );
      this.db
        .prepare(
          `INSERT INTO player_life (
            player_id, height_scale, avatar_meta_json, interests_json, coins, skills_json,
            buffs_json, inventory_json, transactions_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          player.playerId,
          starter.avatar.heightScale,
          JSON.stringify({
            bottomTint: starter.avatar.bottomTint,
            skinTone: starter.avatar.skinTone,
            hairColor: starter.avatar.hairColor,
            browStyle: starter.avatar.browStyle,
          }),
          JSON.stringify(starter.interests),
          starter.coins,
          JSON.stringify(starter.skills),
          JSON.stringify(starter.buffs),
          JSON.stringify(starter.inventory),
          JSON.stringify(starter.transactions),
          starter.updatedAt
        );
      return { ...starter, photosCount };
    }

    const fallback = createStarterLifeState(
      player.playerId,
      player.displayName,
      player.avatarVariant,
      player.avatarTint
    );
    const safeParse = <T>(raw: unknown, fb: T): T => {
      try {
        return typeof raw === 'string' && raw ? (JSON.parse(raw) as T) : fb;
      } catch {
        return fb;
      }
    };

    const parsedMeta = safeParse<Record<string, unknown>>(row.avatar_meta_json, {});
    const parsedSkills = safeParse(row.skills_json, fallback.skills);
    const skills = {
      exploration: {
        xp: Number(parsedSkills?.exploration?.xp ?? 0),
        level: xpToSkillLevel(Number(parsedSkills?.exploration?.xp ?? 0)),
      },
      photography: {
        xp: Number(parsedSkills?.photography?.xp ?? 0),
        level: xpToSkillLevel(Number(parsedSkills?.photography?.xp ?? 0)),
      },
      cycling: {
        xp: Number(parsedSkills?.cycling?.xp ?? 0),
        level: xpToSkillLevel(Number(parsedSkills?.cycling?.xp ?? 0)),
      },
    };

    const nowMs = Date.now();
    const buffs = safeParse(row.buffs_json, fallback.buffs).filter(
      (b) => b && typeof b.expiresAt === 'string' && Date.parse(b.expiresAt) > nowMs
    );

    return {
      playerId: player.playerId,
      displayName: player.displayName,
      avatar: {
        variant: isValidAvatarVariant(player.avatarVariant) ? player.avatarVariant : 'man_casual',
        tint: isValidHexTint(player.avatarTint) ? player.avatarTint : AVATAR_TINTS[0],
        bottomTint: isValidHexTint(parsedMeta.bottomTint)
          ? parsedMeta.bottomTint
          : AVATAR_BOTTOM_PALETTE[0].hex,
        skinTone: isValidHexTint(parsedMeta.skinTone)
          ? parsedMeta.skinTone
          : AVATAR_SKIN_PALETTE[1].hex,
        hairColor: isValidHexTint(parsedMeta.hairColor)
          ? parsedMeta.hairColor
          : AVATAR_HAIR_PALETTE[1].hex,
        hairStyle: isHaircut(parsedMeta.hairStyle) ? parsedMeta.hairStyle : 'default',
        browStyle: isValidBrowStyle(parsedMeta.browStyle) ? parsedMeta.browStyle : 'natural',
        heightScale: clampHeightScale(Number(row.height_scale ?? 1)),
      },
      interests: sanitizeInterests(safeParse(row.interests_json, fallback.interests)),
      quests:this.db.prepare('SELECT id,step,claimed FROM player_quests WHERE player_id=?').all(playerId)
        .map(row=>({id:String(row.id),step:Number(row.step),claimed:!!row.claimed})),
      home:this.readHome(playerId),
      visits:this.db.prepare('SELECT place_id AS id, discovered_at AS discoveredAt, stamped_at AS stampedAt FROM player_visits WHERE player_id=? ORDER BY discovered_at').all(playerId) as unknown as Visit[],
      coins: Math.max(0, Math.floor(Number(row.coins ?? fallback.coins))),
      skills,
      buffs,
      inventory: withUmbrella(safeParse(row.inventory_json, fallback.inventory)),
      transactions: safeParse(row.transactions_json, fallback.transactions).slice(0, 30),
      photosCount,
      updatedAt: String(row.updated_at || player.updatedAt),
    };
  }

  updatePlayerLifeProfile(
    playerId: string,
    patch: UpdateLifeProfileInput
  ): { player: PlayerProfile; life: PlayerLifeState } | null {
    const curLife = this.getOrCreatePlayerLife(playerId);
    if (!curLife) return null;

    const updatedPlayer = this.updatePlayer(playerId, {
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.avatarVariant !== undefined && isValidAvatarVariant(patch.avatarVariant)
        ? { avatarVariant: patch.avatarVariant }
        : {}),
      ...(patch.avatarTint !== undefined && isValidHexTint(patch.avatarTint)
        ? { avatarTint: patch.avatarTint }
        : {}),
    });
    if (!updatedPlayer) return null;

    const nextHeight =
      patch.heightScale !== undefined ? clampHeightScale(patch.heightScale) : curLife.avatar.heightScale;
    const nextInterests =
      patch.interests !== undefined ? sanitizeInterests(patch.interests) : curLife.interests;
    const nextMeta = {
      bottomTint: isValidHexTint(patch.bottomTint) ? patch.bottomTint : curLife.avatar.bottomTint,
      skinTone: isValidHexTint(patch.skinTone) ? patch.skinTone : curLife.avatar.skinTone,
      hairColor: isValidHexTint(patch.hairColor) ? patch.hairColor : curLife.avatar.hairColor,
      hairStyle: isHaircut(patch.hairStyle) ? patch.hairStyle : curLife.avatar.hairStyle,
      browStyle: isValidBrowStyle(patch.browStyle) ? patch.browStyle : curLife.avatar.browStyle,
    };
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE player_life
         SET height_scale = ?, avatar_meta_json = ?, interests_json = ?, updated_at = ?
         WHERE player_id = ?`
      )
      .run(nextHeight, JSON.stringify(nextMeta), JSON.stringify(nextInterests), now, playerId);

    const life = this.getOrCreatePlayerLife(playerId)!;
    return { player: updatedPlayer, life };
  }

  readHome(id:string):Home|undefined{
    const row=this.db.prepare('SELECT * FROM homes WHERE player_id=?').get(id);
    if(row)return {unit:String(row.unit),items:JSON.parse(String(row.items)),revision:Number(row.revision)};
  }
  claimHome(id:string,unit:string){
    if(!residences.some(r=>r.id===unit))return;
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const life=this.getOrCreatePlayerLife(id);
      if(!life||life.home||!life.inventory.some(i=>i.id==='starter_home_voucher'&&i.quantity>0)){
        this.db.exec('ROLLBACK');return;
      }
      const home=starterHome(unit);
      this.db.prepare('INSERT INTO homes VALUES(?,?,?,?)').run(id,unit,JSON.stringify(home.items),home.revision);
      this.db.prepare('UPDATE player_life SET inventory_json=?,updated_at=? WHERE player_id=?').run(
        JSON.stringify(life.inventory.filter(i=>i.id!=='starter_home_voucher')),new Date().toISOString(),id);
      this.db.exec('COMMIT');return home;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  furnishHome(id:string,revision:number,items:Furniture[]){
    if(!Number.isInteger(revision)||!validLayout(items))return;
    const data=items.map(({kind,x,z,turn})=>({kind,x,z,turn}));
    const result=this.db.prepare('UPDATE homes SET items=?,revision=revision+1 WHERE player_id=? AND revision=?').run(JSON.stringify(data),id,revision);
    if(result.changes===1)return this.readHome(id);
  }

  private atQuestStep(state:QuestProgress,position:{regionId:string;lon:number;lat:number}){
    const goal=quests.find(q=>q.id===state.id)?.steps[state.step];
    if(!goal||goal.place.region!==position.regionId)return;
    const origin=getRegionById(position.regionId).origin,rad=Math.PI/180;
    const k=40075016.686/(2*Math.PI)*Math.cos(origin.lat*rad);
    const x=(position.lon-origin.lon)*rad*k;
    const z=(Math.asinh(Math.tan(origin.lat*rad))-Math.asinh(Math.tan(position.lat*rad)))*k;
    return questHere(goal,position.regionId,x,z)?goal:undefined;
  }

  quest(playerId:string,msg:QuestCommand,position:{regionId:string;lon:number;lat:number},riding:boolean):QuestReply{
    const q=quests.find(v=>v.id===msg?.id);
    if(!q)return {message:'没有这项委托'};
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const life=this.getOrCreatePlayerLife(playerId);
      if(!life)throw Error('Missing player');
      const state=life.quests?.find(v=>v.id===q.id);
      let message='进度已变化，请查看委托';
      if(state?.claimed)message='这项委托已结算';
      else if(msg.kind==='accept'){
        if(life.quests?.some(v=>!v.claimed))message='请先完成或放弃当前委托';
        else if(position.regionId!==q.steps[0].place.region)message='请先前往委托所在地区';
        else{
          this.db.prepare('INSERT INTO player_quests(player_id,id) VALUES(?,?)').run(playerId,q.id);
          message='已接取 · '+q.title;
        }
      }else if(state&&msg.step===state.step){
        const ready=state.step===q.steps.length;
        if(msg.kind==='cancel'&&!ready){
          this.db.prepare('DELETE FROM player_quests WHERE player_id=? AND id=?').run(playerId,q.id);
          message='已放弃委托';
        }else if(msg.kind==='advance'&&!ready){
          const goal=this.atQuestStep(state,position);
          if(!goal)message='请靠近目标地点';
          else if(goal.kind==='photo')message='请用手机相机现场留影';
          else if(goal.kind==='ride'&&!riding)message='请骑上自行车再交付';
          else if(goal.kind==='quiz'&&(!goal.question||msg.choice!==goal.question.correct)){
            message=msg.choice===undefined?'请在手机委托中答题':`再试一次 · ${goal.question?.hint}`;
          }
          else if(goal.kind==='letter'&&msg.choice!==0&&msg.choice!==1)message='请在手机委托中选择手稿结局';
          else{
            this.db.prepare('UPDATE player_quests SET step=step+1 WHERE player_id=? AND id=?').run(playerId,q.id);
            const next=q.steps[state.step+1];
            message=next?'下一站 · '+next.place.name:'委托完成 · 打开手机领取报酬';
            if(goal.kind==='quiz')message=next?.kind==='quiz'?'答对了，继续下一题':'三题答对了 · 去大礼堂留影';
            if(goal.kind==='letter'){
              const item=letterReward(msg.choice!);
              this.db.prepare('UPDATE player_life SET inventory_json=?,updated_at=? WHERE player_id=?')
                .run(JSON.stringify([...life.inventory,item]),new Date().toISOString(),playerId);
              message=`${item.name}已放入背包 · 可领取报酬`;
            }
          }
        }else if(msg.kind==='claim'&&ready){
          const skill=life.skills[q.skill];skill.xp+=q.xp;skill.level=xpToSkillLevel(skill.xp);
          const now=new Date().toISOString();
          const tx={id:'quest_'+q.id,amount:q.reward,reason:'委托 · '+q.title,createdAt:now};
          this.db.prepare('UPDATE player_quests SET claimed=1 WHERE player_id=? AND id=?').run(playerId,q.id);
          this.db.prepare('UPDATE player_life SET coins=coins+?,skills_json=?,transactions_json=?,updated_at=? WHERE player_id=?')
            .run(q.reward,JSON.stringify(life.skills),JSON.stringify([tx,...life.transactions].slice(0,30)),now,playerId);
          message='已结算 · 生活币 +'+q.reward+'　经验 +'+q.xp;
        }
      }
      const updated=this.getOrCreatePlayerLife(playerId)!;
      this.db.exec('COMMIT');return {life:updated,message};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }

  visitPlace(playerId:string,id:string,stamp:boolean):VisitResult {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now=new Date().toISOString();
      const life=this.getOrCreatePlayerLife(playerId);
      if(!life)throw Error('Missing player');
      const existing=life.visits?.find(v=>v.id===id);
      const visit=existing??{id,discoveredAt:now,stampedAt:null};
      if(!existing)this.db.prepare('INSERT INTO player_visits(player_id,place_id,discovered_at) VALUES(?,?,?)').run(playerId,id,now);
      const awarded=stamp&&!visit.stampedAt;
      const skill=life.skills.exploration;
      if(awarded){
        visit.stampedAt=now;
        skill.xp+=stampXP;skill.level=xpToSkillLevel(skill.xp);
        this.db.prepare('UPDATE player_visits SET stamped_at=? WHERE player_id=? AND place_id=?').run(now,playerId,id);
        this.db.prepare('UPDATE player_life SET skills_json=?,updated_at=? WHERE player_id=?').run(JSON.stringify(life.skills),now,playerId);
      }
      this.db.exec('COMMIT');
      return {playerId,id,visit,awarded,xp:skill.xp};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }

  checkoutMart(playerId:string,order:string,ids:unknown):Receipt {
    const life=this.getOrCreatePlayerLife(playerId);
    if(!life)return {order,error:'无法读取存档'};
    if(this.db.prepare('SELECT 1 FROM mart_orders WHERE player_id=? AND order_id=?').get(playerId,order)){
      return {order,error:'',life};
    }
    const receipt=buyGroceries(life,order,ids);
    const next=receipt.life;
    if(!next)return receipt;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO mart_orders(player_id,order_id) VALUES(?,?)').run(playerId,order);
      const result=this.db.prepare('UPDATE player_life SET coins=?,inventory_json=?,transactions_json=?,updated_at=? WHERE player_id=? AND coins=?')
        .run(next.coins,JSON.stringify(next.inventory),JSON.stringify(next.transactions),next.updatedAt,playerId,life.coins);
      if(result.changes!==1)throw Error('Balance changed');
      this.db.exec('COMMIT');
      return receipt;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }

  useFood(playerId:string,itemId:string){
    const life=this.getOrCreatePlayerLife(playerId);
    if(!life)return null;
    const next=consume(life.inventory,life.buffs,itemId);
    if(!next)return null;
    this.db.prepare('UPDATE player_life SET inventory_json=?,buffs_json=?,updated_at=? WHERE player_id=?')
      .run(JSON.stringify(next.inventory),JSON.stringify(next.buffs),new Date().toISOString(),playerId);
    return this.getOrCreatePlayerLife(playerId);
  }

  toggleInventoryEquip(playerId: string, itemId: string): PlayerLifeState | null {
    const curLife = this.getOrCreatePlayerLife(playerId);
    if (!curLife) return null;
    const idx = curLife.inventory.findIndex((i) => i.id === itemId);
    if (idx < 0 || curLife.inventory[idx].category==='consumable') return null;
    const nextInv = curLife.inventory.map((item, i) =>
      i === idx ? { ...item, equipped: !item.equipped } : item
    );
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE player_life SET inventory_json = ?, updated_at = ? WHERE player_id = ?`)
      .run(JSON.stringify(nextInv), now, playerId);
    return this.getOrCreatePlayerLife(playerId);
  }

  listPlayerPhotos(playerId: string, limit = MAX_PLAYER_PHOTOS): PlayerPhotoRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM player_photos
         WHERE player_id = ?
         ORDER BY taken_at DESC
         LIMIT ?`
      )
      .all(playerId, Math.max(1, Math.min(MAX_PLAYER_PHOTOS, limit)));
    return rows.map((r: any) => ({
      photoId: String(r.photo_id),
      playerId: String(r.player_id),
      title: String(r.title),
      regionId: String(r.region_id),
      cityName: String(r.city_name),
      districtName: String(r.district_name),
      lon: Number(r.lon),
      lat: Number(r.lat),
      dataUrl: String(r.data_url),
      takenAt: String(r.taken_at),
    }));
  }

  createPlayerPhoto(
    playerId: string,
    input: CreatePhotoInput,
    position?:{regionId:string;lon:number;lat:number}|null
  ): { photo: PlayerPhotoRecord; life: PlayerLifeState } | null {
    const curLife = this.getOrCreatePlayerLife(playerId);
    if (!curLife) return null;

    if (
      typeof input.dataUrl !== 'string' ||
      !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(input.dataUrl) ||
      input.dataUrl.length > 750_000
    ) {
      throw new Error('INVALID_PHOTO_DATA');
    }

    const photoId = randomId('ph', 8);
    const now = new Date().toISOString();
    const cityName = (input.cityName || '世界某处').trim().slice(0, 40) || '世界某处';
    const districtName = (input.districtName || '').trim().slice(0, 40);
    const title =
      (input.title || '').trim().slice(0, 40) ||
      (districtName ? `${cityName} · ${districtName}` : cityName);
    const regionId = (input.regionId || 'global-whitebox').trim().slice(0, 40);
    const lon = Number.isFinite(input.lon) ? input.lon : 0;
    const lat = Number.isFinite(input.lat) ? input.lat : 0;

    this.db
      .prepare(
        `INSERT INTO player_photos (
          photo_id, player_id, title, region_id, city_name, district_name, lon, lat, data_url, taken_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(photoId, playerId, title, regionId, cityName, districtName, lon, lat, input.dataUrl, now);

    // Keep latest MAX_PLAYER_PHOTOS entries per player
    this.db
      .prepare(
        `DELETE FROM player_photos
         WHERE player_id = ?
           AND photo_id NOT IN (
             SELECT photo_id FROM player_photos
             WHERE player_id = ?
             ORDER BY taken_at DESC
             LIMIT ?
           )`
      )
      .run(playerId, playerId, MAX_PLAYER_PHOTOS);

    const nextPhotoXp = curLife.skills.photography.xp + PHOTO_REWARD_XP + (activeBuff(curLife.buffs,'mood')?2:0);
    const nextSkills = {
      ...curLife.skills,
      photography: {
        xp: nextPhotoXp,
        level: xpToSkillLevel(nextPhotoXp),
      },
    };
    const nextCoins = curLife.coins + PHOTO_REWARD_COINS;
    const nextTx = [
      {
        id: randomId('tx', 6),
        amount: PHOTO_REWARD_COINS,
        reason: `街景留影 · ${title}`,
        createdAt: now,
      },
      ...curLife.transactions,
    ].slice(0, 30);

    this.db
      .prepare(
        `UPDATE player_life
         SET coins = ?, skills_json = ?, transactions_json = ?, updated_at = ?
         WHERE player_id = ?`
      )
      .run(nextCoins, JSON.stringify(nextSkills), JSON.stringify(nextTx), now, playerId);

    const active=curLife.quests?.find(v=>!v.claimed);
    if(active&&position&&position.regionId===regionId&&this.atQuestStep(active,position)?.kind==='photo'){
      this.db.prepare('UPDATE player_quests SET step=step+1 WHERE player_id=? AND id=? AND step=? AND claimed=0')
        .run(playerId,active.id,active.step);
    }
    const photo: PlayerPhotoRecord = {
      photoId,
      playerId,
      title,
      regionId,
      cityName,
      districtName,
      lon,
      lat,
      takenAt: now,
      dataUrl: input.dataUrl,
    };
    const life = this.getOrCreatePlayerLife(playerId)!;
    return { photo, life };
  }

  deletePlayerPhoto(playerId: string, photoId: string): { deleted: boolean; life: PlayerLifeState | null } {
    const res = this.db
      .prepare('DELETE FROM player_photos WHERE player_id = ? AND photo_id = ?')
      .run(playerId, photoId);
    const life = this.getOrCreatePlayerLife(playerId);
    return { deleted: Number(res.changes ?? 0) > 0, life };
  }

  private rowToNpcRelationship(row: any): NpcRelationshipRecord {
    let notableMemories: string[] = [];
    try {
      const parsed = JSON.parse(String(row.notable_memories_json || '[]'));
      if (Array.isArray(parsed)) notableMemories = parsed.map((v) => String(v));
    } catch {
      notableMemories = [];
    }
    return {
      playerId: String(row.player_id),
      residentId: String(row.resident_id),
      familiarity: Number(row.familiarity ?? 0),
      affection: Number(row.affection ?? 50),
      trust: Number(row.trust ?? 40),
      impressionSummary: String(row.impression_summary ?? ''),
      notableMemories,
      lastSpokenAt: Number(row.last_spoken_at ?? 0),
      lastUtteranceHash: String(row.last_utterance_hash ?? ''),
      updatedAt: Number(row.updated_at ?? 0),
    };
  }

  private rowToNpcCommitment(row: any): NpcCommitmentRecord {
    return {
      id: String(row.id),
      residentId: String(row.resident_id),
      playerId: String(row.player_id),
      title: String(row.title),
      regionId: String(row.region_id),
      placeLabel: String(row.place_label),
      x: Number(row.x),
      z: Number(row.z),
      slotKey: String(row.slot_key),
      scheduledFor: Number(row.scheduled_for),
      deadlineAt: Number(row.deadline_at),
      status: String(row.status) as NpcCommitmentRecord['status'],
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  private saveNpcRelationship(rel: NpcRelationshipRecord) {
    this.db
      .prepare(
        `INSERT INTO npc_relationships (
          player_id, resident_id, familiarity, affection, trust,
          impression_summary, notable_memories_json, last_spoken_at, last_utterance_hash, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(player_id, resident_id) DO UPDATE SET
          familiarity = excluded.familiarity,
          affection = excluded.affection,
          trust = excluded.trust,
          impression_summary = excluded.impression_summary,
          notable_memories_json = excluded.notable_memories_json,
          last_spoken_at = excluded.last_spoken_at,
          last_utterance_hash = excluded.last_utterance_hash,
          updated_at = excluded.updated_at`
      )
      .run(
        rel.playerId,
        rel.residentId,
        rel.familiarity,
        rel.affection,
        rel.trust,
        rel.impressionSummary,
        JSON.stringify(rel.notableMemories),
        rel.lastSpokenAt,
        rel.lastUtteranceHash,
        rel.updatedAt
      );
  }

  private settleOverdueCommitmentsInDb(residentId: string, nowMs: number): NpcCommitmentRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM npc_commitments WHERE resident_id = ? AND status = 'pending' AND deadline_at < ?`
      )
      .all(residentId, nowMs) as any[];
    if (rows.length === 0) return [];
    const settled: NpcCommitmentRecord[] = [];
    const stmt = this.db.prepare(
      `UPDATE npc_commitments SET status = 'missed', updated_at = ? WHERE id = ?`
    );
    for (const r of rows) {
      stmt.run(nowMs, r.id);
      settled.push(this.rowToNpcCommitment({ ...r, status: 'missed', updated_at: nowMs }));
    }
    return settled;
  }

  getNpcResidentsForPlayer(playerId: string, regionId: string, nowMs = Date.now()) {
    const residents = getResidentsByRegion(regionId);
    const publicEvents = getPublicEventsByRegion(regionId);
    return {
      regionId,
      nowMs,
      publicEvents,
      residents: residents.map((profile) => {
        this.settleOverdueCommitmentsInDb(profile.id, nowMs);
        const relRow = this.db
          .prepare(`SELECT * FROM npc_relationships WHERE player_id = ? AND resident_id = ?`)
          .get(playerId, profile.id);
        const rel = relRow
          ? this.rowToNpcRelationship(relRow)
          : createDefaultRelationship(playerId, profile.id, nowMs);
        const ownCommitRows = this.db
          .prepare(
            `SELECT * FROM npc_commitments WHERE player_id = ? AND resident_id = ? ORDER BY created_at DESC LIMIT 6`
          )
          .all(playerId, profile.id) as any[];
        const ownCommitments = ownCommitRows.map((r) => this.rowToNpcCommitment(r));
        const busyRows = this.db
          .prepare(
            `SELECT slot_key FROM npc_commitments WHERE resident_id = ? AND status = 'pending'`
          )
          .all(profile.id) as any[];
        const busySlotKeys = busyRows.map((r) => String(r.slot_key));
        const runtime = evaluateResidentState(profile, nowMs);
        return {
          profile,
          runtime,
          relationLabel: relationshipQualitativeLabel(rel),
          impressionSummary: rel.impressionSummary,
          notableMemories: rel.notableMemories,
          ownCommitments,
          busySlotKeys,
        };
      }),
    };
  }

  interactWithNpc(playerId: string, req: NpcInteractRequest): NpcInteractResponse {
    const resident = getResidentById(req.residentId);
    if (!resident) {
      throw new Error('未找到该居民');
    }
    const nowMs = typeof req.nowMs === 'number' && Number.isFinite(req.nowMs) ? req.nowMs : Date.now();
    // Settle overdue commitments across all players first so expired slots free up cleanly
    this.settleOverdueCommitmentsInDb(resident.id, nowMs);

    const relRow = this.db
      .prepare(`SELECT * FROM npc_relationships WHERE player_id = ? AND resident_id = ?`)
      .get(playerId, resident.id);
    const existingRel = relRow
      ? this.rowToNpcRelationship(relRow)
      : createDefaultRelationship(playerId, resident.id, nowMs);

    const ownCommitRows = this.db
      .prepare(
        `SELECT * FROM npc_commitments WHERE player_id = ? AND resident_id = ? ORDER BY created_at DESC LIMIT 10`
      )
      .all(playerId, resident.id) as any[];
    const ownCommitments = ownCommitRows.map((r) => this.rowToNpcCommitment(r));

    const busyRows = this.db
      .prepare(
        `SELECT slot_key FROM npc_commitments WHERE resident_id = ? AND status = 'pending'`
      )
      .all(resident.id) as any[];
    const allOccupiedSlotKeys = busyRows.map((r) => String(r.slot_key));

    const result = arbitrateNpcInteraction({
      resident,
      state: evaluateResidentState(resident, nowMs),
      relationship: existingRel,
      playerCommitments: ownCommitments,
      allOccupiedSlotKeys,
      request: { ...req, nowMs },
      nowMs,
    });

    // Persist newly created commitment with unique partial index enforcement
    if (result.createdCommitment) {
      const c = result.createdCommitment;
      try {
        this.db
          .prepare(
            `INSERT INTO npc_commitments (
              id, resident_id, player_id, title, region_id, place_label,
              x, z, slot_key, scheduled_for, deadline_at, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            c.id,
            c.residentId,
            c.playerId,
            c.title,
            c.regionId,
            c.placeLabel,
            c.x,
            c.z,
            c.slotKey,
            c.scheduledFor,
            c.deadlineAt,
            c.status,
            c.createdAt,
            c.updatedAt
          );
      } catch {
        // Concurrent exclusive slot conflict caught at DB index level
        return {
          ...result.response,
          accepted: false,
          refused: true,
          refuseReason: 'slot_taken',
          authoritativeOutcome: 'slot_taken',
          commitment: undefined,
          reply: `真不巧，这个时段我刚刚已经答应了别的安排，没法再约，要不换个时间？`,
        };
      }
    }

    if (result.updatedCommitment) {
      const u = result.updatedCommitment;
      this.db
        .prepare(`UPDATE npc_commitments SET status = ?, updated_at = ? WHERE id = ? AND player_id = ?`)
        .run(u.status, u.updatedAt, u.id, playerId);
    }

    // Persist settled overdue commitments if any
    if (result.response.settledCommitments?.length) {
      const stmt = this.db.prepare(
        `UPDATE npc_commitments SET status = 'missed', updated_at = ? WHERE id = ? AND player_id = ?`
      );
      for (const m of result.response.settledCommitments) {
        stmt.run(nowMs, m.id, playerId);
      }
    }

    this.saveNpcRelationship(result.nextRelationship);
    return result.response;
  }

  getStats() {
    const players = (this.db.prepare('SELECT COUNT(*) AS c FROM players').get() as any)?.c ?? 0;
    const invites = (this.db.prepare('SELECT COUNT(*) AS c FROM invites').get() as any)?.c ?? 0;
    return { totalPlayers: Number(players), totalInvites: Number(invites), dbPath: this.dbPath };
  }
}
