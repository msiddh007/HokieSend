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
