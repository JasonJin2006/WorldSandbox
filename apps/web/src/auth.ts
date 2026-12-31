import type { InviteRecord, PlayerProfile } from '@worldsandbox/world-schema';

const TOKEN_KEY = 'ws-guest-token';
const ADMIN_TOKEN_KEY = 'ws-admin-token';

export interface GuestSessionResult {
  online: boolean;
  player: PlayerProfile | null;
  token: string | null;
  canReview: boolean;
  reused: boolean;
}

export interface InviteResolveResult {
  ok: boolean;
  status: number;
  error?: string;
  message?: string;
  invite?: InviteRecord;
  creatorOnline?: boolean;
  shardAlive?: boolean;
  shardFull?: boolean;
  shardId?: string;
  targetPosition?: {
    regionId: string;
    lon: number;
    lat: number;
    alt: number;
  };
}

export function getStoredGuestToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredGuestToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getAuthHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  const t = token ?? getStoredGuestToken();
  if (t) headers['Authorization'] = `Bearer ${t}`;
  const admin = getStoredAdminToken();
  if (admin) headers['X-Admin-Token'] = admin;
  return headers;
}

/**
 * Initialize or restore a persistent guest identity from the server.
 * Never requires signup; reuses the stored token across refreshes and server restarts.
 */
export async function initGuestSession(
  apiBase: string,
  opts?: { displayName?: string; regionId?: string; worldId?: string }
): Promise<GuestSessionResult> {
  const existingToken = getStoredGuestToken();
  try {
    const res = await fetch(`${apiBase}/api/auth/guest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(existingToken),
      },
      body: JSON.stringify({
        displayName: opts?.displayName,
        regionId: opts?.regionId,
        worldId: opts?.worldId,
      }),
    });
    if (!res.ok) {
      return { online: false, player: null, token: existingToken, canReview: false, reused: false };
    }
    const data = await res.json();
    const finalToken = typeof data.token === 'string' && data.token ? data.token : existingToken;
    if (finalToken) setStoredGuestToken(finalToken);
    return {
      online: true,
      player: data.player as PlayerProfile,
      token: finalToken,
      canReview: Boolean(data.canReview),
      reused: Boolean(data.reused),
    };
  } catch {
    return { online: false, player: null, token: existingToken, canReview: false, reused: false };
  }
}

export async function updateProfileOnServer(
  apiBase: string,
  patch: { displayName?: string; avatarVariant?: string; avatarTint?: string }
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(`${apiBase}/api/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.player as PlayerProfile) || null;
  } catch {
    return null;
  }
}

export async function createInviteOnServer(
  apiBase: string,
  payload: { shardId?: string; regionId?: string; lon?: number; lat?: number; alt?: number }
): Promise<InviteRecord | null> {
  try {
    const res = await fetch(`${apiBase}/api/invites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.invite as InviteRecord) || null;
  } catch {
    return null;
  }
}

export async function resolveInviteOnServer(apiBase: string, code: string): Promise<InviteResolveResult> {
  try {
    const res = await fetch(`${apiBase}/api/invites/${encodeURIComponent(code.trim())}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.error || 'INVITE_ERROR',
        message: data.message || '邀请链接无效或已过期',
      };
    }
    return {
      ok: true,
      status: res.status,
      invite: data.invite,
      creatorOnline: Boolean(data.creatorOnline),
      shardAlive: Boolean(data.shardAlive),
      shardFull: Boolean(data.shardFull),
      shardId: data.shardId || '',
      targetPosition: data.targetPosition,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'NETWORK_ERROR',
      message: '无法连接联机服务器，邀请链接验证失败',
    };
  }
}
