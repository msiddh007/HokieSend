import logging
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.routers.notifications import create_and_push_notification
from backend.utils import storage
from backend.utils.schemas import CommentCreate, PostCreate, VideoUploadRequest
from backend.utils.security import get_current_user

router = APIRouter(prefix="/posts", tags=["Posts"])
logger = logging.getLogger(__name__)

# SQL condition: is the post (p) by author (u) visible to :me?
#  - your own posts
#  - public posts, unless the author is private and you aren't an approved follower
#  - friends-only posts, only when you and the author follow each other
VISIBLE_TO_ME_SQL = """
    (
        p.user_id = :me
        OR (
            p.visibility = 'public'
            AND (
                NOT u.is_private
                OR EXISTS (
                    SELECT 1 FROM follows f
                    WHERE f.follower_id = :me AND f.followee_id = p.user_id AND f.status = 'accepted'
                )
            )
        )
        OR (
            p.visibility = 'friends'
            AND EXISTS (
                SELECT 1 FROM follows f
                WHERE f.follower_id = :me AND f.followee_id = p.user_id AND f.status = 'accepted'
            )
            AND EXISTS (
                SELECT 1 FROM follows f
                WHERE f.follower_id = p.user_id AND f.followee_id = :me AND f.status = 'accepted'
            )
        )
    )
"""

# SQL condition: the post's author and :me follow each other
MUTUAL_WITH_ME_SQL = """
    EXISTS (
        SELECT 1 FROM follows f
        WHERE f.follower_id = :me AND f.followee_id = p.user_id AND f.status = 'accepted'
    )
    AND EXISTS (
        SELECT 1 FROM follows f
        WHERE f.follower_id = p.user_id AND f.followee_id = :me AND f.status = 'accepted'
    )
"""

POST_SELECT_SQL = """
    SELECT
        p.post_id,
        p.caption,
        p.visibility,
        p.created_at,
        p.video_key,
        u.user_id AS author_id,
        u.name AS author_name,
        u.is_private AS author_is_private,
        r.route_id,
        r.color AS route_color,
        r.difficulty AS route_difficulty,
        r.wall_section AS route_wall_section,
        (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.post_id) AS comment_count
    FROM posts p
    JOIN users u ON u.user_id = p.user_id
    LEFT JOIN routes r ON r.route_id = p.route_id
"""

def _format_post(row, me) -> dict:
    data = dict(row._mapping)
    return {
        "post_id": data["post_id"],
        "caption": data["caption"],
        "visibility": data["visibility"],
        "created_at": data["created_at"],
        "comment_count": data["comment_count"],
        # signed link, only built for posts this user may see; expires after storage.PLAYBACK_URL_SECONDS
        "video_url": storage.create_playback_url(data["video_key"]),
        "is_mine": str(data["author_id"]) == str(me),
        "author": {
            "user_id": data["author_id"],
            "name": data["author_name"],
            "is_private": data["author_is_private"],
        },
        "route": None if data["route_id"] is None else {
            "route_id": data["route_id"],
            "color": data["route_color"],
            "difficulty": data["route_difficulty"],
            "wall_section": data["route_wall_section"],
        },
    }

# Loads one post if the current user is allowed to see it. Hidden posts look like missing ones,
# so the existence of a friends-only post isn't leaked.
def _get_visible_post(db: Session, post_id: int, me) -> dict:
    row = db.execute(
        text(POST_SELECT_SQL + f" WHERE p.post_id = :id AND {VISIBLE_TO_ME_SQL}"),
        {"id": post_id, "me": str(me)}
    ).fetchone()

    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Post not found.")
    return _format_post(row, me)

