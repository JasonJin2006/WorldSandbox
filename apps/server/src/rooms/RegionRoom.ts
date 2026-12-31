import { Room, Client } from 'colyseus';
import { Schema, MapSchema, type } from '@colyseus/schema';
import { getRegionById, type ControllerKind } from '@worldsandbox/world-schema';

export class PlayerState extends Schema {
  @type('string') entityId = '';
  @type('string') displayName = '旅人';
  @type('string') controllerKind: ControllerKind = 'human';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('string') chatText = '';
  @type('number') chatUpdatedAt = 0;
}

export class RegionState extends Schema {
  @type('string') worldId = '';
  @type('string') regionId = '';
  @type('number') serverClockMs = 0;
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}

export interface JoinOptions {
  worldId?: string;
  regionId?: string;
  displayName?: string;
}

export interface MoveMessage {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ChatMessage {
  text: string;
}

export interface RenameMessage {
  displayName: string;
}

const MAX_COORD = 2500;
const MAX_CHAT_LEN = 80;

/**
 * Sharded real-time room for a single (worldId, regionId).
 * Ephemeral state only (positions, yaw, chat bubbles).
 */
export class RegionRoom extends Room<RegionState> {
  maxClients = 40;

  onCreate(options: JoinOptions) {
    this.setState(new RegionState());
    this.state.worldId = options.worldId ?? 'earth-lowpoly-main';
    this.state.regionId = options.regionId ?? 'nl-amsterdam';
    this.state.serverClockMs = Date.now();
    this.setMetadata({ worldId: this.state.worldId, regionId: this.state.regionId });

    this.setSimulationInterval(() => {
      this.state.serverClockMs = Date.now();
    }, 2000);

    this.onMessage('move', (client, msg: MoveMessage) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (typeof msg.x !== 'number' || typeof msg.y !== 'number' || typeof msg.z !== 'number') return;
      p.x = Math.max(-MAX_COORD, Math.min(MAX_COORD, msg.x));
      p.y = Math.max(-200, Math.min(600, msg.y));
      p.z = Math.max(-MAX_COORD, Math.min(MAX_COORD, msg.z));
      p.yaw = typeof msg.yaw === 'number' ? msg.yaw : p.yaw;
    });

    this.onMessage('chat', (client, msg: ChatMessage) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || typeof msg.text !== 'string') return;
      const trimmed = msg.text.trim().slice(0, MAX_CHAT_LEN);
      if (!trimmed) return;
      p.chatText = trimmed;
      p.chatUpdatedAt = Date.now();
    });

    this.onMessage('rename', (client, msg: RenameMessage) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || typeof msg.displayName !== 'string') return;
      const trimmed = msg.displayName.trim().slice(0, 16);
      if (trimmed) p.displayName = trimmed;
    });
  }

  onJoin(client: Client, options: JoinOptions) {
    const region = getRegionById(this.state.regionId);
    const [sx, sy, sz] = region.spawn;
    const jitter = this.state.regionId === 'nl-amsterdam' ? 2.4 : 10;

    const p = new PlayerState();
    p.entityId = client.sessionId;
    p.displayName = (options.displayName ?? '').trim().slice(0, 16) || `旅人-${client.sessionId.slice(0, 4)}`;
    p.controllerKind = 'human';
    p.x = sx + (Math.random() - 0.5) * jitter;
    p.y = sy;
    p.z = sz + (Math.random() - 0.5) * jitter;
    this.state.players.set(client.sessionId, p);
    console.log(`[RegionRoom ${this.roomId} · ${this.state.regionId}] + ${p.displayName} (${this.clients.length}/${this.maxClients})`);
  }

  onLeave(client: Client) {
    const p = this.state.players.get(client.sessionId);
    this.state.players.delete(client.sessionId);
    console.log(`[RegionRoom ${this.roomId} · ${this.state.regionId}] - ${p?.displayName ?? client.sessionId} (${this.clients.length}/${this.maxClients})`);
  }

  notifyRevisionsChanged(revisions: any[]) {
    this.broadcast('revisions_updated', revisions);
  }
}
