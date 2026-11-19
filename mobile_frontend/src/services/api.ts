import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type {
  ActiveRoutesResponse,
  AiCoachFeedback,
  AuthResponse,
  ClimbRoute,
  ConversationListResponse,
  ConversationSummary,
  CreatePostPayload,
  CreateRoutePayload,
  CreateSendPayload,
  DirectMessage,
  FollowStatus,
  LoggedSend,
  NotificationListResponse,
  Post,
  PostComment,
  User,
  UserProfile,
  UserSummary,
  VideoContentType,
  VideoUploadTicket,
} from '@/types';

/**
 * Resolves the FastAPI backend URL across Expo Go, simulators, emulators, and web.
 * Can be overridden anytime via EXPO_PUBLIC_API_URL in .env.
 */
function resolveApiBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }

  // On web/PWA: if accessed from a phone or remote host, route through the current origin
  // (proxied by Metro in dev or reverse-proxy/Ingress on the VT cluster)
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const { hostname, origin } = window.location;
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return origin;
    }
    return 'http://localhost:8000';
  }

  // On physical devices or Expo Go, extract the dev machine's host from Expo Constants
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri && Platform.OS !== 'web') {
    const host = hostUri.split(':')[0];
    if (host) {
      // When using `expo start --tunnel`, route API calls through the same tunnel (proxied by metro.config.js to :8000)
      if (host.endsWith('.exp.direct') || host.endsWith('.on.expo.app') || host.includes('ngrok')) {
        return `http://${hostUri}`;
      }
      return `http://${host}:8000`;
    }
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8000';
  }

  return 'http://localhost:8000';
}

export const API_BASE_URL = resolveApiBaseUrl();

const ACCESS_TOKEN_KEY = 'hokiesend_access_token';
const REFRESH_TOKEN_KEY = 'hokiesend_refresh_token';
const USER_KEY = 'hokiesend_user';

let memoryAccessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let memoryUser: User | null = null;

interface SecureStoreLike {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

/**
 * Dynamically loads expo-secure-store on native iOS/Android when installed,
 * so tokens are persisted in the OS Keychain / Keystore.
 */
function getNativeSecureStore(): SecureStoreLike | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store') as SecureStoreLike;
  } catch {
    return null;
  }
}

function canUseWebStorage(): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && !!window.localStorage;
}

export function getAuthToken(): string | null {
  if (memoryAccessToken) return memoryAccessToken;
  if (canUseWebStorage()) {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  }
  return null;
}

export function getRefreshToken(): string | null {
  if (memoryRefreshToken) return memoryRefreshToken;
  if (canUseWebStorage()) {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  }
  return null;
}

export async function saveAuthSession(
  accessToken: string,
  refreshToken: string,
  user: User
): Promise<void> {
  memoryAccessToken = accessToken;
  memoryRefreshToken = refreshToken;
  memoryUser = user;

  if (canUseWebStorage()) {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
    return;
  }

  const secureStore = getNativeSecureStore();
  if (secureStore) {
    await Promise.all([
      secureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken),
      secureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken),
      secureStore.setItemAsync(USER_KEY, JSON.stringify(user)),
    ]);
  }
}

export async function clearAuthSession(): Promise<void> {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  memoryUser = null;

  if (canUseWebStorage()) {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
    return;
  }

  const secureStore = getNativeSecureStore();
  if (secureStore) {
    await Promise.all([
      secureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
      secureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
      secureStore.deleteItemAsync(USER_KEY),
    ]);
  }
}

export async function loadStoredSession(): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
}> {
  if (canUseWebStorage()) {
    const accessToken = window.localStorage.getItem(ACCESS_TOKEN_KEY);
    const refreshToken = window.localStorage.getItem(REFRESH_TOKEN_KEY);
    const rawUser = window.localStorage.getItem(USER_KEY);
    let user: User | null = null;
    if (rawUser) {
      try {
        user = JSON.parse(rawUser) as User;
      } catch {
        user = null;
      }
    }
    memoryAccessToken = accessToken;
    memoryRefreshToken = refreshToken;
    memoryUser = user;
    return { accessToken, refreshToken, user };
  }

  const secureStore = getNativeSecureStore();
  if (secureStore) {
    const [accessToken, refreshToken, rawUser] = await Promise.all([
      secureStore.getItemAsync(ACCESS_TOKEN_KEY),
      secureStore.getItemAsync(REFRESH_TOKEN_KEY),
      secureStore.getItemAsync(USER_KEY),
    ]);
    let user: User | null = null;
    if (rawUser) {
      try {
        user = JSON.parse(rawUser) as User;
      } catch {
        user = null;
      }
    }
    memoryAccessToken = accessToken;
    memoryRefreshToken = refreshToken;
    memoryUser = user;
    return { accessToken, refreshToken, user };
  }

  return {
    accessToken: memoryAccessToken,
    refreshToken: memoryRefreshToken,
    user: memoryUser,
  };
}

