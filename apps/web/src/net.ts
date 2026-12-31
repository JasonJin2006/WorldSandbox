import { Client, Room } from 'colyseus.js';
import type { CampusBike, Receipt, AvatarPose, EntitySnapshot } from '@worldsandbox/world-schema';
import { MULTIPLAYER_RENDER_CONFIG } from './config';
import type { ChatChannel, PartyMemberInfo } from './chat-store';

export interface NetChatMessage {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  text: string;
  regionId: string;
  cityName?: string;
  partyCode?: string;
  sentAt: number;
}

export type NetConnectionState = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'replaced';

export interface WelcomePayload {
  playerId: string;
  sessionId: string;
  shardId: string;
  worldId: string;
  regionId: string;
  lon: number;
  lat: number;
  alt: number;
  yaw: number;
  displayName: string;
  role: string;
  syncRadiusM: number;
  maxClients: number;
  invitedBy?: string;
}

export interface PositionCorrectionPayload {
  lon: number;
  lat: number;
  alt: number;
  yaw: number;
  regionId: string;
  reason: string;
}

export interface WorldNetCallbacks {
  onStatus: (
    state: NetConnectionState,
    text: string,
    onlineCount: number,
    shardId: string
  ) => void;
  onFleet?:(bikes:CampusBike[])=>void;
  onSocial?:(notice:import('@worldsandbox/world-schema').SocialNotice)=>void;
  onActivity?:(event:import('@worldsandbox/world-schema').ActivityEvent)=>void;
  onHome?:(event:import('@worldsandbox/world-schema').HomeEvent)=>void;
  onQuest?:(result:import('@worldsandbox/world-schema').QuestReply)=>void;
  onTransit?:(reply:import('@worldsandbox/world-schema').TransitReply)=>void;
  onVisit?:(result:import('@worldsandbox/world-schema').VisitResult)=>void;
  onMartReceipt?: (receipt:Receipt)=>void;
  onWelcome?: (welcome: WelcomePayload) => void;
  onPlayersChange: (players: Map<string, EntitySnapshot>, selfPlayerId: string) => void;
  onPositionCorrection?: (correction: PositionCorrectionPayload) => void;
  onRevisionsUpdated?: (regionId: string, revisions: any[]) => void;
  onChatMessage?: (message: NetChatMessage) => void;
  onPartyRoster?: (roster: { code: string; members: PartyMemberInfo[] }) => void;
  onNotice?: (message: string, isError?: boolean) => void;
}

export interface JoinWorldParams {
  worldId: string;
  token: string;
  displayName?: string;
  inviteCode?: string;
  preferredShardId?: string;
  strictShard?: boolean;
  regionId?: string;
  lon?: number;
  lat?: number;
  alt?: number;
  yaw?: number;
  overridePosition?: boolean;
}

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 12000, 15000];

export class WorldNetClient {
  private client: Client;
  private room: Room | null = null;
  private players = new Map<string, EntitySnapshot>();
  private selfPlayerId = '';
  private lastSendAt = 0;
  private clockOffset?: number;
  worldNow() { return Date.now() + (this.clockOffset ?? 0); }
  social(msg:import('@worldsandbox/world-schema').SocialRequest){this.room?.send('social',msg);}
  activity(msg:import('@worldsandbox/world-schema').ActivityCommand){this.room?.send('activity',msg);}
  home(msg:import('@worldsandbox/world-schema').HomeCommand){this.room?.send('home',msg);}
  quest(msg:import('@worldsandbox/world-schema').QuestCommand){this.room?.send('quest',msg);}
  visit(id:string,stamp:boolean){this.room?.send('visit',{id,stamp});}
  checkoutMart(order:string,ids:string[]){this.room?.send('mart',{order,ids});}
  useBike(id:string,mount:boolean){this.room?.send('campusBike',{id,mount});}
  setUmbrella(open:boolean){this.room?.send('umbrella',open);}
  requestTea(take:boolean) { this.room?.send('tea', take); }
  private intentionalLeave = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private lastJoinParams: JoinWorldParams | null = null;
  private lastReconnectionToken = '';
  private lastShardId = '';
  private lastKnownGeo: { lon: number; lat: number; alt: number; yaw: number; regionId: string } | null = null;

