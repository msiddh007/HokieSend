export interface User {
  user_id: string;
  name: string;
  email: string;
  role: string;
  is_private?: boolean;
}

export interface AuthResponse {
  message: string;
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

export type ClimbDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface ClimbRoute {
  route_id: number;
  created_date: string;
  is_active: boolean;
  difficulty: ClimbDifficulty | string;
  color: string;
  wall_x?: number | null;
  wall_y?: number | null;
  wall_section?: string | null;
}

export interface CreateRoutePayload {
  difficulty: ClimbDifficulty | string;
  color: string;
  wall_x?: number | null;
  wall_y?: number | null;
  wall_section?: string | null;
}

export interface ActiveRoutesResponse {
  message: string;
  routes: ClimbRoute[];
}

export interface CreateSendPayload {
  route_id: number;
  attempts: number;
  v_scale_rating: number;
}

export interface LoggedSend {
  send_id: number;
  attempts: number | null;
  v_scale_rating: number | null;
  climbed_date: string;
  route_id: number;
  difficulty: string;
  color: string;
  wall_section?: string | null;
}

export interface AiCoachFeedback {
  id: number;
  user_id: string;
  feedback_text: string;
  climbs_analyzed_count: number;
  created_at: string;
}

/** How the current user follows someone: not at all, requested (private account), or approved. */
export type FollowStatus = 'none' | 'pending' | 'following';

export interface UserSummary {
  user_id: string;
  name: string;
  is_private: boolean;
  follow_status?: FollowStatus;
}

export interface UserProfile {
  user_id: string;
  name: string;
  role: string;
  is_private: boolean;
  is_self: boolean;
  follower_count: number;
  following_count: number;
  follow_status: FollowStatus;
  follows_you: boolean;
  /** Both users follow each other — "friends". */
  is_mutual: boolean;
  /** False when the account is private and the current user isn't an approved follower. */
  can_view: boolean;
  sends: LoggedSend[] | null;
}

export interface ConversationSummary {
  conversation_id: number;
  /** A request waiting for the current user to accept (they're the recipient). */
  is_request: boolean;
  /** A request the current user sent that the other person hasn't accepted yet. */
  awaiting_acceptance: boolean;
  last_message_at: string;
  other_user: UserSummary;
  last_message: { body: string; sender_id: string } | null;
  unread_count: number;
}

export interface ConversationListResponse {
  conversations: ConversationSummary[];
  request_count: number;
  unread_total: number;
}

export interface DirectMessage {
  message_id: number;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}



/** Public posts go to the climb's general feed; friends-only posts go to mutual follows. */
export type PostVisibility = 'public' | 'friends';

export interface Post {
  post_id: number;
  caption: string | null;
  visibility: PostVisibility;
  created_at: string;
  comment_count: number;
  /** Signed link to the post's video, valid for an hour. null when the post has no video. */
  video_url: string | null;
  is_mine: boolean;
  author: { user_id: string; name: string; is_private: boolean };
  route: {
    route_id: number;
    color: string;
    difficulty: string;
    wall_section: string | null;
  } | null;
}

export interface PostComment {
  comment_id: number;
  body: string;
  created_at: string;
  author: { user_id: string; name: string };
  /** You wrote it, or it's on your post. */
  can_delete: boolean;
}

export interface CreatePostPayload {
  route_id: number;
  caption?: string;
  visibility: PostVisibility;
  /** From api.posts.videoUploadUrl, after the file has been uploaded. */
  video_key?: string;
}

export type VideoContentType = 'video/mp4' | 'video/quicktime';

export interface VideoUploadTicket {
  video_key: string;
  /** Signed URL to PUT the file to, with the same Content-Type. */
  upload_url: string;
  expires_in: number;
  max_bytes: number;
}

export type NotificationType =
  | 'message'
  | 'follow'
  | 'follow_request'
  | 'follow_accepted'
  | 'comment';

export interface NotificationItem {
  notification_id: number;
  type: NotificationType;
  title: string;
  body: string | null;
  conversation_id: number | null;
  post_id: number | null;
  is_read: boolean;
  created_at: string;
  actor: UserSummary;
}

export interface NotificationListResponse {
  notifications: NotificationItem[];
  unread_count: number;
}

export type RealtimeEvent =
  | { type: 'connected'; user_id: string }
  | { type: 'pong' }
  | {
      type: 'message.new';
      conversation_id: number;
      message: DirectMessage;
      sender: UserSummary;
      is_request: boolean;
    }
  | { type: 'conversation.updated'; conversation_id: number }
  | { type: 'notification.new'; notification: NotificationItem };
