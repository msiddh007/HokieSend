import jwt
import os
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.schemas import UserCreate, UserLogin, TokenRefresh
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
                    "role": row["permission"]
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
            "role": user["permission"]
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
        },
    }


