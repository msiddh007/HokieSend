from fastapi import APIRouter, Depends, status, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.schemas import SendCreate
from backend.utils.security import get_current_user

router = APIRouter(prefix="/sends", tags=["Sends"])

# Grabs all sends for a specific user. Ensure they are logged in
@router.get("")
def get_user_sends(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    try:
        # We select the send data AND pull in the matching route details using JOIN
        query = text("""
            SELECT 
                sends.send_id,
                sends.attempts,
                sends.v_scale_rating,
                sends.climbed_date,
                routes.route_id,
                routes.difficulty,
                routes.color,
                routes.wall_section
            FROM sends
            JOIN routes ON sends.route_id = routes.route_id
            WHERE sends.user_id = :user_id
            ORDER BY sends.climbed_date DESC, sends.send_id DESC
        """)

        result = db.execute(
            query, {"user_id": current_user["user_id"]}
        ).fetchall()

        sends = [dict(row._mapping) for row in result]

        return {
            "user_id": current_user["user_id"],
            "sends": sends
        }
    except Exception as e:
        print(f"Error fetching user sends: {e}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

# Add a new send for a specific user, passing in a route_id
@router.post("", status_code=status.HTTP_201_CREATED)
def insert_send(
    send: SendCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):

    user_id = current_user["user_id"]

    existing_send = db.execute(
        text("SELECT * FROM sends WHERE user_id = :user_id AND route_id = :route_id"),
        {"user_id": user_id, "route_id": send.route_id}
    ).fetchone()

    if existing_send:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You have already logged a send for this route!"
        )

    try:
        # 1. Added RETURNING * so Postgres gives us the inserted row back
        query = text("""
            INSERT INTO sends (user_id, route_id, attempts, v_scale_rating) 
            VALUES (:user_id, :route_id, :attempts, :v_scale) 
            RETURNING *;
        """)

        result = db.execute(
            query, 
            {
                "user_id": user_id, 
                "route_id": send.route_id, 
                "attempts": send.attempts, 
                "v_scale": send.v_scale_rating
            }
        ).fetchone()

        db.commit()

        # 2. Convert the row mapping to a clean Python dictionary for FastAPI JSON serialization
        new_send = dict(result._mapping) if result else None

        return {
            "message": "Logged send successfully.",
            "send": new_send
        }
    
    except Exception as e:
        db.rollback() 
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )




