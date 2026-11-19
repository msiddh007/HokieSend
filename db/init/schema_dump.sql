--
-- PostgreSQL database dump
--

\restrict V4ljzYfvzPbfLKDDndDsgfHworBCOTY5eqwpgta8fE8TO30xPxEsvulMaz27TyS

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

ALTER TABLE IF EXISTS ONLY public.posts DROP CONSTRAINT IF EXISTS posts_user_id_fkey;
ALTER TABLE IF EXISTS ONLY public.posts DROP CONSTRAINT IF EXISTS posts_route_id_fkey;
ALTER TABLE IF EXISTS ONLY public.post_comments DROP CONSTRAINT IF EXISTS post_comments_user_id_fkey;
ALTER TABLE IF EXISTS ONLY public.post_comments DROP CONSTRAINT IF EXISTS post_comments_post_id_fkey;
ALTER TABLE IF EXISTS ONLY public.messages DROP CONSTRAINT IF EXISTS messages_sender_id_fkey;
ALTER TABLE IF EXISTS ONLY public.messages DROP CONSTRAINT IF EXISTS messages_conversation_id_fkey;
ALTER TABLE IF EXISTS ONLY public.follows DROP CONSTRAINT IF EXISTS follows_follower_id_fkey;
ALTER TABLE IF EXISTS ONLY public.follows DROP CONSTRAINT IF EXISTS follows_followee_id_fkey;
ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS fk_userid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS fk_userid;
ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS fk_sendid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS fk_routeid;
ALTER TABLE IF EXISTS ONLY public.conversations DROP CONSTRAINT IF EXISTS conversations_user_b_fkey;
ALTER TABLE IF EXISTS ONLY public.conversations DROP CONSTRAINT IF EXISTS conversations_user_a_fkey;
ALTER TABLE IF EXISTS ONLY public.conversations DROP CONSTRAINT IF EXISTS conversations_initiator_id_fkey;
ALTER TABLE IF EXISTS ONLY public.ai_coach_feedback DROP CONSTRAINT IF EXISTS ai_coach_feedback_user_id_fkey;
DROP INDEX IF EXISTS public.idx_posts_user;
DROP INDEX IF EXISTS public.idx_posts_route;
DROP INDEX IF EXISTS public.idx_posts_created;
DROP INDEX IF EXISTS public.idx_post_comments_post;
DROP INDEX IF EXISTS public.idx_messages_conversation;
DROP INDEX IF EXISTS public.idx_follows_followee;
DROP INDEX IF EXISTS public.idx_ai_coach_feedback_user_created;
ALTER TABLE IF EXISTS ONLY public.users DROP CONSTRAINT IF EXISTS users_pkey;
ALTER TABLE IF EXISTS ONLY public.routes DROP CONSTRAINT IF EXISTS routes_pkey;
ALTER TABLE IF EXISTS ONLY public.posts DROP CONSTRAINT IF EXISTS posts_pkey;
ALTER TABLE IF EXISTS ONLY public.post_comments DROP CONSTRAINT IF EXISTS post_comments_pkey;
ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS pk_videoid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS pk_sendid;
ALTER TABLE IF EXISTS ONLY public.messages DROP CONSTRAINT IF EXISTS messages_pkey;
ALTER TABLE IF EXISTS ONLY public.follows DROP CONSTRAINT IF EXISTS follows_pkey;
ALTER TABLE IF EXISTS ONLY public.conversations DROP CONSTRAINT IF EXISTS conversations_user_a_user_b_key;
ALTER TABLE IF EXISTS ONLY public.conversations DROP CONSTRAINT IF EXISTS conversations_pkey;
ALTER TABLE IF EXISTS ONLY public.ai_coach_feedback DROP CONSTRAINT IF EXISTS ai_coach_feedback_pkey;
ALTER TABLE IF EXISTS public.videos ALTER COLUMN video_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.sends ALTER COLUMN send_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.routes ALTER COLUMN route_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.posts ALTER COLUMN post_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.post_comments ALTER COLUMN comment_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.messages ALTER COLUMN message_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.conversations ALTER COLUMN conversation_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.ai_coach_feedback ALTER COLUMN id DROP DEFAULT;
DROP SEQUENCE IF EXISTS public.videos_video_id_seq;
DROP TABLE IF EXISTS public.videos;
DROP TABLE IF EXISTS public.users;
DROP SEQUENCE IF EXISTS public.sends_send_id_seq;
DROP TABLE IF EXISTS public.sends;
DROP SEQUENCE IF EXISTS public.routes_route_id_seq;
DROP TABLE IF EXISTS public.routes;
DROP SEQUENCE IF EXISTS public.posts_post_id_seq;
DROP TABLE IF EXISTS public.posts;
DROP SEQUENCE IF EXISTS public.post_comments_comment_id_seq;
DROP TABLE IF EXISTS public.post_comments;
DROP SEQUENCE IF EXISTS public.messages_message_id_seq;
DROP TABLE IF EXISTS public.messages;
DROP TABLE IF EXISTS public.follows;
DROP SEQUENCE IF EXISTS public.conversations_conversation_id_seq;
DROP TABLE IF EXISTS public.conversations;
DROP SEQUENCE IF EXISTS public.ai_coach_feedback_id_seq;
DROP TABLE IF EXISTS public.ai_coach_feedback;
SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ai_coach_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_coach_feedback (
    id integer NOT NULL,
    user_id uuid NOT NULL,
    feedback_text text NOT NULL,
    climbs_analyzed_count integer DEFAULT 5 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_coach_feedback_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_coach_feedback_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_coach_feedback_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_coach_feedback_id_seq OWNED BY public.ai_coach_feedback.id;


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    conversation_id integer NOT NULL,
    user_a uuid NOT NULL,
    user_b uuid NOT NULL,
    initiator_id uuid NOT NULL,
    is_request boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT conversations_check CHECK ((user_a < user_b))
);


