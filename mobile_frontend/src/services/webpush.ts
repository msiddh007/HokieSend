import { Platform } from 'react-native';

import { api } from '@/services/api';

export type WebPushStatus =
  | 'enabled'
  | 'available'
  | 'ios-needs-install'
  | 'denied'
  | 'unsupported';

function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function getWebPushStatus(): Promise<WebPushStatus> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return 'unsupported';
  }

  // On iPhone/iPad Safari, Web Push only works once installed to the Home Screen (iOS 16.4+)
  if (isIosBrowser() && !isStandalonePwa()) {
    return 'ios-needs-install';
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported';
  }

  if (window.Notification.permission === 'denied') {
    return 'denied';
  }

  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub && window.Notification.permission === 'granted') {
      return 'enabled';
    }
  } catch {
    // fall through to available
  }

  return 'available';
}

export async function enableWebPush(): Promise<WebPushStatus> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return 'unsupported';
  }
  if (isIosBrowser() && !isStandalonePwa()) {
    return 'ios-needs-install';
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported';
  }

  const permission = await window.Notification.requestPermission();
  if (permission === 'denied') {
    return 'denied';
  }
  if (permission !== 'granted') {
    return 'available';
  }

  const reg = await getServiceWorkerRegistration();
  if (!reg) {
    throw new Error('Could not register the HokieSend notification service worker.');
  }

  await navigator.serviceWorker.ready;

  const { public_key: vapidPublicKey } = await api.notifications.getVapidPublicKey();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh || arrayBufferToBase64Url(sub.getKey('p256dh'));
  const auth = json.keys?.auth || arrayBufferToBase64Url(sub.getKey('auth'));

  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Browser did not return valid push encryption keys.');
  }

  await api.notifications.subscribePush({
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  });

  return 'enabled';
}

export async function disableWebPush(): Promise<void> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      await api.notifications.unsubscribePush(endpoint).catch(() => {});
    }
  } catch {
    // best-effort cleanup
  }
}

export async function syncExistingWebPushSubscription(): Promise<void> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return;
  }
  if (window.Notification.permission !== 'granted') return;

  try {
    const reg = await getServiceWorkerRegistration();
    if (!reg) return;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;

    const json = sub.toJSON();
    const p256dh = json.keys?.p256dh || arrayBufferToBase64Url(sub.getKey('p256dh'));
    const auth = json.keys?.auth || arrayBufferToBase64Url(sub.getKey('auth'));
    if (!sub.endpoint || !p256dh || !auth) return;

    await api.notifications.subscribePush({
      endpoint: sub.endpoint,
      keys: { p256dh, auth },
    });
  } catch {
    // best-effort background sync
  }
}