  constructor(serverUrl: string, private cb: WorldNetCallbacks) {
    this.client = new Client(serverUrl);
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  async leave() {
    this.intentionalLeave = true;
    this.clearReconnectTimer();
    const prev = this.room;
    this.room = null;
    this.players.clear();
    if (prev) {
      try {
        await prev.leave(true);
      } catch {
        // ignore close errors
      }
    }
    this.cb.onPlayersChange(this.players, this.selfPlayerId);
  }

  async joinWorld(params: JoinWorldParams): Promise<{ ok: boolean; error?: string }> {
    await this.leave();
    this.intentionalLeave = false;
    this.reconnectAttempt = 0;
    this.lastJoinParams = { ...params };
    this.cb.onStatus('connecting', '连接中…', 0, '');

    try {
      const joinOptions: Record<string, any> = {
        worldId: params.worldId,
        token: params.token,
        displayName: params.displayName,
        inviteCode: params.inviteCode,
        regionId: params.regionId,
        lon: params.lon,
        lat: params.lat,
        alt: params.alt,
        yaw: params.yaw,
        overridePosition: params.overridePosition,
      };

      let room: Room;
      if (params.preferredShardId) {
        try {
          room = await this.client.joinById(params.preferredShardId, joinOptions);
        } catch (err: any) {
          if (params.strictShard) {
            const msg = String(err?.message || '');
            const reason = /locked|full|maxClients/i.test(msg)
              ? '目标分线已满，暂时无法加入'
              : '目标分线不可用或已关闭';
            this.cb.onStatus('offline', '单机预览（未加入目标分线）', 0, '');
            this.cb.onNotice?.(reason, true);
            return { ok: false, error: reason };
          }
          room = await this.client.joinOrCreate('world_shard', joinOptions);
        }
      } else {
        room = await this.client.joinOrCreate('world_shard', joinOptions);
      }

      this.bindRoom(room);
      return { ok: true };
    } catch (err: any) {
      const raw = String(err?.message || '');
      const friendly = /401|INVALID_GUEST_TOKEN/i.test(raw)
        ? '游客身份校验失败，请刷新页面重试'
        : /locked|full|maxClients/i.test(raw)
          ? '当前分线人数已满，请稍后再试'
          : '无法连接联机服务器，当前为单机预览模式';
      this.cb.onStatus('offline', '单机预览', 0, '');
      this.cb.onNotice?.(friendly, true);
      return { ok: false, error: friendly };
    }
  }

  private bindRoom(room: Room) {
    this.room = room;
    this.lastShardId = room.roomId;
    this.lastReconnectionToken = room.reconnectionToken || '';
    this.reconnectAttempt = 0;
    this.cb.onStatus('online', `分线 ${room.roomId.slice(0, 6)}`, 1, room.roomId);

    room.onMessage('socialNotice',notice=>{if(this.room===room)this.cb.onSocial?.(notice);});
    room.onMessage('activityEvent',event=>{if(this.room===room)this.cb.onActivity?.(event);});
    room.onMessage('homeEvent',event=>{if(this.room===room)this.cb.onHome?.(event);});
    room.onMessage('questResult',result=>{if(this.room===room)this.cb.onQuest?.(result);});
    room.onMessage('transitResult',reply=>{if(this.room===room)this.cb.onTransit?.(reply);});
    room.onMessage('visitResult',result=>{if(this.room===room)this.cb.onVisit?.(result);});
    room.onMessage('martReceipt',(receipt:Receipt)=>{
      if(this.room===room)this.cb.onMartReceipt?.(receipt);
    });
    room.onMessage('welcome', (payload: WelcomePayload) => {
      if (this.room !== room) return;
      this.selfPlayerId = payload.playerId;
      this.lastKnownGeo = {
        lon: payload.lon,
        lat: payload.lat,
        alt: payload.alt,
        yaw: payload.yaw,
        regionId: payload.regionId,
      };
      this.cb.onWelcome?.(payload);
      if (payload.invitedBy) {
        this.cb.onNotice?.(`已通过 ${payload.invitedBy} 的邀请抵达同分线`);
      }
      this.cb.onPlayersChange(this.players, this.selfPlayerId);
    });

    room.onMessage('position_correction', (correction: PositionCorrectionPayload) => {
      if (this.room !== room) return;
      this.cb.onPositionCorrection?.(correction);
    });

    room.onMessage('session_replaced', (payload: { message?: string }) => {
      if (this.room !== room) return;
      this.intentionalLeave = true;
      this.clearReconnectTimer();
      this.cb.onStatus('replaced', '已在其他窗口登录', 0, '');
      this.cb.onNotice?.(payload?.message || '该游客身份已在其他窗口登录，当前连接已断开', true);
    });

    room.onMessage('revisions_updated', (payload: { regionId: string; revisions: any[] }) => {
      if (this.room !== room) return;
      if (payload?.regionId && Array.isArray(payload.revisions)) {
        this.cb.onRevisionsUpdated?.(payload.regionId, payload.revisions);
      }
    });

    room.onMessage('chat_message', (payload: NetChatMessage) => {
      if (this.room !== room) return;
      if (payload?.text) {
        this.cb.onChatMessage?.(payload);
      }
    });

    room.onMessage('party_roster', (payload: { code: string; members: PartyMemberInfo[] }) => {
      if (this.room !== room) return;
      this.cb.onPartyRoster?.({
        code: payload?.code || '',
        members: Array.isArray(payload?.members) ? payload.members : [],
      });
    });

    room.onStateChange((state: any) => {
      if (this.room !== room) return;
      this.players.clear();
      if (state.serverClockMs && (this.clockOffset === undefined || Math.abs(this.worldNow()-state.serverClockMs)>3000)) {
        this.clockOffset = state.serverClockMs-Date.now();
      }
      const bikes:CampusBike[]=[];
      state.bikes?.forEach((b:CampusBike)=>bikes.push({id:b.id,x:b.x,z:b.z,yaw:b.yaw,rider:b.rider}));
      this.cb.onFleet?.(bikes);
      let connectedCount = 0;
      state.players?.forEach((p: any, playerId: string) => {
        const connected = p.connected !== false;
        if (connected) connectedCount++;
        if(p.indoors&&playerId!==this.selfPlayerId)return;
        const snap: EntitySnapshot = {
          entityId: playerId,
          playerId,
          sessionId: p.sessionId || '',
          controllerKind: p.controllerKind || 'human',
          displayName: p.displayName || '旅人',
          worldId: state.worldId || '',
          regionId: p.regionId || 'nl-amsterdam',
          lon: Number(p.lon ?? 0),
          lat: Number(p.lat ?? 0),
          alt: Number(p.alt ?? 0),
          yaw: Number(p.yaw ?? 0),
          pose: (p.pose || 'idle') as AvatarPose,
          avatarVariant: p.avatarVariant || 'man_casual',
          avatarTint: p.avatarTint || '#3b658f',
          bottomTint: p.bottomTint,
          skinTone: p.skinTone,
          hairColor: p.hairColor,
          hairStyle: p.hairStyle,
          browStyle: p.browStyle,
          heightScale: p.heightScale,
          cellId: p.cellId || '',
          connected,
          practiceUntil:p.practiceUntil||0,guarding:!!p.guarding,pushAt:p.pushAt||0,recoilAt:p.recoilAt||0,
          gesture:p.gesture||'', gestureAt:p.gestureAt||0, gestureEnd:p.gestureEnd||0,
          tea: !!p.tea,
          umbrella: !!p.umbrella,
          chatText: p.chatText || '',
          chatUpdatedAt: Number(p.chatUpdatedAt || 0),
        };
        this.players.set(playerId, snap);
      });
      this.cb.onStatus('online', `分线 ${room.roomId.slice(0, 6)}`, Math.max(1, connectedCount), room.roomId);
      this.cb.onPlayersChange(this.players, this.selfPlayerId);
    });

    room.onLeave((code: number) => {
      if (this.room !== room) return;
      this.room = null;
      if (this.intentionalLeave || code === 4001) {
        if (code === 4001) {
          this.cb.onStatus('replaced', '已在其他窗口登录', 0, '');
        }
        return;
      }
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect() {
    this.clearReconnectTimer();
    if (!this.lastJoinParams || this.reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
      this.players.clear();
      this.cb.onPlayersChange(this.players, this.selfPlayerId);
      this.cb.onStatus('offline', '单机预览（连接已断开）', 0, '');
      this.cb.onNotice?.('联机重连失败，已切换至单机预览（可刷新重试）', true);
      return;
    }

    const delay = RECONNECT_DELAYS_MS[this.reconnectAttempt];
    this.reconnectAttempt++;
    this.cb.onStatus('reconnecting', `断线重连中 (${this.reconnectAttempt}/${RECONNECT_DELAYS_MS.length})…`, 0, this.lastShardId);

    this.reconnectTimer = window.setTimeout(async () => {
      if (this.intentionalLeave || !this.lastJoinParams) return;
      const prevShardId = this.lastShardId;
      try {
        let room: Room | null = null;
        if (this.lastReconnectionToken) {
          try {
            room = await this.client.reconnect(this.lastReconnectionToken);
          } catch {
            room = null;
          }
        }
        if (!room) {
          const opts: Record<string, any> = {
            worldId: this.lastJoinParams.worldId,
            token: this.lastJoinParams.token,
            displayName: this.lastJoinParams.displayName,
            ...(this.lastKnownGeo
              ? {
                  lon: this.lastKnownGeo.lon,
                  lat: this.lastKnownGeo.lat,
                  alt: this.lastKnownGeo.alt,
                  yaw: this.lastKnownGeo.yaw,
                  regionId: this.lastKnownGeo.regionId,
                  overridePosition: true,
                }
              : {}),
          };
          if (prevShardId) {
            try {
              room = await this.client.joinById(prevShardId, opts);
            } catch {
              room = await this.client.joinOrCreate('world_shard', opts);
            }
          } else {
            room = await this.client.joinOrCreate('world_shard', opts);
          }
        }
        this.bindRoom(room);
        const restoredOriginal = Boolean(prevShardId && room.roomId === prevShardId);
        this.cb.onNotice?.(
          restoredOriginal
            ? '网络已恢复，已重新连接原分线'
            : prevShardId
              ? '原分线不可恢复，已为你接入新分线'
              : '网络已恢复，已重新连接世界分线'
        );
      } catch {
        this.scheduleReconnect();
      }
    }, delay);
  }

  sendMoveGeo(lon: number, lat: number, alt: number, yaw: number, pose: AvatarPose, regionId: string) {
    this.lastKnownGeo = { lon, lat, alt, yaw, regionId };
    if (!this.room) return;
    const now = performance.now();
    // A stop or greeting is sent once. Throttling it could leave peers running in place.
    if (pose !== 'idle' && pose !== 'wave' && now - this.lastSendAt < MULTIPLAYER_RENDER_CONFIG.moveSendIntervalMs) return;
    this.lastSendAt = now;
    this.room.send('move', { lon, lat, alt, yaw, pose, regionId });
  }

  board(stopId:string){this.room?.send('travel',{stopId});}
  sendTravelGeo(lon: number, lat: number, alt: number, yaw: number, regionId: string) {
    this.lastKnownGeo = { lon, lat, alt, yaw, regionId };
    if (!this.room) return;
    this.lastSendAt = performance.now();
    if(import.meta.env.DEV)this.room.send('testTravel',{lon,lat,alt,yaw,regionId});
  }

  sendChat(text: string, channel: ChatChannel = 'nearby', cityName?: string) {
    if (!this.room) return false;
    this.room.send('chat', { text, channel, cityName });
    return true;
  }

  setParty(code: string | null) {
    if (!this.room) return false;
    this.room.send('party', { code: code || null });
    return true;
  }

  sendRename(displayName: string) {
    if (this.lastJoinParams) this.lastJoinParams.displayName = displayName;
    if (!this.room) return;
    this.room.send('rename', { displayName });
  }

  getRoomId() {
    return this.room?.roomId || '';
  }

  getSelfPlayerId() {
    return this.selfPlayerId;
  }

  isConnected() {
    return Boolean(this.room);
  }
}
