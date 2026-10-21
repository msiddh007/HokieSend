from typing import Optional
from pydantic import BaseModel, EmailStr

# user class that takes a name, email, and password from the frontend,
# ensuring it meets the correct format.
class UserCreate(BaseModel):
    name: str
    email: EmailStr
    password: str 

# login class that takes an email and password
class UserLogin(BaseModel):
    email: EmailStr
    password: str

# schema for refreshing an expired access token using a refresh token
class TokenRefresh(BaseModel):
    refresh_token: str

# route class that takes in the difficulty, color, and optional 3D wall coordinates from the frontend
class RouteCreate(BaseModel):
    difficulty: str
    color: str
    wall_x: Optional[float] = None
    wall_y: Optional[float] = None
    wall_section: Optional[str] = None

# send class that takes in the attempts and v_scale_rating.
class SendCreate(BaseModel):
    attempts: int
    v_scale_rating: int
    route_id: int