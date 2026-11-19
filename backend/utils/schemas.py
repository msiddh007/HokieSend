from typing import Literal, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from backend.utils.storage import DURATION_TOLERANCE_SECONDS, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS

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

# toggles whether the current user's account is private (follows need approval)
class PrivacyUpdate(BaseModel):
    is_private: bool

# opens (or reuses) a 1-on-1 conversation with another user
class ConversationCreate(BaseModel):
    user_id: UUID

# a single direct message; surrounding whitespace is stripped before length is checked
class MessageCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    body: str = Field(min_length=1, max_length=2000)

# a post about a climb. Public posts go to the climb's general feed; friends-only posts go to mutual follows.
class PostCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    route_id: int
    caption: Optional[str] = Field(default=None, max_length=1000)
    visibility: Literal["public", "friends"] = "public"
    # key returned by POST /posts/video-upload-url, after the video has been uploaded
    video_key: Optional[str] = Field(default=None, max_length=200)

# asks for a signed URL to upload a post's video to. Size and length are checked again after upload.
class VideoUploadRequest(BaseModel):
    content_type: Literal["video/mp4", "video/quicktime"]
    size_bytes: int = Field(gt=0, le=MAX_VIDEO_BYTES)
    duration_seconds: float = Field(gt=0, le=MAX_VIDEO_SECONDS + DURATION_TOLERANCE_SECONDS)

# a comment on a post
class CommentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    body: str = Field(min_length=1, max_length=500)
