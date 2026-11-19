import asyncio
import json
from typing import Any, Dict, Set
from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder


class ConnectionManager:
    """
    Tracks active WebSocket connections per user_id and provides a thread-safe
    `emit_to_user` method so synchronous FastAPI route handlers can push live
    messages and notifications to connected clients without blocking.
    """

    def __init__(self) -> None:
        self._connections: Dict[str, Set[WebSocket]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, user_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._loop = asyncio.get_running_loop()
        uid = str(user_id)
        if uid not in self._connections:
            self._connections[uid] = set()
        self._connections[uid].add(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket) -> None:
        uid = str(user_id)
        sockets = self._connections.get(uid)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(uid, None)

    async def send_to_user(self, user_id: str, event: Dict[str, Any]) -> None:
        uid = str(user_id)
        sockets = list(self._connections.get(uid, ()))
        if not sockets:
            return

        # jsonable_encoder gives ISO-8601 datetimes and string UUIDs, matching the REST responses
        payload = json.dumps(jsonable_encoder(event))
        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)

        for ws in dead:
            self.disconnect(uid, ws)

    def emit_to_user(self, user_id: str, event: Dict[str, Any]) -> None:
        """Thread-safe fire-and-forget emit callable from sync FastAPI routes."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        if not self._connections.get(str(user_id)):
            return
        try:
            asyncio.run_coroutine_threadsafe(self.send_to_user(str(user_id), event), loop)
        except Exception as exc:
            print(f"WebSocket emit warning: {exc}", flush=True)


realtime_manager = ConnectionManager()
