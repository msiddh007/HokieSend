from fastapi import APIRouter, Depends, status, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.schemas import RouteCreate
from backend.utils.security import require_permission

router = APIRouter(prefix="/routes", tags=["Routes"])

# get all active routes from the database
@router.get("/active")
def read_active_routes(db: Session = Depends(get_db)):
    result = db.execute(
        text("SELECT * FROM routes WHERE is_active = TRUE ORDER BY COALESCE(wall_x, 0.5) ASC, route_id ASC")
    )

    routes = [dict(row._mapping) for row in result]

    return {
        "message": "Active Routes Sent.",
        "routes": routes
    }

# Inserts a new route to be displayed onto the wall.
@router.post("", status_code=status.HTTP_201_CREATED)
def insert_route(
    route: RouteCreate, 
    db: Session = Depends(get_db),
    current_user: dict = Depends(require_permission("Admin"))):

    # try to insert a new route into the database
    try:  
        # query used to insert into the database
        query = text(
            "INSERT INTO routes (difficulty, color, wall_x, wall_y, wall_section) "
            "VALUES (:difficulty, :color, :wall_x, :wall_y, :wall_section) "
            "RETURNING *"
        )

        result = db.execute(
            query,
            {
                "difficulty": route.difficulty,
                "color": route.color,
                "wall_x": route.wall_x,
                "wall_y": route.wall_y,
                "wall_section": route.wall_section,
            },
        ).fetchone()
        db.commit()

        inserted_route = dict(result._mapping) if result else None

        return {
            "message": "Route added successfully!",
            "route": inserted_route,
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

# deactivates a specific route_id to not be displayed on the wall anymore.
@router.patch("/{route_id}/deactivate", status_code=status.HTTP_200_OK)
def deactivate_route(
    route_id: int, 
    db: Session = Depends(get_db),
    current_user: dict = Depends(require_permission("Admin"))):

    try:
        check_query = text("SELECT * FROM routes WHERE route_id = :route_id")

        result = db.execute(
            check_query, {"route_id": route_id}
        ).fetchone()

        if not result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Route with ID {route_id} was not found."
            )

        update_query = text("UPDATE routes SET is_active = FALSE WHERE route_id = :route_id")

        result = db.execute(
            update_query, {"route_id": route_id}
        )

        db.commit()

        return {
            "message": f"Route {route_id} has been successfully deactivated.",
            "route": f"{route_id}"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print(f"Error deactivating route: {route_id}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database/Server error: {str(e)}"
        )

# update a route and activate it to be displayed back on the wall.
@router.patch("/{route_id}/activate", status_code=status.HTTP_200_OK)
def activate_route(
    route_id: int, 
    db: Session = Depends(get_db),
    current_user: dict = Depends(require_permission("Admin"))):

    try:
        check_query = text("SELECT * FROM routes WHERE route_id = :route_id")

        result = db.execute(
            check_query, {"route_id": route_id}
        ).fetchone()

        if not result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Route with ID {route_id} was not found."
            )

        update_query = text("UPDATE routes SET is_active = TRUE WHERE route_id = :route_id")

        result = db.execute(
            update_query, {"route_id": route_id}
        )
        db.commit()

        return {
            "message": f"Route {route_id} has been successfully activated.",
            "route": f"{route_id}"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print(f"Error activating route: {route_id}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database/Server error: {str(e)}"
        )
    

