from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.utils.realtime import realtime_manager
from backend.utils.security import get_current_user
from backend.utils.webpush import get_vapid_keys, send_web_push_async

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class PushSubscriptionKeys(BaseModel):
    p256dh: str
    auth: str


class PushSubscriptionPayload(BaseModel):
    endpoint: str
    keys: PushSubscriptionKeys


class PushUnsubscribePayload(BaseModel):
    endpoint: str


def _format_notification(row) -> dict:
    data = dict(row._mapping)
    return {
        "notification_id": data["notification_id"],
        "type": data["type"],
        "title": data["title"],
        "body": data["body"],
        "conversation_id": data["conversation_id"],
        "post_id": data["post_id"],
        "is_read": data["is_read"],
        "created_at": data["created_at"],
        "actor": {
            "user_id": data["actor_id"],
            "name": data["actor_name"],
            "is_private": data["actor_is_private"],
        },
    }


def create_and_push_notification(
    db: Session,
    *,
    recipient_id: str,
    actor_id: str,
    actor_name: str,
    actor_is_private: bool = False,
    notif_type: str,
    title: str,
    body: Optional[str] = None,
    conversation_id: Optional[int] = None,
    post_id: Optional[int] = None,
) -> Optional[dict]:
    """
    Persists a notification row and pushes it in real time over WebSocket
    to the recipient if they are currently connected.
    """
    if str(recipient_id) == str(actor_id):
        return None

    try:
        row = db.execute(
            text("""
                INSERT INTO notifications (
                    recipient_id, actor_id, type, title, body, conversation_id, post_id
                )
                VALUES (
                    :recipient_id, :actor_id, :type, :title, :body, :conversation_id, :post_id
                )
                RETURNING notification_id, type, title, body, conversation_id, post_id, is_read, created_at
            """),
            {
                "recipient_id": str(recipient_id),
                "actor_id": str(actor_id),
                "type": notif_type,
                "title": title,
                "body": body,
                "conversation_id": conversation_id,
                "post_id": post_id,
            },
        ).fetchone()
        db.commit()
    except Exception as exc:
        db.rollback()
        print(f"Notification insert warning: {exc}", flush=True)
        return None

    data = dict(row._mapping)
    notification = {
        "notification_id": data["notification_id"],
        "type": data["type"],
        "title": data["title"],
        "body": data["body"],
        "conversation_id": data["conversation_id"],
        "post_id": data["post_id"],
        "is_read": data["is_read"],
        "created_at": data["created_at"],
        "actor": {
            "user_id": str(actor_id),
            "name": actor_name,
            "is_private": actor_is_private,
        },
    }

    realtime_manager.emit_to_user(
        str(recipient_id),
        {"type": "notification.new", "notification": notification},
    )

    send_web_push_async(
        str(recipient_id),
        {
            "title": title,
            "body": body or "Open HokieSend to view.",
            "type": notif_type,
            "notification_id": notification["notification_id"],
            "conversation_id": conversation_id,
            "post_id": post_id,
            "actor_id": str(actor_id),
            "url": "/",
        },
    )
    return notification


@router.get("/vapid-public-key")
def read_vapid_public_key(current_user: dict = Depends(get_current_user)):
    public_key, _ = get_vapid_keys()
    if not public_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Web Push is not configured on this server.",
        )
    return {"public_key": public_key}


@router.post("/push/subscribe", status_code=status.HTTP_201_CREATED)
def subscribe_push(
    payload: PushSubscriptionPayload,
    request: Request,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    me = str(current_user["user_id"])
    user_agent = (request.headers.get("user-agent") or "")[:300]
    try:
        db.execute(
            text("""
                INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
                VALUES (:uid, :endpoint, :p256dh, :auth, :ua)
                ON CONFLICT (endpoint) DO UPDATE
                SET user_id = EXCLUDED.user_id,
                    p256dh = EXCLUDED.p256dh,
                    auth = EXCLUDED.auth,
                    user_agent = EXCLUDED.user_agent
            """),
            {
                "uid": me,
                "endpoint": payload.endpoint,
                "p256dh": payload.keys.p256dh,
                "auth": payload.keys.auth,
                "ua": user_agent,
            },
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Could not save push subscription: {str(exc)}",
        )
    return {"message": "Push notifications enabled for this device."}


@router.delete("/push/subscribe")
def unsubscribe_push(
    payload: PushUnsubscribePayload,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    me = str(current_user["user_id"])
    db.execute(
        text("DELETE FROM push_subscriptions WHERE endpoint = :endpoint AND user_id = :uid"),
        {"endpoint": payload.endpoint, "uid": me},
    )
    db.commit()
    return {"message": "Push notifications disabled for this device."}


@router.get("")
def list_notifications(
    limit: int = Query(default=40, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    me = str(current_user["user_id"])

    rows = db.execute(
        text("""
            SELECT
                n.notification_id,
                n.type,
                n.title,
                n.body,
                n.conversation_id,
                n.post_id,
                n.is_read,
                n.created_at,
                u.user_id AS actor_id,
                u.name AS actor_name,
                u.is_private AS actor_is_private
            FROM notifications n
            JOIN users u ON u.user_id = n.actor_id
            WHERE n.recipient_id = :me
            ORDER BY n.created_at DESC, n.notification_id DESC
            LIMIT :limit
        """),
        {"me": me, "limit": limit},
    ).fetchall()

    unread_count = db.execute(
        text("SELECT COUNT(*) FROM notifications WHERE recipient_id = :me AND is_read = FALSE"),
        {"me": me},
    ).scalar() or 0

    return {
        "notifications": [_format_notification(row) for row in rows],
        "unread_count": int(unread_count),
    }


@router.post("/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    me = str(current_user["user_id"])
    db.execute(
        text("UPDATE notifications SET is_read = TRUE WHERE recipient_id = :me AND is_read = FALSE"),
        {"me": me},
    )
    db.commit()
    return {"message": "All notifications marked as read."}


@router.post("/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    me = str(current_user["user_id"])
    row = db.execute(
        text("""
            UPDATE notifications
            SET is_read = TRUE
            WHERE notification_id = :id AND recipient_id = :me
            RETURNING notification_id
        """),
        {"id": notification_id, "me": me},
    ).fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )

    db.commit()
    return {"message": "Notification marked as read."}
