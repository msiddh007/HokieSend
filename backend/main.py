import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from backend.database import engine
from backend.routers import (
    users,
    routes,
    sends,
    follows,
    messages,
    posts,
    ai_coach,
    notifications,
    realtime,
)
from backend.utils.realtime import realtime_manager

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST_DIR = ROOT_DIR / "mobile_frontend" / "dist"
SCHEMA_DUMP_PATH = ROOT_DIR / "db" / "init" / "schema_dump.sql"


def ensure_database_initialized() -> None:
    """
    On first boot against a completely empty PostgreSQL volume on the VT cluster,
    automatically seed the schema and initial data from db/init/schema_dump.sql.
    If ANY tables already exist in `public`, this is strictly a no-op so live
    production data is never overwritten or dropped.
    """
    if engine is None or not SCHEMA_DUMP_PATH.is_file():
        return
    try:
        with engine.connect() as conn:
            table_count = conn.execute(
                text(
                    "SELECT COUNT(*) FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
                )
            ).scalar()
            if table_count and int(table_count) > 0:
                print(
                    f"Existing database detected ({table_count} tables) — preserving live data.",
                    flush=True,
                )
                return

        print("Empty database detected — initializing from db/init/schema_dump.sql...", flush=True)
        raw_sql = SCHEMA_DUMP_PATH.read_text(encoding="utf-8")
        cleaned_lines = [
            line
            for line in raw_sql.splitlines()
            if not line.startswith("\\restrict") and not line.startswith("\\unrestrict")
        ]
        clean_sql = "\n".join(cleaned_lines)

        raw_conn = engine.raw_connection()
        try:
            with raw_conn.cursor() as cur:
                cur.execute(clean_sql)
                cur.execute("SET search_path TO public;")
            raw_conn.commit()
            print("Database initialized successfully.", flush=True)
        finally:
            raw_conn.close()
        engine.dispose()
    except Exception as exc:
        print(f"Database auto-init warning: {exc}", flush=True)


def ensure_notifications_table() -> None:
    """Safely creates the notifications table on existing and fresh databases."""
    if engine is None:
        return
    try:
        with engine.begin() as conn:
            conn.execute(
                text("""
                    CREATE TABLE IF NOT EXISTS public.notifications (
                        notification_id SERIAL PRIMARY KEY,
                        recipient_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
                        actor_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
                        type VARCHAR(32) NOT NULL,
                        title TEXT NOT NULL,
                        body TEXT,
                        conversation_id INTEGER,
                        post_id INTEGER,
                        is_read BOOLEAN NOT NULL DEFAULT FALSE,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    );
                """)
            )
            conn.execute(
                text("""
                    CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
                        ON public.notifications (recipient_id, created_at DESC);
                """)
            )
            conn.execute(
                text("""
                    CREATE TABLE IF NOT EXISTS public.push_subscriptions (
                        subscription_id SERIAL PRIMARY KEY,
                        user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
                        endpoint TEXT NOT NULL UNIQUE,
                        p256dh TEXT NOT NULL,
                        auth TEXT NOT NULL,
                        user_agent TEXT,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    );
                """)
            )
            conn.execute(
                text("""
                    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
                        ON public.push_subscriptions (user_id);
                """)
            )
            conn.execute(
                text("""
                    CREATE TABLE IF NOT EXISTS public.app_settings (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    );
                """)
            )
    except Exception as exc:
        print(f"Notifications table auto-init warning: {exc}", flush=True)


def ensure_posts_video_column() -> None:
    """Adds posts.video_key (and its unique index) to databases created before video uploads."""
    if engine is None:
        return
    try:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_key TEXT;"))
            # same name as the constraint in schema_dump.sql, which posts.create_post matches on
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS posts_video_key_key "
                    "ON public.posts (video_key);"
                )
            )
    except Exception as exc:
        print(f"Posts video_key auto-migration warning: {exc}", flush=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    realtime_manager.set_loop(asyncio.get_running_loop())
    ensure_database_initialized()
    ensure_notifications_table()
    ensure_posts_video_column()
    yield


app = FastAPI(title="HokieSend Backend", lifespan=lifespan)

# Enable CORS for frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include the API routers
app.include_router(users.router)
app.include_router(routes.router)
app.include_router(sends.router)
app.include_router(follows.router)
app.include_router(messages.router)
app.include_router(posts.router)
app.include_router(ai_coach.router)
app.include_router(notifications.router)
app.include_router(realtime.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}


if FRONTEND_DIST_DIR.is_dir():
    # Mount static bundle directories generated by `npx expo export -p web`
    expo_static = FRONTEND_DIST_DIR / "_expo"
    if expo_static.is_dir():
        app.mount("/_expo", StaticFiles(directory=str(expo_static)), name="expo_static")

    assets_static = FRONTEND_DIST_DIR / "assets"
    if assets_static.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_static)), name="assets_static")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_pwa(full_path: str):
        if full_path:
            candidate = (FRONTEND_DIST_DIR / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(FRONTEND_DIST_DIR.resolve()):
                if full_path == "sw.js":
                    return FileResponse(
                        str(candidate),
                        media_type="application/javascript",
                        headers={
                            "Cache-Control": "no-cache",
                            "Service-Worker-Allowed": "/",
                        },
                    )
                return FileResponse(str(candidate))
        index_html = FRONTEND_DIST_DIR / "index.html"
        if index_html.is_file():
            return FileResponse(str(index_html))
        return {"message": "Welcome to HokieSend API"}
else:
    @app.get("/")
    def root():
        return {"message": "Welcome to HokieSend API"}
