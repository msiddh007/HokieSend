export interface User {
  user_id: string;
  name: string;
  email: string;
  role: string;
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


