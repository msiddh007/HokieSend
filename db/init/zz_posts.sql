-- Runs after zz_social.sql on a fresh volume. Same as db/migrations/002_posts.sql (idempotent).

-- Posts (a climb + optional caption, public or friends-only) and comments on them.
-- Video upload comes later; it will add a column to posts.
-- Idempotent so it can be applied to an existing database volume:
--   docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < db/migrations/002_posts.sql

CREATE TABLE IF NOT EXISTS public.posts (
    post_id serial PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    route_id integer REFERENCES public.routes(route_id) ON DELETE SET NULL,
    caption text CHECK (caption IS NULL OR char_length(caption) <= 1000),
    visibility text DEFAULT 'public' NOT NULL CHECK (visibility IN ('public', 'friends')),
    created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created ON public.posts (post_id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_route ON public.posts (route_id, post_id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_user ON public.posts (user_id, post_id DESC);

CREATE TABLE IF NOT EXISTS public.post_comments (
    comment_id serial PRIMARY KEY,
    post_id integer NOT NULL REFERENCES public.posts(post_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
    created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post ON public.post_comments (post_id, comment_id);
