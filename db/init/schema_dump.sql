--
-- PostgreSQL database dump
--

\restrict 7XqGb5RXmPj54ZXny7vThQKMMimohmSMr8fvt0CFaAf2yEktcSf60yxldeTz86T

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

ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS fk_userid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS fk_userid;
ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS fk_sendid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS fk_routeid;
ALTER TABLE IF EXISTS ONLY public.users DROP CONSTRAINT IF EXISTS users_pkey;
ALTER TABLE IF EXISTS ONLY public.routes DROP CONSTRAINT IF EXISTS routes_pkey;
ALTER TABLE IF EXISTS ONLY public.videos DROP CONSTRAINT IF EXISTS pk_videoid;
ALTER TABLE IF EXISTS ONLY public.sends DROP CONSTRAINT IF EXISTS pk_sendid;
ALTER TABLE IF EXISTS public.videos ALTER COLUMN video_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.sends ALTER COLUMN send_id DROP DEFAULT;
ALTER TABLE IF EXISTS public.routes ALTER COLUMN route_id DROP DEFAULT;
DROP SEQUENCE IF EXISTS public.videos_video_id_seq;
DROP TABLE IF EXISTS public.videos;
DROP TABLE IF EXISTS public.users;
DROP SEQUENCE IF EXISTS public.sends_send_id_seq;
DROP TABLE IF EXISTS public.sends;
DROP SEQUENCE IF EXISTS public.routes_route_id_seq;
DROP TABLE IF EXISTS public.routes;
SET default_tablespace = '';

SET default_table_access_method = heap;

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
    permission text DEFAULT 'Climber'::text NOT NULL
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
-- Data for Name: routes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.routes VALUES (1, '2026-10-20', true, 'beginner', 'green', 0.16, 0.55, 'Left Slab');
INSERT INTO public.routes VALUES (2, '2026-10-20', true, 'intermediate', 'orange', 0.44, 0.62, 'Overhang');
INSERT INTO public.routes VALUES (3, '2026-10-20', true, 'beginner', 'blue', 0.64, 0.5, 'Overhang');
INSERT INTO public.routes VALUES (4, '2026-10-20', true, 'expert', 'yellow', 0.86, 0.68, 'Right Slab');
INSERT INTO public.routes VALUES (5, '2026-10-20', true, 'intermediate', 'blue', 0.207, 0.191, 'Left Slab');
INSERT INTO public.routes VALUES (6, '2026-10-20', true, 'advanced', 'red', 0.489, 0.88, 'Overhang');


--
-- Data for Name: sends; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.sends VALUES (1, 'd757b893-94e7-41df-a995-14184e23f1a5', 1, 1, 2, '2026-10-20');


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.users VALUES ('d757b893-94e7-41df-a995-14184e23f1a5', 'test', 'test@vt.edu', '$2b$12$b4ViSUpqm9w/5odRfi6jouSpThdzBcTP5opQyf3KoDE1SuSKt2Hsm', 'Admin');
INSERT INTO public.users VALUES ('51d9653b-e38d-46d2-982f-d14fe6726ed3', 'Hokie Bird', 'hokie@vt.edu', '$2b$12$cZMNYdZiZpo.bm21te97JeA5BMx59S4gNk/xnYBaOtYBuqhAiZeMa', 'Climber');


--
-- Data for Name: videos; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Name: routes_route_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.routes_route_id_seq', 6, true);


--
-- Name: sends_send_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.sends_send_id_seq', 1, true);


--
-- Name: videos_video_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.videos_video_id_seq', 1, false);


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
-- PostgreSQL database dump complete
--

\unrestrict 7XqGb5RXmPj54ZXny7vThQKMMimohmSMr8fvt0CFaAf2yEktcSf60yxldeTz86T

