from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from backend.database import get_db
from backend.routers.notifications import create_and_push_notification
from backend.utils.realtime import realtime_manager
from backend.utils.schemas import ConversationCreate, MessageCreate
from backend.utils.security import get_current_user
from backend.utils.social import get_follow_status, get_user_or_404

router = APIRouter(prefix="/messages", tags=["Messages"])

# Shared SELECT for a conversation as seen by :me — the other participant, the latest message, and unread count
CONVERSATION_SUMMARY_SQL = """
    SELECT
        c.conversation_id,
        c.is_request,
        c.initiator_id,
        c.last_message_at,
        other.user_id AS other_user_id,
        other.name AS other_name,
        other.is_private AS other_is_private,
        last_msg.body AS last_message_body,
        last_msg.sender_id AS last_message_sender_id,
        (
            SELECT COUNT(*) FROM messages m
            WHERE m.conversation_id = c.conversation_id
                AND m.sender_id <> :me
                AND m.read_at IS NULL
        ) AS unread_count
    FROM conversations c
    JOIN users other
        ON other.user_id = CASE WHEN c.user_a = :me THEN c.user_b ELSE c.user_a END
    LEFT JOIN LATERAL (
        SELECT body, sender_id FROM messages
        WHERE messages.conversation_id = c.conversation_id
        ORDER BY message_id DESC
        LIMIT 1
    ) last_msg ON true
    WHERE (c.user_a = :me OR c.user_b = :me)
"""

def _format_summary(row, me) -> dict:
    data = dict(row._mapping)
    return {
        "conversation_id": data["conversation_id"],
        # a request only lands in the recipient's Requests box; the sender sees it as a normal thread
        "is_request": data["is_request"] and str(data["initiator_id"]) != str(me),
        "awaiting_acceptance": data["is_request"] and str(data["initiator_id"]) == str(me),
        "last_message_at": data["last_message_at"],
        "other_user": {
            "user_id": data["other_user_id"],
            "name": data["other_name"],
            "is_private": data["other_is_private"],
        },
        "last_message": None if data["last_message_body"] is None else {
            "body": data["last_message_body"],
            "sender_id": data["last_message_sender_id"],
        },
        "unread_count": data["unread_count"],
    }

# Loads one conversation for the current user, or raises 404/403
def _get_conversation(db: Session, conversation_id: int, me) -> dict:
    row = db.execute(
        text(CONVERSATION_SUMMARY_SQL + " AND c.conversation_id = :id"),
        {"me": str(me), "id": conversation_id}
    ).fetchone()

    if row is None:
        exists = db.execute(
            text("SELECT 1 FROM conversations WHERE conversation_id = :id"), {"id": conversation_id}
        ).fetchone()
        if exists:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not part of this conversation.")
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    return _format_summary(row, me)

# Lists the current user's conversations. box=inbox is normal threads (plus requests they sent);
# box=requests is threads started by non-followers of a private account, waiting for approval.
@router.get("/conversations")
def list_conversations(
    box: Literal["inbox", "requests"] = "inbox",
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]

    result = db.execute(
        text(CONVERSATION_SUMMARY_SQL + """
            AND last_msg.body IS NOT NULL
            ORDER BY c.last_message_at DESC
        """),
        {"me": str(me)}
    ).fetchall()

    conversations = [_format_summary(row, me) for row in result]
    requests = [c for c in conversations if c["is_request"]]
    inbox = [c for c in conversations if not c["is_request"]]

    return {
        "conversations": requests if box == "requests" else inbox,
        "request_count": len(requests),
        "unread_total": sum(c["unread_count"] for c in inbox),
    }

