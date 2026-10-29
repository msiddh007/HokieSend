from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

# returns the follow relationship from follower -> followee: 'none', 'pending', or 'following'
def get_follow_status(db: Session, follower_id, followee_id) -> str:
    row = db.execute(
        text("SELECT status FROM follows WHERE follower_id = :follower AND followee_id = :followee"),
        {"follower": str(follower_id), "followee": str(followee_id)}
    ).fetchone()

    if row is None:
        return "none"
    return "following" if row.status == "accepted" else "pending"

# grabs a user row by id, raising a 404 if they don't exist
def get_user_or_404(db: Session, user_id) -> dict:
    row = db.execute(
        text("SELECT user_id, name, email, permission, is_private FROM users WHERE user_id = :id"),
        {"id": str(user_id)}
    ).fetchone()

    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return dict(row._mapping)

# a viewer can see a profile's details if it's their own, it's public, or they are an approved follower
def can_view_profile(db: Session, viewer_id, target: dict) -> bool:
    if str(viewer_id) == str(target["user_id"]) or not target["is_private"]:
        return True
    return get_follow_status(db, viewer_id, target["user_id"]) == "following"
