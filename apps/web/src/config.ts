/**
 * Unified client endpoint & multiplayer rendering configuration.
 * - Production (served by apps/server or behind HTTPS/WSS reverse proxy): uses same-origin.
 * - Vite dev server (port 5192): defaults to port 2567 on the same hostname.
 * - Explicit overrides: VITE_API_BASE / VITE_WS_URL.
 */

export function getApiBase(): string {
  const envBase = (import.meta as any).env?.VITE_API_BASE;
  if (envBase && typeof envBase === 'string' && envBase.trim()) {
    return envBase.trim().replace(/\/+$/, '');
  }
  const isViteDev = Boolean((import.meta as any).env?.DEV) || location.port === '5192';
  if (isViteDev) {
    return `${location.protocol}//${location.hostname}:2567`;
  }
  return location.origin;
}

export function getWsUrl(): string {
  const envWs = (import.meta as any).env?.VITE_WS_URL;
  if (envWs && typeof envWs === 'string' && envWs.trim()) {
    return envWs.trim().replace(/\/+$/, '');
  }
  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  const isViteDev = Boolean((import.meta as any).env?.DEV) || location.port === '5192';
  if (isViteDev) {
    return `${wsProto}://${location.hostname}:2567`;
  }
  return `${wsProto}://${location.host}`;
}

export const MULTIPLAYER_RENDER_CONFIG = {
  /** Full skeletal avatar + every-frame animation */
  lodFullDistM: 30,
  /** Full avatar mesh with throttled animation */
  lodMediumDistM: 100,
  /** Simplified low-poly marker up to this distance; hidden beyond */
  lodCullDistM: 300,
  /** Snap instead of lerping if position jumps further than this */
  teleportSnapDistM: 25,
  /** Outbound move message throttle in ms (~16 Hz) */
  moveSendIntervalMs: 60,
};
