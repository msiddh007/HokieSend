from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.routers.notifications import create_and_push_notification
from backend.utils.security import get_current_user
from backend.utils.social import get_follow_status, get_user_or_404, can_view_profile

router = APIRouter(prefix="/follows", tags=["Follows"])

# Pending follow requests sent to the current user (only private accounts receive these)
@router.get("/requests")
def get_follow_requests(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    result = db.execute(
        text("""
            SELECT users.user_id, users.name, users.is_private, follows.created_at
            FROM follows
            JOIN users ON users.user_id = follows.follower_id
            WHERE follows.followee_id = :me AND follows.status = 'pending'
            ORDER BY follows.created_at DESC
        """),
        {"me": current_user["user_id"]}
    ).fetchall()

    return {"requests": [dict(row._mapping) for row in result]}

# Approve a pending follow request from follower_id
@router.post("/requests/{follower_id}/accept")
def accept_follow_request(
    follower_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    result = db.execute(
        text("""
            UPDATE follows SET status = 'accepted'
            WHERE follower_id = :follower AND followee_id = :me AND status = 'pending'
            RETURNING follower_id
        """),
        {"follower": str(follower_id), "me": current_user["user_id"]}
    ).fetchone()

    if result is None:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Follow request not found.")

    db.commit()
    create_and_push_notification(
        db,
        recipient_id=str(follower_id),
        actor_id=str(current_user["user_id"]),
        actor_name=current_user["name"],
        actor_is_private=bool(current_user.get("is_private", False)),
        notif_type="follow_accepted",
        title=f"{current_user['name']} accepted your follow request",
        body="You can now view their sends and posts.",
    )
    return {"message": "Follow request accepted."}

# Decline a pending follow request from follower_id
@router.delete("/requests/{follower_id}")
def decline_follow_request(
    follower_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    db.execute(
        text("DELETE FROM follows WHERE follower_id = :follower AND followee_id = :me AND status = 'pending'"),
        {"follower": str(follower_id), "me": current_user["user_id"]}
    )
    db.commit()
    return {"message": "Follow request declined."}

# Follow a user. Public accounts are followed instantly; private accounts get a pending request.
@router.post("/{user_id}", status_code=status.HTTP_201_CREATED)
def follow_user(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]

    if str(me) == str(user_id):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You can't follow yourself.")

    target = get_user_or_404(db, user_id)
    new_status = "pending" if target["is_private"] else "accepted"

    try:
        # ON CONFLICT keeps an existing follow/request untouched so repeated taps are harmless
        inserted = db.execute(
            text("""
                INSERT INTO follows (follower_id, followee_id, status)
                VALUES (:me, :target, :status)
                ON CONFLICT (follower_id, followee_id) DO NOTHING
                RETURNING follower_id
            """),
            {"me": me, "target": str(user_id), "status": new_status}
        ).fetchone()
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    if inserted is not None:
        create_and_push_notification(
            db,
            recipient_id=str(user_id),
            actor_id=str(me),
            actor_name=current_user["name"],
            actor_is_private=bool(current_user.get("is_private", False)),
            notif_type="follow_request" if new_status == "pending" else "follow",
            title=(
                f"{current_user['name']} requested to follow you"
                if new_status == "pending"
                else f"{current_user['name']} started following you"
            ),
            body=(
                "Tap to review your follow requests."
                if new_status == "pending"
                else "Tap to view their climber profile."
            ),
        )

    follow_status = get_follow_status(db, me, user_id)
    return {
        "message": "Follow request sent." if follow_status == "pending" else f"You are now following {target['name']}.",
        "follow_status": follow_status,
    }

# Unfollow a user, or cancel a pending follow request
@router.delete("/{user_id}")
def unfollow_user(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    db.execute(
        text("DELETE FROM follows WHERE follower_id = :me AND followee_id = :target"),
        {"me": current_user["user_id"], "target": str(user_id)}
    )
    db.commit()
    return {"message": "Unfollowed.", "follow_status": "none"}

# Lists a user's approved followers or the users they follow, respecting private accounts
def _list_connections(db: Session, viewer_id, user_id: UUID, direction: str):
    target = get_user_or_404(db, user_id)
    if not can_view_profile(db, viewer_id, target):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is private.")

    # followers: rows pointing at the user; following: rows the user created
    match_col, other_col = ("followee_id", "follower_id") if direction == "followers" else ("follower_id", "followee_id")

    result = db.execute(
        text(f"""
            SELECT users.user_id, users.name, users.is_private
            FROM follows
            JOIN users ON users.user_id = follows.{other_col}
            WHERE follows.{match_col} = :id AND follows.status = 'accepted'
            ORDER BY users.name
        """),
        {"id": str(user_id)}
    ).fetchall()

    return {direction: [dict(row._mapping) for row in result]}

@router.get("/{user_id}/followers")
def get_followers(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    return _list_connections(db, current_user["user_id"], user_id, "followers")

@router.get("/{user_id}/following")
def get_following(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    return _list_connections(db, current_user["user_id"], user_id, "following")