# Opens the 1-on-1 conversation with another user, creating it if needed.
# Messaging a private account you don't follow starts a message request.
@router.post("/conversations")
def open_conversation(
    payload: ConversationCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    other_id = str(payload.user_id)

    if str(me) == other_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You can't message yourself.")

    target = get_user_or_404(db, other_id)
    is_request = target["is_private"] and get_follow_status(db, me, other_id) != "following"

    try:
        # LEAST/GREATEST store the pair in a fixed order so each pair has exactly one row.
        # The no-op DO UPDATE makes RETURNING give back the existing row on conflict.
        row = db.execute(
            text("""
                INSERT INTO conversations (user_a, user_b, initiator_id, is_request)
                VALUES (
                    LEAST(CAST(:me AS uuid), CAST(:other AS uuid)),
                    GREATEST(CAST(:me AS uuid), CAST(:other AS uuid)),
                    :me,
                    :is_request
                )
                ON CONFLICT (user_a, user_b) DO UPDATE SET user_a = conversations.user_a
                RETURNING conversation_id, is_request, initiator_id
            """),
            {"me": str(me), "other": other_id, "is_request": is_request}
        ).fetchone()

        # if the sender has since been approved as a follower, a pending request becomes a normal thread
        if row.is_request and str(row.initiator_id) == str(me) and not is_request:
            db.execute(
                text("UPDATE conversations SET is_request = false WHERE conversation_id = :id"),
                {"id": row.conversation_id}
            )

        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    return {"conversation": _get_conversation(db, row.conversation_id, me)}

# Returns messages in a conversation and marks the other user's messages as read.
# Pass after=<message_id> to poll for only newer messages.
@router.get("/conversations/{conversation_id}")
def get_conversation_messages(
    conversation_id: int,
    after: Optional[int] = Query(default=None, ge=0),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    conversation = _get_conversation(db, conversation_id, me)

    if after is None:
        # initial load: the latest 100 messages, oldest first
        result = db.execute(
            text("""
                SELECT * FROM (
                    SELECT message_id, sender_id, body, created_at, read_at FROM messages
                    WHERE conversation_id = :id
                    ORDER BY message_id DESC
                    LIMIT 100
                ) latest ORDER BY message_id ASC
            """),
            {"id": conversation_id}
        ).fetchall()
    else:
        result = db.execute(
            text("""
                SELECT message_id, sender_id, body, created_at, read_at FROM messages
                WHERE conversation_id = :id AND message_id > :after
                ORDER BY message_id ASC
                LIMIT 200
            """),
            {"id": conversation_id, "after": after}
        ).fetchall()

    db.execute(
        text("""
            UPDATE messages SET read_at = now()
            WHERE conversation_id = :id AND sender_id <> :me AND read_at IS NULL
        """),
        {"id": conversation_id, "me": str(me)}
    )
    db.execute(
        text("""
            UPDATE notifications SET is_read = TRUE
            WHERE recipient_id = :me
              AND type = 'message'
              AND conversation_id = :id
              AND is_read = FALSE
        """),
        {"id": conversation_id, "me": str(me)}
    )
    db.commit()

    return {
        "conversation": conversation,
        "messages": [dict(row._mapping) for row in result],
    }

# Sends a message. Replying to a message request accepts it.
@router.post("/conversations/{conversation_id}", status_code=status.HTTP_201_CREATED)
def send_message(
    conversation_id: int,
    payload: MessageCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = current_user["user_id"]
    conversation = _get_conversation(db, conversation_id, me)

    try:
        message = db.execute(
            text("""
                INSERT INTO messages (conversation_id, sender_id, body)
                VALUES (:id, :me, :body)
                RETURNING message_id, sender_id, body, created_at, read_at
            """),
            {"id": conversation_id, "me": str(me), "body": payload.body}
        ).fetchone()

        db.execute(
            text("""
                UPDATE conversations
                SET last_message_at = now(),
                    is_request = CASE WHEN :is_recipient THEN false ELSE is_request END
                WHERE conversation_id = :id
            """),
            {"id": conversation_id, "is_recipient": conversation["is_request"]}
        )

        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}"
        )

    msg_dict = dict(message._mapping)
    recipient_id = str(conversation["other_user"]["user_id"])

    ws_event = {
        "type": "message.new",
        "conversation_id": conversation_id,
        "message": msg_dict,
        "sender": {
            "user_id": str(me),
            "name": current_user["name"],
            "is_private": bool(current_user.get("is_private", False)),
        },
        "is_request": bool(conversation["awaiting_acceptance"]),
    }
    realtime_manager.emit_to_user(recipient_id, ws_event)
    realtime_manager.emit_to_user(str(me), ws_event)

    preview = payload.body.strip()
    if len(preview) > 120:
        preview = preview[:117] + "..."
    create_and_push_notification(
        db,
        recipient_id=recipient_id,
        actor_id=str(me),
        actor_name=current_user["name"],
        actor_is_private=bool(current_user.get("is_private", False)),
        notif_type="message",
        title=(
            f"{current_user['name']} sent you a message request"
            if conversation["awaiting_acceptance"]
            else f"New message from {current_user['name']}"
        ),
        body=preview,
        conversation_id=conversation_id,
    )

    return {"message": msg_dict}

# Marks incoming messages (and message notifications) in this conversation as read
@router.post("/conversations/{conversation_id}/read")
def mark_conversation_read(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    me = str(current_user["user_id"])
    _get_conversation(db, conversation_id, me)
    db.execute(
        text("""
            UPDATE messages SET read_at = now()
            WHERE conversation_id = :id AND sender_id <> :me AND read_at IS NULL
        """),
        {"id": conversation_id, "me": me},
    )
    db.execute(
        text("""
            UPDATE notifications SET is_read = TRUE
            WHERE recipient_id = :me
              AND type = 'message'
              AND conversation_id = :id
              AND is_read = FALSE
        """),
        {"id": conversation_id, "me": me},
    )
    db.commit()
    return {"message": "Conversation marked as read."}

# Accepts a message request so the thread moves to the inbox
@router.post("/conversations/{conversation_id}/accept")
def accept_message_request(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    conversation = _get_conversation(db, conversation_id, current_user["user_id"])
    if not conversation["is_request"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This is not a message request.")

    db.execute(
        text("UPDATE conversations SET is_request = false WHERE conversation_id = :id"),
        {"id": conversation_id}
    )
    db.commit()
    other_id = str(conversation["other_user"]["user_id"])
    realtime_manager.emit_to_user(
        other_id,
        {"type": "conversation.updated", "conversation_id": conversation_id},
    )
    return {"message": "Message request accepted."}

# Declines a message request, deleting the thread
@router.delete("/conversations/{conversation_id}")
def decline_message_request(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)):
    conversation = _get_conversation(db, conversation_id, current_user["user_id"])
    if not conversation["is_request"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only message requests can be deleted.")

    db.execute(
        text("DELETE FROM conversations WHERE conversation_id = :id"),
        {"id": conversation_id}
    )
    db.commit()
    return {"message": "Message request deleted."}
