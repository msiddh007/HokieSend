import jwt
import os
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.schemas import UserCreate, UserLogin, TokenRefresh, PrivacyUpdate
from backend.utils.social import get_follow_status, get_user_or_404, can_view_profile
from backend.utils.security import (
    hash_password,
    verify_password,
    get_current_user,
    create_tokens,
    verify_refresh_token,
)
from dotenv import load_dotenv

load_dotenv()

SECRET_KEY=os.getenv("SECRET_KEY")
ALGORITHM = "HS256"

# Prefix groups all paths in this file under /users
router = APIRouter(prefix="/users", tags=["Users"])

# Returns the current user based upon the JWT Token
@router.get("/me")
def get_user(current_user: dict = Depends(get_current_user)):
    return {
        "user_id": current_user["user_id"],
        "name": current_user["name"],
        "email": current_user["email"],
        "role": current_user["permission"],
        "is_private": current_user["is_private"],
    }

# INSERTING a new user into database
@router.post("", status_code=status.HTTP_201_CREATED)
def create_user(user: UserCreate, db: Session = Depends(get_db)):
    # check for a user that is already in the database
    existing_user = db.execute(
        text("SELECT * FROM users WHERE email = :email"), 
        {"email": user.email}
    ).fetchone()

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists."
        )

    try:
        # Hash the password securely
        hash_pass = hash_password(user.password)

        # The insertion query with RETURNING clause
        insert_query = text(
            "INSERT INTO users (name, email, hashed_password) "
            "VALUES (:name, :email, :hashed_password) "
            "RETURNING *"
        )

        result = db.execute(
            insert_query, {"name": user.name, "email": user.email, "hashed_password": hash_pass}
        ).fetchone()

        row = dict(result._mapping)
        db.commit()

        # send both access token and refresh tokens to the frontend
        tokens = create_tokens(row["user_id"])
        
        return {
                "message": "Account created successfully.",
                **tokens,
                "token_type": "bearer",
                "user": {
                    "user_id": row["user_id"],
                    "name": row["name"],
                    "email": row["email"],
                    "role": row["permission"],
                    "is_private": row["is_private"]
                }
        }
    
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print(f"Error creating user: {e}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database/Server error: {str(e)}"
        )

# tries to login a user: if credentials are correct, assign them an access_token.
@router.post("/login")
def login_user(
    form_data: OAuth2PasswordRequestForm = Depends(), 
    db: Session = Depends(get_db)):
    # find user by email
    result = db.execute(
        text("SELECT * FROM users WHERE email = :email"), {"email": form_data.username}
    ).fetchone()

    if not result:
        raise HTTPException(status_code=400, detail="Invalid email or password")

    # grab the user from the database
    user = dict(result._mapping)

    # verify that the password matches the hashed password in the database
    if not verify_password(form_data.password, user["hashed_password"]):
        raise HTTPException(status_code=400, detail="Invalid email or password")

    access_tokens = create_tokens(user["user_id"])

    return {
        "message": "Login successful.",
        **access_tokens,
        "token_type": "bearer",
        "user": {
            "user_id": user["user_id"],
            "name": user["name"],
            "email": user["email"],
            "role": user["permission"],
            "is_private": user["is_private"]
        }
    }

# exchanges a valid refresh_token for a new access_token and refresh_token pair
@router.post("/refresh")
def refresh_user_token(payload: TokenRefresh, db: Session = Depends(get_db)):
    user = verify_refresh_token(payload.refresh_token, db)
    tokens = create_tokens(user["user_id"])

    return {
        "message": "Token refreshed successfully.",
        **tokens,
        "token_type": "bearer",
        "user": {
            "user_id": user["user_id"],
            "name": user["name"],
            "email": user["email"],
            "role": user["permission"],
            "is_private": user["is_private"],
        },
    }

# Search climbers by name or email, returning how the current user follows each of them
@router.get("/search")
def search_users(
    q: str = Query(min_length=1, max_length=100),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    query = text("""
        SELECT
            users.user_id,
            users.name,
            users.is_private,
            follows.status AS follow_row_status
        FROM users
        LEFT JOIN follows
            ON follows.followee_id = users.user_id AND follows.follower_id = :me
        WHERE users.user_id <> :me
            AND (users.name ILIKE :pattern OR users.email ILIKE :pattern)
        ORDER BY users.name
        LIMIT 20
    """)

    result = db.execute(
        query, {"me": current_user["user_id"], "pattern": f"%{q.strip()}%"}
    ).fetchall()

    users = []
    for row in result:
        user = dict(row._mapping)
        follow_row_status = user.pop("follow_row_status")
        if follow_row_status is None:
            user["follow_status"] = "none"
        else:
            user["follow_status"] = "following" if follow_row_status == "accepted" else "pending"
        users.append(user)

    return {"users": users}

# Make the current user's account private or public.
# Going public approves every pending follow request, like Instagram.
@router.patch("/me/privacy")
def update_privacy(
    payload: PrivacyUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    try:
        db.execute(
            text("UPDATE users SET is_private = :is_private WHERE user_id = :me"),
            {"is_private": payload.is_private, "me": current_user["user_id"]}
        )

        if not payload.is_private:
            db.execute(
                text("UPDATE follows SET status = 'accepted' WHERE followee_id = :me AND status = 'pending'"),
                {"me": current_user["user_id"]}
            )

        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    return {
        "message": "Your account is now private." if payload.is_private else "Your account is now public.",
        "is_private": payload.is_private,
    }

# A climber's profile. Follower counts are always visible; sends are hidden on
# private accounts unless the current user is an approved follower.
@router.get("/{user_id}/profile")
def get_user_profile(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    target = get_user_or_404(db, user_id)
    me = current_user["user_id"]

    counts = db.execute(
        text("""
            SELECT
                (SELECT COUNT(*) FROM follows WHERE followee_id = :id AND status = 'accepted') AS follower_count,
                (SELECT COUNT(*) FROM follows WHERE follower_id = :id AND status = 'accepted') AS following_count
        """),
        {"id": str(user_id)}
    ).fetchone()

    is_self = str(me) == str(user_id)
    follow_status = "none" if is_self else get_follow_status(db, me, user_id)
    follows_you = (not is_self) and get_follow_status(db, user_id, me) == "following"
    can_view = can_view_profile(db, me, target)

    sends = None
    if can_view:
        result = db.execute(
            text("""
                SELECT
                    sends.send_id,
                    sends.attempts,
                    sends.v_scale_rating,
                    sends.climbed_date,
                    routes.route_id,
                    routes.difficulty,
                    routes.color
                FROM sends
                JOIN routes ON sends.route_id = routes.route_id
                WHERE sends.user_id = :id
                ORDER BY sends.climbed_date DESC, sends.send_id DESC
            """),
            {"id": str(user_id)}
        ).fetchall()
        sends = [dict(row._mapping) for row in result]

    return {
        "user_id": target["user_id"],
        "name": target["name"],
        "role": target["permission"],
        "is_private": target["is_private"],
        "is_self": is_self,
        "follower_count": counts.follower_count,
        "following_count": counts.following_count,
        "follow_status": follow_status,
        "follows_you": follows_you,
        "is_mutual": follow_status == "following" and follows_you,
        "can_view": can_view,
        "sends": sends,
    }
