import json
import jwt
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool
from backend.database import SessionLocal
from backend.utils.realtime import realtime_manager
from backend.utils.security import ALGORITHM, SECRET_KEY

router = APIRouter(tags=["Realtime"])


def _authenticate_ws_token(token: str) -> str | None:
    if not token or not SessionLocal:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        token_type = payload.get("token_type")
        if user_id is None or (token_type is not None and token_type != "access"):
            return None
    except jwt.PyJWTError:
        return None

    db = SessionLocal()
    try:
        row = db.execute(
            text("SELECT user_id FROM users WHERE user_id = :id"),
            {"id": str(user_id)},
        ).fetchone()
        return str(row.user_id) if row else None
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    token: str = Query(default=""),
):
    # sync DB lookup runs off the event loop so it can't stall other sockets
    user_id = await run_in_threadpool(_authenticate_ws_token, token)
    if not user_id:
        # accept first: closing before the handshake becomes an HTTP 403 and the client
        # only sees code 1006, so it would never get 4401 and never refresh its token
        await websocket.accept()
        await websocket.close(code=4401, reason="Invalid or expired access token")
        return

    await realtime_manager.connect(user_id, websocket)
    try:
        await websocket.send_text(json.dumps({"type": "connected", "user_id": user_id}))
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except Exception:
                continue
            if isinstance(data, dict) and data.get("type") == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        realtime_manager.disconnect(user_id, websocket)