--
-- Name: conversations_conversation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.conversations_conversation_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: conversations_conversation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.conversations_conversation_id_seq OWNED BY public.conversations.conversation_id;


--
-- Name: follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.follows (
    follower_id uuid NOT NULL,
    followee_id uuid NOT NULL,
    status text DEFAULT 'accepted'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT follows_check CHECK ((follower_id <> followee_id)),
    CONSTRAINT follows_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text])))
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    message_id integer NOT NULL,
    conversation_id integer NOT NULL,
    sender_id uuid NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    CONSTRAINT messages_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000)))
);


--
-- Name: messages_message_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.messages_message_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: messages_message_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.messages_message_id_seq OWNED BY public.messages.message_id;


--
-- Name: post_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.post_comments (
    comment_id integer NOT NULL,
    post_id integer NOT NULL,
    user_id uuid NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT post_comments_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 500)))
);


--
-- Name: post_comments_comment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.post_comments_comment_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: post_comments_comment_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.post_comments_comment_id_seq OWNED BY public.post_comments.comment_id;


--
-- Name: posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.posts (
    post_id integer NOT NULL,
    user_id uuid NOT NULL,
    route_id integer,
    caption text,
    visibility text DEFAULT 'public'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    video_key text,
    CONSTRAINT posts_caption_check CHECK (((caption IS NULL) OR (char_length(caption) <= 1000))),
    CONSTRAINT posts_video_key_key UNIQUE (video_key),
    CONSTRAINT posts_visibility_check CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text])))
);


--
-- Name: posts_post_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.posts_post_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: posts_post_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.posts_post_id_seq OWNED BY public.posts.post_id;


--
-- Name: routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.routes (
    route_id integer NOT NULL,
    created_date date DEFAULT CURRENT_DATE,
    is_active boolean DEFAULT true,
    difficulty text NOT NULL,
    color text NOT NULL,
    wall_x real,
    wall_y real,
    wall_section text
);


--
-- Name: routes_route_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.routes_route_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: routes_route_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.routes_route_id_seq OWNED BY public.routes.route_id;


--
-- Name: sends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sends (
    send_id integer NOT NULL,
    user_id uuid NOT NULL,
    route_id integer,
    attempts integer,
    v_scale_rating integer,
    climbed_date date DEFAULT CURRENT_DATE NOT NULL
);


--
-- Name: sends_send_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sends_send_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sends_send_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sends_send_id_seq OWNED BY public.sends.send_id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    user_id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    hashed_password text NOT NULL,
    permission text DEFAULT 'Climber'::text NOT NULL,
    is_private boolean DEFAULT false NOT NULL
);


