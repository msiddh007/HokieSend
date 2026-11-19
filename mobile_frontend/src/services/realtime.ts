import { AppState, Platform, type AppStateStatus } from 'react-native';

import { API_BASE_URL, attemptTokenRefresh, getAuthToken } from '@/services/api';
import type { RealtimeEvent } from '@/types';

type RealtimeListener = (event: RealtimeEvent) => void;

const listeners = new Set<RealtimeListener>();

let socket: WebSocket | null = null;
let shouldStayConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let reconnectAttempt = 0;
let lifecycleBound = false;

function buildWsUrl(token: string): string {
  // In development the API base can be Metro's dev server (:8081), whose proxy in metro.config.js
  // forwards HTTP calls but not WebSocket upgrades, so connect to the backend on :8000 directly.
  const base = __DEV__ ? API_BASE_URL.replace(/:8081$/, ':8000') : API_BASE_URL;
  const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
}

function clearTimers() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function scheduleReconnect(immediate = false) {
  if (!shouldStayConnected) return;
  if (reconnectTimer) return;
  const delayMs = immediate ? 350 : Math.min(15000, 1000 * Math.pow(2, reconnectAttempt));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openSocket();
  }, delayMs);
}

async function openSocket() {
  if (!shouldStayConnected) return;
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  let token = getAuthToken();
  if (!token) {
    const refreshed = await attemptTokenRefresh();
    token = refreshed?.access_token ?? null;
  }
  if (!token || !shouldStayConnected) return;

  try {
    const ws = new WebSocket(buildWsUrl(token));
    socket = ws;

    ws.onopen = () => {
      reconnectAttempt = 0;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // ignore send errors; onclose will reconnect
          }
        }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as RealtimeEvent;
        if (parsed && typeof parsed.type === 'string') {
          listeners.forEach((listener) => {
            try {
              listener(parsed);
            } catch {
              // keep other listeners running
            }
          });
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };

    ws.onclose = async (evt) => {
      if (socket === ws) {
        socket = null;
      }
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (!shouldStayConnected) return;

      // 4401 = access token expired; refresh JWT and reconnect right away
      if (evt.code === 4401) {
        const refreshed = await attemptTokenRefresh();
        if (refreshed) {
          scheduleReconnect(true);
        }
        return;
      }
      scheduleReconnect(false);
    };
  } catch {
    scheduleReconnect(false);
  }
}

function bindLifecycleOnce() {
  if (lifecycleBound) return;
  lifecycleBound = true;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && shouldStayConnected) {
        reconnectAttempt = 0;
        void openSocket();
      }
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (shouldStayConnected) {
          reconnectAttempt = 0;
          void openSocket();
        }
      });
    }
  } else {
    AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && shouldStayConnected) {
        reconnectAttempt = 0;
        void openSocket();
      }
    });
  }
}

export function connectRealtime(): void {
  shouldStayConnected = true;
  bindLifecycleOnce();
  void openSocket();
}

export function disconnectRealtime(): void {
  shouldStayConnected = false;
  clearTimers();
  reconnectAttempt = 0;
  if (socket) {
    try {
      socket.close(1000, 'Signed out');
    } catch {
      // ignore close errors
    }
    socket = null;
  }
}

export function subscribeRealtime(listener: RealtimeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return window.Notification.permission;
  }
}

export function showBrowserNotification(title: string, body?: string | null): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) {
    return;
  }
  if (window.Notification.permission !== 'granted') return;
  // Only pop an OS/browser notification when the tab is backgrounded so we don't double-notify
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;

  const show = () => {
    try {
      new window.Notification(title, {
        body: body ?? undefined,
        icon: '/icon-192.png',
      });
    } catch {
      // Some mobile Safari contexts disallow direct `new Notification()`
    }
  };

  // With Web Push enabled the service worker already shows this alert, so don't pop a second one
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    show();
    return;
  }
  void navigator.serviceWorker
    .getRegistration('/')
    .then((reg) => reg?.pushManager?.getSubscription() ?? null)
    .then((sub) => {
      if (!sub) show();
    })
    .catch(show);
}
