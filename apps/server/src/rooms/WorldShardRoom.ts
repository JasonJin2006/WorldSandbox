import { Room, Client, ServerError } from 'colyseus';
import { Schema, MapSchema, type } from '@colyseus/schema';
import {
  places, discoveryRadius, getRegionById, DEFAULT_WORLD, BIKE_REACH, campusFleet, CN_BJ_TSINGHUA_REGION,
  GLOBAL_REGION_ID, stops, boardingRadius, nearestStop,
  clampLat,
  atTill, martLocal, canTakeTea, HK_MONGKOK_REGION, wgs84ToLocal,
  haversineMeters,
  isKnownRegionId,
  isValidAvatarVariant,
  isValidHexTint,
  normalizeLon,
  offsetGeoMeters,
  isHaircut, type Haircut, type EyebrowStyleId, type PlayerAvatarConfig,
  type AvatarPose,
  type ControllerKind,
  type PlayerProfile,
} from '@worldsandbox/world-schema';
import { SERVER_CONFIG } from '../config.js';
import type { PersistenceDB } from '../db.js';
import { Activities } from './activities.js';
import { Homes } from './homes.js';
import { SocialActions } from './social.js';
import { SpatialGrid } from '../spatial.js';

export class WorldPlayerState extends Schema {
  @type('string') playerId = '';
  @type('string') sessionId = '';
  @type('string') displayName = '旅人';
  @type('string') controllerKind: ControllerKind = 'human';
  @type('string') regionId = 'nl-amsterdam';
  // Auto-number may pack coordinates as float32, shifting remote feet on slopes.
  @type('float64') lon = 0;
  @type('float64') lat = 0;
  @type('number') alt = 0;
  @type('number') yaw = 0;
  @type('string') pose: AvatarPose = 'idle';
  @type('string') avatarVariant = 'man_casual';
  @type('string') avatarTint = '#3b658f';
  @type('string') cellId = '';
  @type('boolean') connected = true;
  @type('string') chatText = '';
  @type('number') chatUpdatedAt = 0;
  @type('boolean') tea = false;
  @type('boolean') umbrella = false;
  @type('boolean') indoors = false;
  @type('number') practiceUntil=0;
  @type('boolean') guarding=false;
  @type('number') pushAt=0;
  @type('number') recoilAt=0;
  @type('string') gesture='';
  @type('number') gestureAt=0;
  @type('number') gestureEnd=0;
  @type('string') bottomTint = '';
  @type('string') skinTone = '';
  @type('string') hairColor = '';
  @type('string') hairStyle: Haircut = 'default';
  @type('string') browStyle: EyebrowStyleId = 'natural';
  @type('number') heightScale = 1;

  applyAvatar(av: PlayerAvatarConfig) {
    this.avatarVariant = av.variant;
    this.avatarTint = av.tint;
    this.bottomTint = av.bottomTint;
    this.skinTone = av.skinTone;
    this.hairColor = av.hairColor;
    this.hairStyle = isHaircut(av.hairStyle) ? av.hairStyle : 'default';
    this.browStyle = av.browStyle;
    this.heightScale = av.heightScale;
  }
}

class SharedBike extends Schema {
  @type('string') id='';
  @type('number') x=0;
  @type('number') z=0;
  @type('number') yaw=0;
  @type('string') rider='';
}

function campusPosition(p:WorldPlayerState){
  const origin=CN_BJ_TSINGHUA_REGION.origin,rad=Math.PI/180;
  const scale=40075016.686/(2*Math.PI)*Math.cos(origin.lat*rad);
  return {x:(p.lon-origin.lon)*rad*scale,z:(Math.asinh(Math.tan(origin.lat*rad))-Math.asinh(Math.tan(p.lat*rad)))*scale};
}
export class WorldShardState extends Schema {
  @type('string') worldId = DEFAULT_WORLD.worldId;
  @type('string') shardId = '';
  @type('number') serverClockMs = 0;
  @type('number') activeCount = 0;
  @type({ map: WorldPlayerState }) players = new MapSchema<WorldPlayerState>();
  @type({ map: SharedBike }) bikes = new MapSchema<SharedBike>();
}

export interface WorldJoinOptions {
  worldId?: string;
  token?: string;
  inviteCode?: string;
  displayName?: string;
  regionId?: string;
  lon?: number;
  lat?: number;
  alt?: number;
  yaw?: number;
  overridePosition?: boolean;
}