# The feed: newest first, only posts the current user can see.
#  scope=all      every visible post (the general feed)
#  scope=friends  posts by you and your friends (people you follow who follow you back)
# Optionally narrowed to one climb with route_id. Pass before=<post_id> to load older posts.
@router.get("")
def get_feed(
    scope: Literal["all", "friends"] = "all",
    route_id: Optional[int] = None,
    before: Optional[int] = Query(default=None, ge=1),
    limit: int = Query(default=30, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]

    conditions = [VISIBLE_TO_ME_SQL]
    params = {"me": str(me), "limit": limit}

    if scope == "friends":
        conditions.append(f"(p.user_id = :me OR ({MUTUAL_WITH_ME_SQL}))")
    if route_id is not None:
        conditions.append("p.route_id = :route_id")
        params["route_id"] = route_id
    if before is not None:
        conditions.append("p.post_id < :before")
        params["before"] = before

    result = db.execute(
        text(POST_SELECT_SQL + " WHERE " + " AND ".join(conditions) + " ORDER BY p.post_id DESC LIMIT :limit"),
        params
    ).fetchall()

    return {"posts": [_format_post(row, me) for row in result]}

def _require_storage():
    if not storage.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Video uploads aren't set up on this server.",
        )

def _storage_unavailable() -> HTTPException:
    logger.exception("Video storage request failed")
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Video storage is unavailable right now. Try again later.",
    )

# Step 1 of posting a video: get a signed URL, then PUT the file there with the same Content-Type.
# Step 2: create the post with the returned video_key.
@router.post("/video-upload-url", status_code=status.HTTP_201_CREATED)
def create_video_upload_url(
    payload: VideoUploadRequest,
    current_user: dict = Depends(get_current_user)):
    _require_storage()
    key = storage.new_video_key(current_user["user_id"], payload.content_type)
    try:
        upload_url = storage.create_upload_url(key, payload.content_type)
    except (storage.StorageNotConfigured, BotoCoreError, ClientError):
        raise _storage_unavailable()
    return {
        "video_key": key,
        "upload_url": upload_url,
        "expires_in": storage.UPLOAD_URL_SECONDS,
        "max_bytes": storage.MAX_VIDEO_BYTES,
    }

# Checks an uploaded video before a post points at it
def _check_uploaded_video(db: Session, key: str, me) -> None:
    _require_storage()
    if not storage.is_own_video_key(key, me):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That video upload isn't yours.")

    in_use = db.execute(text("SELECT 1 FROM posts WHERE video_key = :key"), {"key": key}).fetchone()
    if in_use is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="That video is already on a post.")

    try:
        info = storage.get_video_info(key)
    except (storage.StorageNotConfigured, BotoCoreError, ClientError):
        raise _storage_unavailable()
    if info is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The video hasn't finished uploading.")
    if info["size"] > storage.MAX_VIDEO_BYTES or info["content_type"] not in storage.VIDEO_TYPES:
        storage.delete_video(key)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Videos must be MP4 or MOV files under 100 MB.",
        )

    # the app reports the length when it asks to upload, but only the file itself can be trusted
    try:
        duration = storage.get_video_duration(key, info["size"])
    except (storage.StorageNotConfigured, BotoCoreError, ClientError):
        raise _storage_unavailable()
    if duration is None:
        storage.delete_video(key)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Couldn't read that video file.")
    if duration > storage.MAX_VIDEO_SECONDS + storage.DURATION_TOLERANCE_SECONDS:
        storage.delete_video(key)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Videos can be at most {storage.MAX_VIDEO_SECONDS} seconds long.",
        )

# Create a post about a climb, optionally with a video uploaded through /posts/video-upload-url
@router.post("", status_code=status.HTTP_201_CREATED)
def create_post(
    payload: PostCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]

    route = db.execute(
        text("SELECT 1 FROM routes WHERE route_id = :id"), {"id": payload.route_id}
    ).fetchone()
    if route is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That climb doesn't exist.")

    if payload.video_key:
        _check_uploaded_video(db, payload.video_key, me)

    try:
        new_id = db.execute(
            text("""
                INSERT INTO posts (user_id, route_id, caption, visibility, video_key)
                VALUES (:me, :route_id, :caption, :visibility, :video_key)
                RETURNING post_id
            """),
            {
                "me": str(me),
                "route_id": payload.route_id,
                "caption": payload.caption or None,
                "visibility": payload.visibility,
                "video_key": payload.video_key or None,
            }
        ).scalar_one()
        db.commit()
    except IntegrityError as e:
        db.rollback()
        # a concurrent request attached this video between the check and the insert
        if payload.video_key and "posts_video_key_key" in str(e.orig):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="That video is already on a post.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    return {"message": "Posted.", "post": _get_visible_post(db, new_id, me)}

