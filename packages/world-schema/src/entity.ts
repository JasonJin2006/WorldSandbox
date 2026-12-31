/**
 * Entity Body vs Controller decoupling & authoritative multiplayer snapshots.
 * Human players, scripted NPCs, and future player-owned AI residents share the same contract.
 */

export type ControllerKind = 'human' | 'npc' | 'ai';
export type AvatarPose = 'idle' | 'walk' | 'run' | 'wave' | 'crouch' | 'crouch_walk' | 'jump';
export type PlayerRole = 'guest' | 'reviewer' | 'admin';

export interface EntityIntent {
  moveX: number; // -1..1 (world/camera resolved)
  moveZ: number; // -1..1
  sprint: boolean;
  yaw?: number;
  emote?: string;
}

import type { EyebrowStyleId, Haircut } from './life.js';

/** Public cosmetics only. Older rooms may omit these fields. */
export interface AvatarDetails {
  bottomTint?: string;
  skinTone?: string;
  hairColor?: string;
  hairStyle?: Haircut;
  browStyle?: EyebrowStyleId;
  heightScale?: number;
}

export interface EntitySnapshot extends AvatarDetails {
  /** Stable persistent player ID (primary identity, never changes on reconnect/rename). */
  playerId: string;
  /** Current ephemeral network session ID. */
  sessionId: string;
  /** Backward-compatible alias equal to playerId. */
  entityId: string;
  accountId?: string;
  controllerKind: ControllerKind;
  practiceUntil?:number;
  guarding?:boolean;
  pushAt?:number;
  recoilAt?:number;
  gesture?: string;
  gestureAt?: number;
  gestureEnd?: number;
  tea?: boolean;
  umbrella?: boolean;
  displayName: string;
  avatarVariant: string;
  avatarTint: string;
  worldId: string;
  regionId: string;
  /** Authoritative global WGS-84 coordinates. */
  lon: number;
  lat: number;
  alt: number;
  /** Optional local coordinates for legacy callers. */
  x?: number;
  y?: number;
  z?: number;
  yaw: number;
  pose: AvatarPose;
  cellId: string;
  chatText?: string;
  chatUpdatedAt?: number;
  connected?: boolean;
}

export interface PlayerProfile {
  playerId: string;
  role: PlayerRole;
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
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string;
}

export interface AccountBindingRecord {
  bindingId: string;
  playerId: string;
  provider: string;
  providerSubject: string;
  boundAt: string;
}

export interface InviteRecord {
  inviteCode: string;
  creatorPlayerId: string;
  creatorName: string;
  worldId: string;
  shardId: string;
  regionId: string;
  lon: number;
  lat: number;
  alt: number;
  createdAt: string;
  expiresAt: string;
}
