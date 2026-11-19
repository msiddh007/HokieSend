from fastapi import APIRouter, Depends, HTTPException, status
from google import genai
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.security import get_current_user
from backend.routers.sends import get_user_sends


router = APIRouter(prefix="/ai", tags=["AI_Feedback"])

GEMINI_FALLBACK_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite")


def _is_quota_or_rate_limit_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return (
        "429" in msg
        or "resource_exhausted" in msg
        or "quota" in msg
        or "rate limit" in msg
    )


# Lazily initialize or create the Gemini client so startup doesn't crash if key isn't set yet
def get_genai_client() -> genai.Client:
    return genai.Client()


@router.get("/")
def get_ai_feedback(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Grab the most recent ai_feedback from the database for the current user.
    """
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM ai_coach_feedback
                WHERE user_id = :id
                ORDER BY created_at DESC
                LIMIT 1
            """),
            {"id": current_user["user_id"]},
        ).mappings().first()

        return {"ai_feedback": dict(result) if result else None}

    except Exception as e:
        print(f"Error fetching ai coaching: {e}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}",
        )


@router.post("/", status_code=status.HTTP_201_CREATED)
def create_ai_feedback(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
    user_sends: dict = Depends(get_user_sends),
):
    """
    Generate new AI coaching feedback from the user's 10 most recent climbs,
    enforcing that they have reached the required climb count (+5 climbs since last feedback).
    """
    all_sends = user_sends.get("sends", [])
    total_climbs = len(all_sends)

    # Check the most recent AI feedback row to see how many climbs are required
    most_recent_res = get_ai_feedback(db=db, current_user=current_user)
    most_recent = most_recent_res.get("ai_feedback")

    required_climbs = most_recent["climbs_analyzed_count"] if most_recent else 5

    if total_climbs < required_climbs:
        remaining = required_climbs - total_climbs
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"You need to log {remaining} more climb{'s' if remaining != 1 else ''} "
                f"to unlock new AI Coach feedback ({total_climbs}/{required_climbs} climbs logged)."
            ),
        )

    # Take up to the 10 most recent climbs
    recent_climbs = all_sends[:10]
    climb_lines = []
    for idx, climb in enumerate(recent_climbs, start=1):
        section = climb.get("wall_section") or "Main Wall"
        v_rating = (
            f"V{climb['v_scale_rating']}"
            if climb.get("v_scale_rating") is not None
            else "unrated"
        )
        climb_lines.append(
            f"{idx}. {climb.get('color', '').capitalize()} route ({climb.get('difficulty')}, "
            f"felt like {v_rating}) on {section} — {climb.get('attempts', 1)} attempt(s) "
            f"on {climb.get('climbed_date')}"
        )

    climbs_summary = "\n".join(climb_lines)
    prompt = (
        "You are the HokieSend AI Bouldering Coach for Virginia Tech's Venture Out wall.\n"
        "Here are the climber's most recent logged sends (up to 10, newest first):\n"
        f"{climbs_summary}\n\n"
        "Based on their recent climbs, attempts, grades, and wall sections, provide concise, "
        "encouraging, and actionable coaching feedback on their strengths, patterns you notice, "
        "and specific technique/training tips to help them level up to harder climbs."
    )

    feedback_text = None
    last_error: Exception | None = None
    client = None

    for model_name in GEMINI_FALLBACK_MODELS:
        try:
            # created inside the try so a missing/invalid API key maps to the 502 below
            if client is None:
                client = get_genai_client()
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
            )
            feedback_text = (
                response.text or "Keep pushing your grade and focusing on clean footwork!"
            )
            break
        except Exception as e:
            last_error = e
            print(f"Gemini model '{model_name}' failed: {e}", flush=True)

    if feedback_text is None:
        if last_error is not None and _is_quota_or_rate_limit_error(last_error):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="AI Coach is temporarily at capacity. Please try again in a few minutes.",
            )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI Coach is temporarily unavailable. Please try again shortly.",
        )

    # Require 5 additional climbs before the user can generate AI feedback again
    next_required_climbs = total_climbs + 5

    try:
        inserted = db.execute(
            text("""
                INSERT INTO ai_coach_feedback (user_id, feedback_text, climbs_analyzed_count)
                VALUES (:user_id, :feedback_text, :climbs_analyzed_count)
                RETURNING *
            """),
            {
                "user_id": current_user["user_id"],
                "feedback_text": feedback_text,
                "climbs_analyzed_count": next_required_climbs,
            },
        ).mappings().first()
        db.commit()

        return {
            "ai_feedback": dict(inserted) if inserted else None,
            "recent_climbs": recent_climbs,
        }
    except Exception as e:
        db.rollback()
        print(f"Error saving ai coaching feedback: {e}", flush=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}",
        )