--
-- Name: videos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.videos (
    video_id integer NOT NULL,
    user_id uuid NOT NULL,
    send_id integer,
    panopto_link text NOT NULL
);


--
-- Name: videos_video_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.videos_video_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: videos_video_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.videos_video_id_seq OWNED BY public.videos.video_id;


--
-- Name: ai_coach_feedback id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_coach_feedback ALTER COLUMN id SET DEFAULT nextval('public.ai_coach_feedback_id_seq'::regclass);


--
-- Name: conversations conversation_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations ALTER COLUMN conversation_id SET DEFAULT nextval('public.conversations_conversation_id_seq'::regclass);


--
-- Name: messages message_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages ALTER COLUMN message_id SET DEFAULT nextval('public.messages_message_id_seq'::regclass);


--
-- Name: post_comments comment_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments ALTER COLUMN comment_id SET DEFAULT nextval('public.post_comments_comment_id_seq'::regclass);


--
-- Name: posts post_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts ALTER COLUMN post_id SET DEFAULT nextval('public.posts_post_id_seq'::regclass);


--
-- Name: routes route_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes ALTER COLUMN route_id SET DEFAULT nextval('public.routes_route_id_seq'::regclass);


--
-- Name: sends send_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sends ALTER COLUMN send_id SET DEFAULT nextval('public.sends_send_id_seq'::regclass);


--
-- Name: videos video_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.videos ALTER COLUMN video_id SET DEFAULT nextval('public.videos_video_id_seq'::regclass);


