-- Runs after schema_dump.sql on a fresh volume (files in this folder run alphabetically).
-- Same as db/migrations/001_social.sql; idempotent, so safe to run twice.

-- Social features: private accounts, follows, and 1-on-1 direct messages.
-- Idempotent so it can be applied to an existing database volume:
--   docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < db/migrations/001_social.sql

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_private boolean DEFAULT false NOT NULL;

-- follower_id follows followee_id. Follows of private accounts start as 'pending' until approved.
CREATE TABLE IF NOT EXISTS public.follows (
    follower_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    followee_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    status text DEFAULT 'accepted' NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at timestamptz DEFAULT now() NOT NULL,
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_followee ON public.follows (followee_id, status);

-- One conversation per pair of users; user_a < user_b keeps the pair unique regardless of who started it.
-- is_request marks a thread started by a non-follower of a private account, until the recipient accepts or replies.
CREATE TABLE IF NOT EXISTS public.conversations (
    conversation_id serial PRIMARY KEY,
    user_a uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    user_b uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    initiator_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    is_request boolean DEFAULT false NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    last_message_at timestamptz DEFAULT now() NOT NULL,
    UNIQUE (user_a, user_b),
    CHECK (user_a < user_b)
);

CREATE TABLE IF NOT EXISTS public.messages (
    message_id serial PRIMARY KEY,
    conversation_id integer NOT NULL REFERENCES public.conversations(conversation_id) ON DELETE CASCADE,
    sender_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    created_at timestamptz DEFAULT now() NOT NULL,
    read_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.messages (conversation_id, message_id);