export interface WorldMoveMessage {
  lon: number;
  lat: number;
  alt?: number;
  yaw?: number;
  pose?: AvatarPose;
  regionId?: string;
}

export interface WorldTravelMessage {
  lon: number;
  lat: number;
  alt?: number;
  yaw?: number;
  regionId?: string;
}

interface AuthContext {
  player: PlayerProfile;
}

interface PlayerMeta {
  lastMoveAt: number;
  lastChatAt: number;
  lastPersistAt: number;
  dirty: boolean;
  partyCode: string;
}

type ChatChannel = 'nearby' | 'world' | 'party';

const VALID_POSES = new Set<AvatarPose>(['idle', 'walk', 'run', 'wave', 'crouch', 'crouch_walk', 'jump']);
const MAX_CHAT_LEN = 120;

let sharedDb: PersistenceDB | null = null;
const activeShards = new Map<string, WorldShardRoom>();

export const shardMetrics = {
  totalJoins: 0,
  totalLeaves: 0,
  totalReconnects: 0,
  totalDuplicateKicks: 0,
  moveMessages: 0,
  rejectedMoves: 0,
  chatMessages: 0,
  travelMessages: 0,
};

export function setRoomPersistenceDb(db: PersistenceDB) {
  sharedDb = db;
}

export function getActiveShards(): WorldShardRoom[] {
  return Array.from(activeShards.values());
}

export function findOnlinePlayerAcrossShards(playerId: string): {
  shardId: string;
  worldId: string;
  regionId: string;
  lon: number;
  lat: number;
  alt: number;
} | null {
  for (const room of activeShards.values()) {
    const p = room.state.players.get(playerId);
    if (p && p.connected && !p.indoors) {
      return {
        shardId: room.roomId,
        worldId: room.state.worldId,
        regionId: p.regionId,
        lon: p.lon,
        lat: p.lat,
        alt: p.alt,
      };
    }
  }
  return null;
}

/**
 * Unified continuous-Earth real-time shard room (Phase 1 Multiplayer).
 * One room covers the entire globe for a worldId so walking across curated
 * boundaries (Amsterdam / Mong Kok / Tsinghua <-> Global Whitebox) never
 * breaks room membership or creates coordinate offsets.
 */
export class WorldShardRoom extends Room<WorldShardState> {
  maxClients = SERVER_CONFIG.maxShardClients;
  private spatial = new SpatialGrid(SERVER_CONFIG.cellSizeM);
  private sessionToPlayerId = new Map<string, string>();
  private activities=new Activities(id=>this.state.players.get(id),
    id=>Array.from(this.state.bikes.values()).some(b=>b.rider===id),
    (id,event)=>this.playerToClient.get(id)?.send('activityEvent',event));
  private homes=new Homes(id=>this.state.players.get(id),(id,event)=>this.playerToClient.get(id)?.send('homeEvent',event));
  private social=new SocialActions(id=>this.state.players.get(id),
    id=>Array.from(this.state.bikes.values()).some(b=>b.rider===id),
    (id,notice)=>this.playerToClient.get(id)?.send('socialNotice',notice));
  private playerToClient = new Map<string, Client>();
  private playerMeta = new Map<string, PlayerMeta>();
  private replacedSessions = new Set<string>();
  private inviteRingSeq = 0;