function parseErrorDetail(detail: unknown): string {
  if (typeof detail === 'string') {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0];
    if (first && typeof first === 'object' && 'msg' in first) {
      return String((first as { msg: unknown }).msg).replace(/^Value error,\s*/i, '');
    }
  }
  return 'Something went wrong. Please check your details and try again.';
}

let refreshPromise: Promise<AuthResponse | null> | null = null;

export async function attemptTokenRefresh(): Promise<AuthResponse | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/users/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!response.ok) {
        await clearAuthSession();
        return null;
      }

      const data = (await response.json()) as AuthResponse;
      await saveAuthSession(data.access_token, data.refresh_token, data.user);
      return data;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  retryOnUnauthorized = true
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Unable to reach the HokieSend server (${API_BASE_URL}). Make sure the FastAPI backend is running.`
    );
  }

  // If the 15-minute access_token expired, silently exchange the refresh_token and retry once
  if (
    response.status === 401 &&
    retryOnUnauthorized &&
    endpoint !== '/users/login' &&
    endpoint !== '/users/refresh'
  ) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return request<T>(endpoint, options, false);
    }
  }

  if (!response.ok) {
    let errorMessage = `Request failed (${response.status})`;
    try {
      const errorData = await response.json();
      if (errorData?.detail) {
        errorMessage = parseErrorDetail(errorData.detail);
      } else if (errorData?.message) {
        errorMessage = String(errorData.message);
      }
    } catch {
      // keep fallback status error
    }
    throw new Error(errorMessage);
  }

  return response.json() as Promise<T>;
}

export const api = {
  auth: {
    async register(name: string, email: string, password: string): Promise<AuthResponse> {
      return request<AuthResponse>('/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
        }),
      });
    },

    async login(email: string, password: string): Promise<AuthResponse> {
      const formBody = new URLSearchParams();
      formBody.append('username', email.trim().toLowerCase());
      formBody.append('password', password);

      return request<AuthResponse>('/users/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
      });
    },

    async refresh(refreshToken: string): Promise<AuthResponse> {
      return request<AuthResponse>('/users/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
    },

    async getCurrentUser(): Promise<User> {
      return request<User>('/users/me');
    },
  },

  routes: {
    async getActive(): Promise<ActiveRoutesResponse> {
      return request<ActiveRoutesResponse>('/routes/active');
    },

    async create(
      payload: CreateRoutePayload
    ): Promise<{ message: string; route?: ClimbRoute }> {
      return request<{ message: string; route?: ClimbRoute }>('/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
  },
  
  sends: {
    async list(): Promise<{ user_id: string; sends: LoggedSend[] }> {
      return request<{ user_id: string; sends: LoggedSend[] }>('/sends');
    },

    async create(
      payload: CreateSendPayload
    ): Promise<{ message: string; send?: unknown }> {
      return request<{ message: string; send?: unknown }>('/sends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
  },

  aiCoach: {
    async getFeedback(): Promise<{ ai_feedback: AiCoachFeedback | null }> {
      return request<{ ai_feedback: AiCoachFeedback | null }>('/ai/');
    },

    async generateFeedback(): Promise<{
      ai_feedback: AiCoachFeedback | null;
      recent_climbs: LoggedSend[];
    }> {
      return request<{
        ai_feedback: AiCoachFeedback | null;
        recent_climbs: LoggedSend[];
      }>('/ai/', {
        method: 'POST',
      });
    },
  },

  users: {
    async search(query: string): Promise<{ users: UserSummary[] }> {
      return request<{ users: UserSummary[] }>(
        `/users/search?q=${encodeURIComponent(query.trim())}`
      );
    },

    async profile(userId: string): Promise<UserProfile> {
      return request<UserProfile>(`/users/${userId}/profile`);
    },

    async setPrivacy(isPrivate: boolean): Promise<{ message: string; is_private: boolean }> {
      return request<{ message: string; is_private: boolean }>('/users/me/privacy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_private: isPrivate }),
      });
    },
  },

  follows: {
    async follow(userId: string): Promise<{ message: string; follow_status: FollowStatus }> {
      return request<{ message: string; follow_status: FollowStatus }>(`/follows/${userId}`, {
        method: 'POST',
      });
    },

    async unfollow(userId: string): Promise<{ message: string; follow_status: FollowStatus }> {
      return request<{ message: string; follow_status: FollowStatus }>(`/follows/${userId}`, {
        method: 'DELETE',
      });
    },

    async requests(): Promise<{ requests: UserSummary[] }> {
      return request<{ requests: UserSummary[] }>('/follows/requests');
    },

    async accept(followerId: string): Promise<{ message: string }> {
      return request<{ message: string }>(`/follows/requests/${followerId}/accept`, {
        method: 'POST',
      });
    },

    async decline(followerId: string): Promise<{ message: string }> {
      return request<{ message: string }>(`/follows/requests/${followerId}`, {
        method: 'DELETE',
      });
    },

    async followers(userId: string): Promise<{ followers: UserSummary[] }> {
      return request<{ followers: UserSummary[] }>(`/follows/${userId}/followers`);
    },

    async following(userId: string): Promise<{ following: UserSummary[] }> {
      return request<{ following: UserSummary[] }>(`/follows/${userId}/following`);
    },
  },

  messages: {
    async list(box: 'inbox' | 'requests' = 'inbox'): Promise<ConversationListResponse> {
      return request<ConversationListResponse>(`/messages/conversations?box=${box}`);
    },

    async open(userId: string): Promise<{ conversation: ConversationSummary }> {
      return request<{ conversation: ConversationSummary }>('/messages/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId }),
      });
    },

    /** Pass `afterMessageId` to poll for only messages newer than the last one already shown. */
    async thread(
      conversationId: number,
      afterMessageId?: number
    ): Promise<{ conversation: ConversationSummary; messages: DirectMessage[] }> {
      const query = afterMessageId !== undefined ? `?after=${afterMessageId}` : '';
      return request<{ conversation: ConversationSummary; messages: DirectMessage[] }>(
        `/messages/conversations/${conversationId}${query}`
      );
    },

    async send(conversationId: number, body: string): Promise<{ message: DirectMessage }> {
      return request<{ message: DirectMessage }>(`/messages/conversations/${conversationId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      });
    },

    async accept(conversationId: number): Promise<{ message: string }> {
      return request<{ message: string }>(
        `/messages/conversations/${conversationId}/accept`,
        { method: 'POST' }
      );
    },

    async markRead(conversationId: number): Promise<{ message: string }> {
      return request<{ message: string }>(
        `/messages/conversations/${conversationId}/read`,
        { method: 'POST' }
      );
    },

    async remove(conversationId: number): Promise<{ message: string }> {
      return request<{ message: string }>(`/messages/conversations/${conversationId}`, {
        method: 'DELETE',
      });
    },
  },

  notifications: {
    async list(limit = 40): Promise<NotificationListResponse> {
      return request<NotificationListResponse>(`/notifications?limit=${limit}`);
    },

    async markRead(notificationId: number): Promise<{ message: string }> {
      return request<{ message: string }>(`/notifications/${notificationId}/read`, {
        method: 'POST',
      });
    },

    async markAllRead(): Promise<{ message: string }> {
      return request<{ message: string }>('/notifications/read-all', {
        method: 'POST',
      });
    },

    async getVapidPublicKey(): Promise<{ public_key: string }> {
      return request<{ public_key: string }>('/notifications/vapid-public-key');
    },

    async subscribePush(payload: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
    }): Promise<{ message: string }> {
      return request<{ message: string }>('/notifications/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },

    async unsubscribePush(endpoint: string): Promise<{ message: string }> {
      return request<{ message: string }>('/notifications/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      });
    },
  },

  posts: {
    /** Newest first. `friends` = you and people you follow who follow you back. */
    async feed(options: {
      scope?: 'all' | 'friends';
      routeId?: number | null;
      before?: number;
    } = {}): Promise<{ posts: Post[] }> {
      const params = new URLSearchParams();
      params.set('scope', options.scope ?? 'all');
      if (options.routeId != null) params.set('route_id', String(options.routeId));
      if (options.before !== undefined) params.set('before', String(options.before));
      return request<{ posts: Post[] }>(`/posts?${params.toString()}`);
    },

    async create(payload: CreatePostPayload): Promise<{ message: string; post: Post }> {
      return request<{ message: string; post: Post }>('/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },

    /**
     * Step 1 of posting a video: get a signed URL to upload the file to (see uploadVideo in
     * services/video-upload), then pass the returned video_key to create().
     */
    async videoUploadUrl(payload: {
      content_type: VideoContentType;
      size_bytes: number;
      duration_seconds: number;
    }): Promise<VideoUploadTicket> {
      return request<VideoUploadTicket>('/posts/video-upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },

    async remove(postId: number): Promise<{ message: string }> {
      return request<{ message: string }>(`/posts/${postId}`, { method: 'DELETE' });
    },

    async comments(postId: number): Promise<{ post: Post; comments: PostComment[] }> {
      return request<{ post: Post; comments: PostComment[] }>(`/posts/${postId}/comments`);
    },

    async addComment(postId: number, body: string): Promise<{ comment: PostComment }> {
      return request<{ comment: PostComment }>(`/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      });
    },

    async removeComment(postId: number, commentId: number): Promise<{ message: string }> {
      return request<{ message: string }>(`/posts/${postId}/comments/${commentId}`, {
        method: 'DELETE',
      });
    },
  },
};