--
-- Data for Name: ai_coach_feedback; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.ai_coach_feedback VALUES (2, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 'HokieSend AI Bouldering Coach here!

Awesome work on your recent sends! It''s great to see you consistently pushing into the V4 range.

**Your Strengths:**
*   **Persistence is Key:** Sending that Yellow V4 slab after 14 attempts shows incredible grit and determination – a vital trait for leveling up!
*   **Versatile Crushing:** You''re sending V4s on both overhang and slab, demonstrating a well-rounded climbing ability.

**Patterns I''m Noticing:**
*   You efficiently sent the Orange V4 on the Overhang in just 4 attempts, but the Yellow V4 on Right Slab required more effort at 14 attempts. This is a common indicator of areas to refine.

**Tips to Level Up:**
1.  **Slab Specifics:** Since the slab V4 took more attempts, focus your next few sessions on mastering slab technique. Really dial in your *footwork precision* – look for the smallest nuances in footholds, practice quiet feet, and trust your smears. Engage your *core* actively to maintain tension and control your center of gravity, especially on balance-intensive moves.
2.  **Projecting Strategy:** Keep trying different V4s to solidify the grade. When a V4 feels especially difficult, try breaking it down: identify crux moves, try individual sections, and consider how body position or a different beta might make a difference. Don''t be afraid to hop on a V5 or two just to see what the next level feels like!

Keep up the amazing work, Hokie! Let''s get you crushing those harder problems.', 10, '2026-11-03 20:38:02.384758+00');
INSERT INTO public.ai_coach_feedback VALUES (4, 'd757b893-94e7-41df-a995-14184e23f1a5', 'HokieSend AI Coach here! Let''s get you ready for your next send.

**Your Strengths:**
Incredible work! Flashing *every single climb*, especially across different wall sections like the Overhang and Left Slab, shows exceptional efficiency, quick problem-solving, and solid technique. You''re clearly cruising through routes that feel like V2 on your first attempt, regardless of the gym''s specific difficulty label.

**Patterns I Notice:**
The pattern is clear: V2 is your comfort zone, and you''re consistently executing with precision, sending on your very first try. This indicates you''re ready for more challenge!

**Specific Technique & Training Tips to Level Up:**

1.  **Embrace the V3 Challenge:** You''ve mastered the V2 flash. It''s time to intentionally seek out V3s (and maybe even a V4!). Don''t be discouraged if they don''t go on the first try – that''s where the real learning and strength building happen.
2.  **Overhang Power & Control:** Since you''re strong on the Overhang, focus on refining your core engagement and flag placement to minimize unnecessary swings. Experiment with hip rotation and precise body positioning to make big moves feel smaller.
3.  **Slab Footwork Finesse:** For harder slabs, practice quiet, delicate foot placements. Trust your smears and focus on maintaining constant tension through your body to stay balanced on smaller holds. This builds incredible precision.
4.  **The Redpoint Strategy:** When you encounter a V3 or V4 that doesn''t go immediately, break it down. Work individual sections, identify your ''crux'' (hardest part), rest, visualize, and then re-attempt. This systematic approach is crucial for unlocking higher grades.

Keep up the fantastic work – you''re well on your way to crushing those V3s!', 10, '2026-11-04 16:50:02.189763+00');
INSERT INTO public.ai_coach_feedback VALUES (5, 'd757b893-94e7-41df-a995-14184e23f1a5', 'Hey Hokie Climber, incredible sending lately! Your log shows you''re crushing it on the Venture Out wall.

**Strengths:**
*   **V2 Master:** You''re consistently flashing (sending in 1 attempt) routes that feel like V2, regardless of their official grade or wall section. This shows fantastic route reading and a solid V2 foundation!
*   **Versatile:** You''re comfortable sending on Overhangs, Right Slab, and Left Slab, demonstrating adaptability across different climbing styles.

**Patterns & Next Steps:**
*   **Breakthrough Grade:** The ''Red (advanced) felt like V4'' on the Overhang, which took 4 attempts, is your prime indicator! This is where you''re truly pushing your limits and growing beyond your consistent V2 sends.
*   **Overhang Power:** That V4 project on the Overhang highlights that steeper terrain and dynamic movement might be your next big area for growth.

**Level Up Tips:**
1.  **Embrace the Project:** Actively seek out and dedicate time to problems that feel like V3-V4, especially on the Overhang. Don''t shy away from multiple attempts; that''s where the biggest gains are made!
2.  **Core for Control:** On steeper climbs, consciously engage your core on every move. This will help you keep your feet on, generate power, and control swings, crucial for linking V4+ sequences.
3.  **Dynamic Movement:** Practice powerful deadpoints and small dynos. Building this explosive strength will help you reach further and move more efficiently through challenging sections.
4.  **Advanced Footwork:** Experiment with heel hooks and toe hooks on overhangs. These techniques can give your arms a break and help you maintain tension and control on steep problems.

Keep that momentum going – your V3/V4 sends are right there! Go Hokies!', 15, '2026-11-16 21:23:42.592304+00');


--
-- Data for Name: conversations; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.conversations VALUES (1, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 'd757b893-94e7-41df-a995-14184e23f1a5', '51d9653b-e38d-46d2-982f-d14fe6726ed3', false, '2026-11-03 22:10:37.547276+00', '2026-11-03 22:22:33.818819+00');


--
-- Data for Name: follows; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.follows VALUES ('51d9653b-e38d-46d2-982f-d14fe6726ed3', 'd757b893-94e7-41df-a995-14184e23f1a5', 'accepted', '2026-11-03 22:10:01.464803+00');
INSERT INTO public.follows VALUES ('d757b893-94e7-41df-a995-14184e23f1a5', '51d9653b-e38d-46d2-982f-d14fe6726ed3', 'accepted', '2026-11-16 21:39:56.02761+00');


--
-- Data for Name: messages; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.messages VALUES (1, 1, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 'What’s up! Wanna climb soon?', '2026-11-03 22:10:42.391536+00', '2026-11-03 22:11:37.514898+00');
INSERT INTO public.messages VALUES (2, 1, 'd757b893-94e7-41df-a995-14184e23f1a5', 'Yo yo! I''m down at 4:30?', '2026-11-03 22:11:43.944018+00', '2026-11-03 22:16:15.274656+00');
INSERT INTO public.messages VALUES (3, 1, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 'Let’s go! See you then.', '2026-11-03 22:16:19.205018+00', '2026-11-03 22:18:02.451173+00');
INSERT INTO public.messages VALUES (4, 1, 'd757b893-94e7-41df-a995-14184e23f1a5', 'Worrrrr', '2026-11-03 22:22:33.818819+00', '2026-11-04 15:37:52.332384+00');


--
-- Data for Name: post_comments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.post_comments VALUES (1, 1, 'd757b893-94e7-41df-a995-14184e23f1a5', 'That’s sick! Good work', '2026-11-16 20:49:18.261536+00');


--
-- Data for Name: posts; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.posts VALUES (1, 'd757b893-94e7-41df-a995-14184e23f1a5', 2, 'Wasn’t too bad!', 'public', '2026-11-03 22:24:15.728471+00');


--
-- Data for Name: routes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.routes VALUES (1, '2026-10-20', true, 'beginner', 'green', 0.16, 0.55, 'Left Slab');
INSERT INTO public.routes VALUES (2, '2026-10-20', true, 'intermediate', 'orange', 0.44, 0.62, 'Overhang');
INSERT INTO public.routes VALUES (3, '2026-10-20', true, 'beginner', 'blue', 0.64, 0.5, 'Overhang');
INSERT INTO public.routes VALUES (4, '2026-10-20', true, 'expert', 'yellow', 0.86, 0.68, 'Right Slab');
INSERT INTO public.routes VALUES (5, '2026-10-20', true, 'intermediate', 'blue', 0.207, 0.191, 'Left Slab');
INSERT INTO public.routes VALUES (6, '2026-10-20', true, 'advanced', 'red', 0.489, 0.88, 'Overhang');
INSERT INTO public.routes VALUES (7, '2026-11-04', true, 'intermediate', 'black', 0.95, 0.82, 'Right Slab');
INSERT INTO public.routes VALUES (8, '2026-11-16', true, 'beginner', 'pink', 0.41, 0.875, 'Overhang');
INSERT INTO public.routes VALUES (9, '2026-11-16', true, 'intermediate', 'red', 0.329, 0.871, 'Overhang');
INSERT INTO public.routes VALUES (10, '2026-11-16', true, 'advanced', 'pink', 0.726, 0.795, 'Overhang');
INSERT INTO public.routes VALUES (11, '2026-11-16', true, 'advanced', 'yellow', 0.813, 0.705, 'Right Slab');
INSERT INTO public.routes VALUES (12, '2026-11-16', true, 'advanced', 'red', 0.56, 0.88, 'Overhang');
INSERT INTO public.routes VALUES (13, '2026-11-16', true, 'advanced', 'purple', 0.345, 0.878, 'Overhang');


--
-- Data for Name: sends; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.sends VALUES (1, 'd757b893-94e7-41df-a995-14184e23f1a5', 1, 1, 2, '2026-10-20');
INSERT INTO public.sends VALUES (2, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 1, 4, 1, '2026-11-03');
INSERT INTO public.sends VALUES (3, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 3, 3, 2, '2026-11-03');
INSERT INTO public.sends VALUES (4, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 5, 6, 3, '2026-11-03');
INSERT INTO public.sends VALUES (5, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 2, 4, 4, '2026-11-03');
INSERT INTO public.sends VALUES (6, '51d9653b-e38d-46d2-982f-d14fe6726ed3', 4, 14, 4, '2026-11-03');
INSERT INTO public.sends VALUES (7, 'd757b893-94e7-41df-a995-14184e23f1a5', 5, 1, 2, '2026-11-03');
INSERT INTO public.sends VALUES (8, 'd757b893-94e7-41df-a995-14184e23f1a5', 2, 1, 2, '2026-11-03');
INSERT INTO public.sends VALUES (9, 'd757b893-94e7-41df-a995-14184e23f1a5', 6, 1, 2, '2026-11-03');
INSERT INTO public.sends VALUES (10, 'd757b893-94e7-41df-a995-14184e23f1a5', 3, 1, 2, '2026-11-03');
INSERT INTO public.sends VALUES (12, 'd757b893-94e7-41df-a995-14184e23f1a5', 12, 4, 4, '2026-11-16');
INSERT INTO public.sends VALUES (13, 'd757b893-94e7-41df-a995-14184e23f1a5', 11, 1, 2, '2026-11-16');
INSERT INTO public.sends VALUES (14, 'd757b893-94e7-41df-a995-14184e23f1a5', 4, 1, 2, '2026-11-16');
INSERT INTO public.sends VALUES (15, 'd757b893-94e7-41df-a995-14184e23f1a5', 7, 1, 2, '2026-11-16');
INSERT INTO public.sends VALUES (16, 'd757b893-94e7-41df-a995-14184e23f1a5', 8, 1, 2, '2026-11-16');


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.users VALUES ('51d9653b-e38d-46d2-982f-d14fe6726ed3', 'Hokie Bird', 'hokie@vt.edu', '$2b$12$cZMNYdZiZpo.bm21te97JeA5BMx59S4gNk/xnYBaOtYBuqhAiZeMa', 'Climber', false);
INSERT INTO public.users VALUES ('d757b893-94e7-41df-a995-14184e23f1a5', 'test', 'test@vt.edu', '$2b$12$b4ViSUpqm9w/5odRfi6jouSpThdzBcTP5opQyf3KoDE1SuSKt2Hsm', 'Admin', false);


--
-- Data for Name: videos; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Name: ai_coach_feedback_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.ai_coach_feedback_id_seq', 5, true);


--
-- Name: conversations_conversation_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.conversations_conversation_id_seq', 1, true);


--
-- Name: messages_message_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.messages_message_id_seq', 4, true);


--
-- Name: post_comments_comment_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.post_comments_comment_id_seq', 1, true);


--
-- Name: posts_post_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.posts_post_id_seq', 1, true);


--
-- Name: routes_route_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.routes_route_id_seq', 13, true);


--
-- Name: sends_send_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.sends_send_id_seq', 16, true);


--
-- Name: videos_video_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.videos_video_id_seq', 1, false);


--
-- Name: ai_coach_feedback ai_coach_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_coach_feedback
    ADD CONSTRAINT ai_coach_feedback_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (conversation_id);


--
-- Name: conversations conversations_user_a_user_b_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_a_user_b_key UNIQUE (user_a, user_b);


--
-- Name: follows follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_pkey PRIMARY KEY (follower_id, followee_id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (message_id);


--
-- Name: sends pk_sendid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sends
    ADD CONSTRAINT pk_sendid PRIMARY KEY (send_id);


--
-- Name: videos pk_videoid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.videos
    ADD CONSTRAINT pk_videoid PRIMARY KEY (video_id);


--
-- Name: post_comments post_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_pkey PRIMARY KEY (comment_id);


--
-- Name: posts posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_pkey PRIMARY KEY (post_id);


--
-- Name: routes routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_pkey PRIMARY KEY (route_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: idx_ai_coach_feedback_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_coach_feedback_user_created ON public.ai_coach_feedback USING btree (user_id, created_at DESC);


--
-- Name: idx_follows_followee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_follows_followee ON public.follows USING btree (followee_id, status);


--
-- Name: idx_messages_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_conversation ON public.messages USING btree (conversation_id, message_id);


--
-- Name: idx_post_comments_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_post_comments_post ON public.post_comments USING btree (post_id, comment_id);


--
-- Name: idx_posts_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_posts_created ON public.posts USING btree (post_id DESC);


--
-- Name: idx_posts_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_posts_route ON public.posts USING btree (route_id, post_id DESC);


--
-- Name: idx_posts_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_posts_user ON public.posts USING btree (user_id, post_id DESC);


--
-- Name: ai_coach_feedback ai_coach_feedback_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_coach_feedback
    ADD CONSTRAINT ai_coach_feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: conversations conversations_initiator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_initiator_id_fkey FOREIGN KEY (initiator_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: conversations conversations_user_a_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_a_fkey FOREIGN KEY (user_a) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: conversations conversations_user_b_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_b_fkey FOREIGN KEY (user_b) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: sends fk_routeid; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sends
    ADD CONSTRAINT fk_routeid FOREIGN KEY (route_id) REFERENCES public.routes(route_id) ON DELETE SET NULL;


--
-- Name: videos fk_sendid; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.videos
    ADD CONSTRAINT fk_sendid FOREIGN KEY (send_id) REFERENCES public.sends(send_id) ON DELETE CASCADE;


--
-- Name: sends fk_userid; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sends
    ADD CONSTRAINT fk_userid FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: videos fk_userid; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.videos
    ADD CONSTRAINT fk_userid FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: follows follows_followee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_followee_id_fkey FOREIGN KEY (followee_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: follows follows_follower_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.follows
    ADD CONSTRAINT follows_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: messages messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(conversation_id) ON DELETE CASCADE;


--
-- Name: messages messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: post_comments post_comments_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(post_id) ON DELETE CASCADE;


--
-- Name: post_comments post_comments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: posts posts_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(route_id) ON DELETE SET NULL;


--
-- Name: posts posts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict V4ljzYfvzPbfLKDDndDsgfHworBCOTY5eqwpgta8fE8TO30xPxEsvulMaz27TyS