  onCreate(options: WorldJoinOptions) {
    this.maxClients = SERVER_CONFIG.maxShardClients;
    this.patchRate = SERVER_CONFIG.patchRateMs;
    this.setState(new WorldShardState());
    this.clock.setInterval(()=>this.activities.tick(),200);
    this.onMessage('activity',(client,msg)=>{
      const id=this.sessionToPlayerId.get(client.sessionId),p=id&&this.state.players.get(id);
      if(p&&p.sessionId===client.sessionId)this.activities.handle(p,msg);
    });
    this.onMessage('home',(client,msg)=>{
      const id=this.sessionToPlayerId.get(client.sessionId),p=id&&this.state.players.get(id);
      if(!p||!id||!sharedDb||p.sessionId!==client.sessionId)return;
      try{
        if(msg?.kind==='enter'||msg?.kind==='reply'&&msg.accept===true){
          if(Array.from(this.state.bikes.values()).some(b=>b.rider===id)){
            client.send('homeEvent',{kind:'notice',message:'请先下车'});return;
          }
          if(this.activities.locked(id)){client.send('homeEvent',{kind:'notice',message:'请先退出活动'});return;}
          this.social.leave(p);
        }
        this.homes.handle(sharedDb,p,msg);
        if(p.indoors)this.activities.leave(id);
      }catch{client.send('homeEvent',{kind:'notice',message:'家园操作失败，请重试'});}
    });
    this.onMessage('social',(client,msg)=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id&&this.state.players.get(id);
      if(p&&!p.indoors&&p.sessionId===client.sessionId)this.social.handle(p,msg);
    });
    for(const seed of campusFleet())this.state.bikes.set(seed.id,Object.assign(new SharedBike(),seed));
    this.onMessage('campusBike',(client,msg:{id:string;mount:boolean})=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id && this.state.players.get(id);
      if(!p||p.indoors||p.sessionId!==client.sessionId||p.regionId!==CN_BJ_TSINGHUA_REGION.regionId||typeof msg?.id!=='string')return;
      const bike=this.state.bikes.get(msg.id);
      if(!bike)return;
      if(msg.mount===false){
        if(bike.rider===id){
          if(this.activities.racing(p.playerId))this.activities.leave(p.playerId);
          this.parkBike(p);
        }
        return;
      }
      const {x,z}=campusPosition(p);
      if(msg.mount!==true||bike.rider||Math.hypot(bike.x-x,bike.z-z)>BIKE_REACH+.2)return;
      for(const other of this.state.bikes.values())if(other.rider===id)return;
      this.social.leave(p);
      bike.rider=p.playerId;
    });
    this.state.worldId = options.worldId || DEFAULT_WORLD.worldId;
    this.state.shardId = this.roomId;
    this.state.serverClockMs = Date.now();

    activeShards.set(this.roomId, this);
    this.updateMetadata();

    this.setSimulationInterval(() => {
      this.state.serverClockMs = Date.now();
      this.social.tick(this.state.players.values());
      this.flushDirtyPlayers(false);
    }, 2000);

    this.onMessage('move', (client, msg: WorldMoveMessage) => {
      this.handleMove(client, msg);
    });

    this.onMessage('travel',(client,msg:{stopId?:string})=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id&&this.state.players.get(id);
      if(!p||p.sessionId!==client.sessionId)return;
      const reject=(error:string)=>client.send('transitResult',{error});
      const from=nearestStop(p,p.regionId),to=stops.find(s=>s.id===msg?.stopId);
      if(this.activities.locked(p.playerId))return reject('活动期间不能快旅，请先退出活动');
      if(p.indoors)return reject('请先离开住宅');
      if(!to)return reject('请选择已开放的交通站点');
      if(!from||from.distance>boardingRadius)return reject('请先到最近的交通站点');
      if(to.id===from.stop.id)return reject('你已在本站');
      if(Array.from(this.state.bikes.values()).some(b=>b.rider===id))return reject('请先停车下车');
      this.handleTravel(client,{lon:to.lon,lat:to.lat,alt:0,yaw:Math.PI,regionId:to.region});
      client.send('transitResult',{stopId:to.id});
    });
    // Isolated QA servers may explicitly enable coordinate placement for old fixtures.
    if(process.env.WS_TEST_TRAVEL==='1')this.onMessage('testTravel',(client,msg:WorldTravelMessage)=>this.handleTravel(client,msg));

    this.onMessage('chat', (client, msg: { text?: string; channel?: ChatChannel; cityName?: string }) => {
      this.handleChat(client, msg);
    });

    this.onMessage('party', (client, msg: { code?: string | null }) => {
      this.handleParty(client, msg);
    });

    this.onMessage('rename', (client, msg: { displayName?: string }) => {
      this.handleRename(client, msg);
    });

    this.onMessage('avatar', (client, msg: { avatarVariant?: string; avatarTint?: string }) => {
      this.handleAvatar(client, msg);
    });

    this.onMessage('quest',(client,msg)=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id&&this.state.players.get(id);
      if(!id||!p||p.indoors||p.sessionId!==client.sessionId||!sharedDb)return;
      try{
        const riding=Array.from(this.state.bikes.values()).some(b=>b.rider===id);
        client.send('questResult',sharedDb.quest(id,msg,p,riding));
      }catch{client.send('questResult',{message:'委托未更新，请稍后重试'});}
    });
    this.onMessage('visit',(client,msg:{id:string;stamp:boolean})=>{
      const playerId=this.sessionToPlayerId.get(client.sessionId);
      const p=playerId&&this.state.players.get(playerId);
      const place=places.find(v=>v.id===msg?.id);
      if(!playerId||!p||p.indoors||!place||p.sessionId!==client.sessionId||typeof msg.stamp!=='boolean')return;
      const {id,region}=place;
      const origin=getRegionById(region).origin,rad=Math.PI/180;
      const scale=40075016.686/(2*Math.PI)*Math.cos(origin.lat*rad);
      const x=(p.lon-origin.lon)*rad*scale;
      const z=(Math.asinh(Math.tan(origin.lat*rad))-Math.asinh(Math.tan(p.lat*rad)))*scale;
      if(p.regionId!==region||Math.hypot(x-place.x,z-place.z)>(msg.stamp?place.radius:discoveryRadius(place))+.1){
        client.send('visitResult',{playerId,id,error:'请到达地标附近再打卡'});return;
      }
      try{
        if(!sharedDb)throw Error('Offline');
        client.send('visitResult',sharedDb.visitPlace(playerId,id,msg.stamp));
      }catch{client.send('visitResult',{playerId,id,error:'足迹未保存，请稍后再试'});}
    });
    this.onMessage('mart', (client, msg:{order:string;ids:unknown})=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id && this.state.players.get(id);
      if(!p || p.sessionId!==client.sessionId || p.indoors || typeof msg?.order!=='string' || !/^[a-z0-9-]{12,60}$/i.test(msg.order))return;
      // Match the client's Web Mercator metre scale, not the ellipsoidal movement grid.
      const origin=HK_MONGKOK_REGION.origin,rad=Math.PI/180;
      const scale=40075016.686/(2*Math.PI)*Math.cos(origin.lat*rad);
      const north=(lat:number)=>Math.asinh(Math.tan(lat*rad));
      const {u,v}=martLocal((p.lon-origin.lon)*rad*scale,(north(origin.lat)-north(p.lat))*scale);
      const order=msg.order;
      if(p.regionId!==HK_MONGKOK_REGION.regionId || !atTill(u,v)){
        client.send('martReceipt',{order,error:'请走到收银台前再结账'});return;
      }
      try{
        if(!sharedDb)throw Error('Missing persistence');
        client.send('martReceipt',sharedDb.checkoutMart(p.playerId,order,msg.ids));
      }catch{client.send('martReceipt',{order,error:'结账暂不可用，请稍后再试'});}
    });
    this.onMessage('umbrella',(client,open:boolean)=>{
      const id=this.sessionToPlayerId.get(client.sessionId);
      const p=id&&this.state.players.get(id);
      if(p&&p.sessionId===client.sessionId&&typeof open==='boolean')p.umbrella=open;
    });
    this.onMessage('tea', (client, take: boolean) => {
      const id = this.sessionToPlayerId.get(client.sessionId);
      const p = id && this.state.players.get(id);
      if (!p || p.sessionId !== client.sessionId || p.indoors || typeof take !== 'boolean') return;
      const {x,z} = wgs84ToLocal(p, HK_MONGKOK_REGION.origin);
      if (!take || (p.regionId === HK_MONGKOK_REGION.regionId && canTakeTea(x,z,Date.now()))) p.tea = take;
    });
    this.onMessage('ping', (client, msg: { t?: number }) => {
      client.send('pong', { t: msg?.t ?? 0, serverTime: Date.now() });
    });
  }

  onAuth(_client: Client, options: WorldJoinOptions): AuthContext {
    if (!sharedDb) {
      throw new ServerError(503, 'SERVER_NOT_READY');
    }
    const player = sharedDb.authenticateToken(options?.token);
    if (!player) {
      throw new ServerError(401, 'INVALID_GUEST_TOKEN');
    }
    return { player };
  }

  onJoin(client: Client, options: WorldJoinOptions, auth: AuthContext) {
    const db = sharedDb!;
    const player = auth.player;
    const playerId = player.playerId;

    // Handle duplicate login for the same playerId cleanly
    const existingClient = this.playerToClient.get(playerId);
    if (existingClient && existingClient.sessionId !== client.sessionId) {
      this.replacedSessions.add(existingClient.sessionId);
      shardMetrics.totalDuplicateKicks++;
      try {
        existingClient.send('session_replaced', {
          reason: 'duplicate_login',
          message: '该游客身份已在其他窗口登录，当前连接已断开',
        });
        existingClient.leave(4001, 'duplicate_login');
      } catch {
        // ignore if already closing
      }
    }

    // Determine initial position: invite target > persisted SQLite state
    let lon = player.lon;
    let lat = player.lat;
    let alt = player.alt;
    let yaw = player.yaw;
    let regionId = isKnownRegionId(player.regionId) ? player.regionId : 'nl-amsterdam';
    let invitedBy: string | undefined;

    if (options.inviteCode) {
      const invite = db.getInvite(options.inviteCode);
      if (invite && Date.parse(invite.expiresAt) > Date.now() && invite.worldId === this.state.worldId) {
        const liveCreator = this.state.players.get(invite.creatorPlayerId);
        const baseLon = liveCreator ? liveCreator.lon : invite.lon;
        const baseLat = liveCreator ? liveCreator.lat : invite.lat;
        const baseAlt = liveCreator ? liveCreator.alt : invite.alt;
        regionId = liveCreator ? liveCreator.regionId : invite.regionId;

        // Place joiner on a non-overlapping ring (2.5m - 4.5m) around inviter
        this.inviteRingSeq = (this.inviteRingSeq + 1) % 360;
        const angle = ((this.inviteRingSeq * 137.5) % 360) * (Math.PI / 180);
        const radiusM = 2.6 + (this.inviteRingSeq % 4) * 0.5;
        const offset = offsetGeoMeters({ lon: baseLon, lat: baseLat, alt: baseAlt }, radiusM, angle);
        lon = offset.lon;
        lat = offset.lat;
        alt = offset.alt ?? baseAlt;
        yaw = (angle + Math.PI) % (Math.PI * 2);
        invitedBy = invite.creatorName;
      }
    } else if (
      process.env.WS_TEST_TRAVEL==='1' && options.overridePosition &&
      typeof options.lon === 'number' &&
      typeof options.lat === 'number' &&
      Number.isFinite(options.lon) &&
      Number.isFinite(options.lat)
    ) {
      lon = normalizeLon(options.lon);
      lat = clampLat(options.lat);
      alt = typeof options.alt === 'number' && Number.isFinite(options.alt) ? options.alt : 0;
      yaw = typeof options.yaw === 'number' && Number.isFinite(options.yaw) ? options.yaw : 0;
      if (options.regionId && isKnownRegionId(options.regionId)) {
        regionId = options.regionId;
      }
    }

    const displayName =
      (options.displayName || '').trim().slice(0, 16) || player.displayName;

    let statePlayer = this.state.players.get(playerId);
    if (!statePlayer) {
      statePlayer = new WorldPlayerState();
      statePlayer.playerId = playerId;
      this.state.players.set(playerId, statePlayer);
    }

    this.activities.leave(playerId,true);
    this.homes.leave(playerId);
    this.social.leave(statePlayer);
    this.parkBike(statePlayer);
    statePlayer.sessionId = client.sessionId;
    statePlayer.displayName = displayName;
    statePlayer.controllerKind = 'human';
    statePlayer.regionId = regionId;
    statePlayer.lon = lon;
    statePlayer.lat = lat;
    statePlayer.alt = alt;
    statePlayer.yaw = yaw;
    statePlayer.pose = 'idle';
    statePlayer.applyAvatar(db.getOrCreatePlayerLife(playerId)!.avatar);
    statePlayer.connected = true;

    const cell = this.spatial.upsert(playerId, lon, lat, alt);
    statePlayer.cellId = cell.id;

    this.sessionToPlayerId.set(client.sessionId, playerId);
    this.playerToClient.set(playerId, client);
    this.playerMeta.set(playerId, {
      lastMoveAt: Date.now(),
      lastChatAt: 0,
      lastPersistAt: Date.now(),
      dirty: false,
      partyCode: '',
    });

    this.state.activeCount = this.state.players.size;
    shardMetrics.totalJoins++;
    this.updateMetadata();

    db.updatePlayer(playerId, {
      displayName,
      worldId: this.state.worldId,
      regionId,
      lon,
      lat,
      alt,
      yaw,
      lastShardId: this.roomId,
    });

    client.send('welcome', {
      playerId,
      sessionId: client.sessionId,
      shardId: this.roomId,
      worldId: this.state.worldId,
      regionId,
      lon,
      lat,
      alt,
      yaw,
      displayName,
      role: player.role,
      syncRadiusM: SERVER_CONFIG.syncRadiusM,
      maxClients: this.maxClients,
      invitedBy,
    });

    console.log(
      `[WorldShard ${this.roomId}] + ${displayName} (${playerId}) @ ${regionId} (${lon.toFixed(5)}, ${lat.toFixed(5)}) [${this.clients.length}/${this.maxClients}]`
    );
  }

  private parkBike(p:WorldPlayerState){
    for(const bike of this.state.bikes.values())if(bike.rider===p.playerId){
      const {x,z}=campusPosition(p);
      if(Math.abs(x)<1800&&Math.abs(z)<1800)Object.assign(bike,{x,z,yaw:p.yaw});
      bike.rider='';
    }
  }

  async onLeave(client: Client, consented: boolean) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    this.sessionToPlayerId.delete(client.sessionId);
    if (!playerId) return;

    // If this session was replaced by a newer login of the same playerId, do not touch active state.
    if (this.replacedSessions.has(client.sessionId)) {
      this.replacedSessions.delete(client.sessionId);
      return;
    }

    this.persistSinglePlayer(playerId);

    const p = this.state.players.get(playerId);
    this.activities.leave(playerId,true);
    this.homes.leave(playerId);
    if(p){this.social.leave(p);this.parkBike(p);}
    if (!consented && p) {
      p.connected = false;
      try {
        await this.allowReconnection(client, SERVER_CONFIG.reconnectGraceSec);
        // Reconnected within grace period
        if (this.playerToClient.get(playerId)?.sessionId === client.sessionId) {
          p.connected = true;
          this.sessionToPlayerId.set(client.sessionId, playerId);
          shardMetrics.totalReconnects++;
          console.log(`[WorldShard ${this.roomId}] ~ reconnected ${p.displayName} (${playerId})`);
          return;
        }
      } catch {
        // Grace period expired; fall through to cleanup
      }
    }

    // Only remove if no newer session took over this playerId
    if (this.playerToClient.get(playerId)?.sessionId === client.sessionId) {
      this.playerToClient.delete(playerId);
      this.playerMeta.delete(playerId);
      this.spatial.remove(playerId);
      const removed = this.state.players.get(playerId);
      this.state.players.delete(playerId);
      this.state.activeCount = this.state.players.size;
      shardMetrics.totalLeaves++;
      this.updateMetadata();
      console.log(
        `[WorldShard ${this.roomId}] - ${removed?.displayName ?? playerId} [${this.clients.length}/${this.maxClients}]`
      );
    }
  }

  onDispose() {
    this.flushDirtyPlayers(true);
    activeShards.delete(this.roomId);
  }

  private handleMove(client: Client, msg: WorldMoveMessage) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const p = this.state.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p || !meta) return;

    if (
      typeof msg?.lon !== 'number' ||
      typeof msg?.lat !== 'number' ||
      !Number.isFinite(msg.lon) ||
      !Number.isFinite(msg.lat)
    ) {
      shardMetrics.rejectedMoves++;
      return;
    }

    if(p.indoors)return;
    const nextLon = normalizeLon(msg.lon);
    const nextLat = clampLat(msg.lat);
    const nextAlt =
      typeof msg.alt === 'number' && Number.isFinite(msg.alt)
        ? Math.max(-500, Math.min(10000, msg.alt))
        : p.alt;

    const now = Date.now();
    const dtSec = Math.max((now - meta.lastMoveAt) / 1000, 0.05);
    const distM = haversineMeters({ lon: p.lon, lat: p.lat }, { lon: nextLon, lat: nextLat });
    const maxAllowedM = Math.max(30, SERVER_CONFIG.maxMoveSpeedMps * dtSec * 2.5);

    if (distM > maxAllowedM) {
      shardMetrics.rejectedMoves++;
      client.send('position_correction', {
        lon: p.lon,
        lat: p.lat,
        alt: p.alt,
        yaw: p.yaw,
        regionId: p.regionId,
        reason: 'speed_limit',
      });
      return;
    }

    if(msg.regionId&&msg.regionId!==p.regionId)this.parkBike(p);
    if(p.gesture&&(distM>.03||msg.pose&&msg.pose!=='idle'))this.social.stop(p);
    p.lon = nextLon;
    p.lat = nextLat;
    p.alt = nextAlt;
    if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) {
      p.yaw = msg.yaw;
    }
    if (msg.pose && VALID_POSES.has(msg.pose)) {
      p.pose = msg.pose;
    }
    if (msg.regionId && isKnownRegionId(msg.regionId)) {
      p.regionId = msg.regionId;
    }

    const cell = this.spatial.upsert(playerId, p.lon, p.lat, p.alt);
    p.cellId = cell.id;

    meta.lastMoveAt = now;
    meta.dirty = true;
    this.activities.move(p);
    shardMetrics.moveMessages++;
  }

  private handleTravel(client: Client, msg: WorldTravelMessage) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const p = this.state.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p || !meta) return;

    if (
      typeof msg?.lon !== 'number' ||
      typeof msg?.lat !== 'number' ||
      !Number.isFinite(msg.lon) ||
      !Number.isFinite(msg.lat)
    ) {
      return;
    }

    this.parkBike(p);
    this.social.leave(p);
    p.tea = false;
    p.lon = normalizeLon(msg.lon);
    p.lat = clampLat(msg.lat);
    p.alt =
      typeof msg.alt === 'number' && Number.isFinite(msg.alt)
        ? Math.max(-500, Math.min(10000, msg.alt))
        : 0;
    if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) {
      p.yaw = msg.yaw;
    }
    p.pose = 'idle';
    p.regionId =
      msg.regionId && isKnownRegionId(msg.regionId) ? msg.regionId : GLOBAL_REGION_ID;

    const cell = this.spatial.upsert(playerId, p.lon, p.lat, p.alt);
    p.cellId = cell.id;

    meta.lastMoveAt = Date.now();
    meta.dirty = true;
    this.activities.move(p);
    shardMetrics.travelMessages++;
    this.persistSinglePlayer(playerId);
  }

  private broadcastPartyRoster(code: string) {
    if (!code) return;
    const members: Array<{ playerId: string; displayName: string; regionId: string }> = [];
    const recipients: Client[] = [];
    this.playerMeta.forEach((m, pid) => {
      if (m.partyCode !== code) return;
      const p = this.state.players.get(pid);
      if (!p) return;
      members.push({ playerId: pid, displayName: p.displayName, regionId: p.regionId });
      const c = this.playerToClient.get(pid);
      if (c) recipients.push(c);
    });
    for (const c of recipients) {
      c.send('party_roster', { code, members });
    }
  }

  private handleParty(client: Client, msg: { code?: string | null }) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const meta = this.playerMeta.get(playerId);
    if (!meta) return;

    const prevCode = meta.partyCode;
    const raw = typeof msg?.code === 'string' ? msg.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
    meta.partyCode = raw;

    if (prevCode && prevCode !== raw) {
      this.broadcastPartyRoster(prevCode);
    }
    if (raw) {
      this.broadcastPartyRoster(raw);
    } else {
      client.send('party_roster', { code: '', members: [] });
    }
  }

  private handleChat(client: Client, msg: { text?: string; channel?: ChatChannel; cityName?: string }) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const p = this.state.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p || !meta || typeof msg?.text !== 'string') return;

    const now = Date.now();
    if (now - meta.lastChatAt < SERVER_CONFIG.chatRateLimitMs) return;

    const cleaned = msg.text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_CHAT_LEN);
    if (!cleaned) return;

    const channel: ChatChannel =
      msg.channel === 'world' || msg.channel === 'party' ? msg.channel : 'nearby';
    const cityName =
      typeof msg.cityName === 'string' ? msg.cityName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) : '';

    if (channel === 'nearby') {
      p.chatText = cleaned.slice(0, 80);
      p.chatUpdatedAt = now;
    }
    meta.lastChatAt = now;
    shardMetrics.chatMessages++;

    const payload = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      channel,
      senderId: playerId,
      senderName: p.displayName,
      text: cleaned,
      regionId: p.regionId,
      cityName,
      partyCode: channel === 'party' ? meta.partyCode : '',
      sentAt: now,
    };

    if (channel === 'world') {
      this.broadcast('chat_message', payload);
      return;
    }
    if (channel === 'party') {
      if (!meta.partyCode) return;
      this.playerMeta.forEach((m, pid) => {
        if (m.partyCode !== meta.partyCode) return;
        this.playerToClient.get(pid)?.send('chat_message', payload);
      });
      return;
    }
    // Nearby channel: same region within ~80m
    const cosLat = Math.cos((p.lat * Math.PI) / 180);
    this.state.players.forEach((other, pid) => {
      if (other.indoors || p.indoors || other.regionId !== p.regionId) return;
      const dLat = (other.lat - p.lat) * 111320;
      const dLon = (other.lon - p.lon) * 111320 * cosLat;
      if (pid === playerId || dLat * dLat + dLon * dLon <= 80 * 80) {
        this.playerToClient.get(pid)?.send('chat_message', payload);
      }
    });
  }

  private handleRename(client: Client, msg: { displayName?: string }) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const p = this.state.players.get(playerId);
    if (!p || typeof msg?.displayName !== 'string') return;

    const trimmed = msg.displayName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
    if (!trimmed) return;

    p.displayName = trimmed;
    sharedDb?.updatePlayer(playerId, { displayName: trimmed });
  }

  private handleAvatar(client: Client, msg: { avatarVariant?: string; avatarTint?: string }) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;
    const p = this.state.players.get(playerId);
    if (!p) return;

    const patch: { avatarVariant?: string; avatarTint?: string } = {};
    if (isValidAvatarVariant(msg?.avatarVariant)) {
      p.avatarVariant = msg.avatarVariant;
      patch.avatarVariant = msg.avatarVariant;
    }
    if (isValidHexTint(msg?.avatarTint)) {
      p.avatarTint = msg.avatarTint;
      patch.avatarTint = msg.avatarTint;
    }
    if (patch.avatarVariant || patch.avatarTint) {
      sharedDb?.updatePlayer(playerId, patch);
      this.homes.appearance(p);
    }
  }

  syncPlayerAppearance(
    playerId: string,
    patch: { displayName: string; avatar: PlayerAvatarConfig }
  ) {
    const p = this.state.players.get(playerId);
    if (!p) return;
    p.displayName = patch.displayName;
    p.applyAvatar(patch.avatar);
    this.homes.appearance(p);
  }

  private persistSinglePlayer(playerId: string) {
    if (!sharedDb) return;
    const p = this.state.players.get(playerId);
    const meta = this.playerMeta.get(playerId);
    if (!p) return;
    sharedDb.updatePlayer(playerId, {
      displayName: p.displayName,
      worldId: this.state.worldId,
      regionId: p.regionId,
      lon: p.lon,
      lat: p.lat,
      alt: p.alt,
      yaw: p.yaw,
      lastShardId: this.roomId,
    });
    if (meta) {
      meta.dirty = false;
      meta.lastPersistAt = Date.now();
    }
  }

  private flushDirtyPlayers(force: boolean) {
    if (!sharedDb) return;
    const now = Date.now();
    for (const [playerId, meta] of this.playerMeta.entries()) {
      if (!meta.dirty) continue;
      if (force || now - meta.lastPersistAt >= SERVER_CONFIG.persistThrottleMs) {
        this.persistSinglePlayer(playerId);
      }
    }
  }

  private updateMetadata() {
    this.setMetadata({
      worldId: this.state.worldId,
      shardId: this.roomId,
      clients: this.clients.length,
      maxClients: this.maxClients,
      activeCells: this.spatial.getActiveCellCount(),
    });
  }

  notifyRevisionsChanged(regionId: string, revisions: any[]) {
    this.broadcast('revisions_updated', { regionId, revisions });
  }

  getShardSnapshot() {
    return {
      shardId: this.roomId,
      worldId: this.state.worldId,
      clients: this.clients.length,
      playersInState: this.state.players.size,
      maxClients: this.maxClients,
      activeCells: this.spatial.getActiveCellCount(),
      spatialEntities: this.spatial.getEntityCount(),
    };
  }
}