@router.get("/{post_id}")
def get_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    return {"post": _get_visible_post(db, post_id, current_user["user_id"])}

# Delete your own post (its comments and video go with it)
@router.delete("/{post_id}")
def delete_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    post = _get_visible_post(db, post_id, current_user["user_id"])
    if not post["is_mine"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only delete your own posts.")

    video_key = db.execute(
        text("DELETE FROM posts WHERE post_id = :id RETURNING video_key"), {"id": post_id}
    ).scalar_one_or_none()
    db.commit()
    storage.delete_video(video_key)
    return {"message": "Post deleted."}

# Comments on a post, oldest first. Anyone who can see the post can read them.
@router.get("/{post_id}/comments")
def get_comments(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    post = _get_visible_post(db, post_id, me)

    result = db.execute(
        text("""
            SELECT c.comment_id, c.body, c.created_at, u.user_id AS author_id, u.name AS author_name
            FROM post_comments c
            JOIN users u ON u.user_id = c.user_id
            WHERE c.post_id = :id
            ORDER BY c.comment_id ASC
        """),
        {"id": post_id}
    ).fetchall()

    comments = []
    for row in result:
        data = dict(row._mapping)
        comments.append({
            "comment_id": data["comment_id"],
            "body": data["body"],
            "created_at": data["created_at"],
            "author": {"user_id": data["author_id"], "name": data["author_name"]},
            # you can delete your own comments, and the post's author can delete any comment on their post
            "can_delete": str(data["author_id"]) == str(me) or post["is_mine"],
        })

    return {"post": post, "comments": comments}

# Comment on a post you can see
@router.post("/{post_id}/comments", status_code=status.HTTP_201_CREATED)
def add_comment(
    post_id: int,
    payload: CommentCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    post = _get_visible_post(db, post_id, me)

    try:
        row = db.execute(
            text("""
                INSERT INTO post_comments (post_id, user_id, body)
                VALUES (:post_id, :me, :body)
                RETURNING comment_id, body, created_at
            """),
            {"post_id": post_id, "me": str(me), "body": payload.body}
        ).fetchone()
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    data = dict(row._mapping)
    post_author_id = str(post["author"]["user_id"])
    if post_author_id != str(me):
        preview = payload.body.strip()
        if len(preview) > 120:
            preview = preview[:117] + "..."
        create_and_push_notification(
            db,
            recipient_id=post_author_id,
            actor_id=str(me),
            actor_name=current_user["name"],
            actor_is_private=bool(current_user.get("is_private", False)),
            notif_type="comment",
            title=f"{current_user['name']} commented on your post",
            body=preview,
            post_id=post_id,
        )

    return {
        "comment": {
            "comment_id": data["comment_id"],
            "body": data["body"],
            "created_at": data["created_at"],
            "author": {"user_id": me, "name": current_user["name"]},
            "can_delete": True,
        }
    }

# Delete a comment: its author, or the author of the post it's on
@router.delete("/{post_id}/comments/{comment_id}")
def delete_comment(
    post_id: int,
    comment_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    post = _get_visible_post(db, post_id, me)

    comment = db.execute(
        text("SELECT user_id FROM post_comments WHERE comment_id = :cid AND post_id = :pid"),
        {"cid": comment_id, "pid": post_id}
    ).fetchone()
    if comment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found.")
    if str(comment.user_id) != str(me) and not post["is_mine"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can't delete this comment.")

    db.execute(text("DELETE FROM post_comments WHERE comment_id = :cid"), {"cid": comment_id})
    db.commit()
    return {"message": "Comment deleted."}
