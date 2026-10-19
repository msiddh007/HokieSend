import bcrypt
import os
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from dotenv import load_dotenv
from datetime import datetime, timedelta, timezone

load_dotenv()

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/users/login")

SECRET_KEY = os.getenv("SECRET_KEY")
ALGORITHM = "HS256"

# creates an access_token as well as a refresh token
def create_tokens(user_id: str | int):
    # get the current time
    now = datetime.now(timezone.utc)
    sub = str(user_id)

    # create the payloads
    access_payload = {
        "sub": sub,
        "token_type": "access",
        "exp": now + timedelta(minutes=15),
        "iat": now
    }
    refresh_payload = {
        "sub": sub,
        "token_type": "refresh",
        "exp": now + timedelta(days=30),
        "iat": now
    }

    # create the access token
    access_token = jwt.encode(access_payload, SECRET_KEY, algorithm=ALGORITHM)
    # create the refresh token
    refresh_token = jwt.encode(refresh_payload, SECRET_KEY, algorithm=ALGORITHM)

    # returns both access token fields
    return {
        "access_token": access_token,
        "refresh_token": refresh_token
    }

# hash the password to store into the database only using bcrypt
def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")

# verify if the plain password matches the hashed_password from database
def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))

# gets the current user based on the JWT token
def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    # try to decode the user from token
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        token_type = payload.get("token_type")
        if user_id is None or (token_type is not None and token_type != "access"):
            raise credentials_exception
    except jwt.PyJWTError:
        raise credentials_exception

    result = db.execute(
        text("SELECT * FROM users WHERE user_id = :id"), {"id": str(user_id)}
    ).fetchone()

    if result is None:
        raise credentials_exception
    
    # return user data 
    return dict(result._mapping)

# validates a refresh token and returns the corresponding user record
def verify_refresh_token(refresh_token: str, db: Session):
    refresh_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired refresh token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(refresh_token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        token_type = payload.get("token_type")
        if user_id is None or token_type != "refresh":
            raise refresh_exception
    except jwt.PyJWTError:
        raise refresh_exception

    result = db.execute(
        text("SELECT * FROM users WHERE user_id = :id"), {"id": str(user_id)}
    ).fetchone()

    if result is None:
        raise refresh_exception

    return dict(result._mapping)


# Function that securely blocks specific database functions depending on the permissions of the user.
# Setting this to "Admin" locks down a specific api call to only Admin users, not Climbers.
def require_permission(required_permission: str):
    def role_dependency(current_user: dict = Depends(get_current_user)):
        user_perm = current_user.get("permission") or current_user.get("role") or ""
        if str(user_perm).strip().lower() != required_permission.strip().lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"You do not have the required permissions to perform this action. Required: '{required_permission}', but current user has: '{user_perm}'."
            )
        return current_user
    return role_dependency
