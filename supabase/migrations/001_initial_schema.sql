
BEGIN;

CREATE TABLE public.restaurants (
    id text NOT NULL,
    name text NOT NULL,
    city text NOT NULL,
    cuisine text NOT NULL,
    description text,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    rating numeric(2,1),
    open_hours text,
    is_open boolean DEFAULT true NOT NULL,
    price_band integer,
    CONSTRAINT restaurants_pkey PRIMARY KEY (id),
    CONSTRAINT restaurants_price_band_check CHECK (((price_band >= 1) AND (price_band <= 3))),
    CONSTRAINT restaurants_rating_check CHECK (((rating >= (0)::numeric) AND (rating <= (5)::numeric)))
);

CREATE TABLE public.dishes (
    id text NOT NULL,
    restaurant_id text NOT NULL,
    name text NOT NULL,
    veg_type text NOT NULL,
    jain_friendly boolean DEFAULT false NOT NULL,
    spice_level integer,
    allergens text[] DEFAULT '{}'::text[] NOT NULL,
    price numeric(10,2) NOT NULL,
    prep_minutes integer NOT NULL,
    rating numeric(2,1),
    CONSTRAINT dishes_pkey PRIMARY KEY (id),
    CONSTRAINT dishes_prep_minutes_check CHECK ((prep_minutes > 0)),
    CONSTRAINT dishes_price_check CHECK ((price >= (0)::numeric)),
    CONSTRAINT dishes_rating_check CHECK (((rating >= (0)::numeric) AND (rating <= (5)::numeric))),
    CONSTRAINT dishes_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id),
    CONSTRAINT dishes_spice_level_check CHECK (((spice_level >= 0) AND (spice_level <= 5))),
    CONSTRAINT dishes_veg_type_check CHECK ((veg_type = ANY (ARRAY['veg'::text, 'egg'::text, 'nonveg'::text])))
);

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    full_name text,
    city text,
    delivery_address text,
    lat double precision,
    lng double precision,
    diet text DEFAULT 'nonveg'::text NOT NULL,
    allergens text[] DEFAULT '{}'::text[] NOT NULL,
    budget numeric(10,2) DEFAULT 500 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT profiles_budget_check CHECK ((budget >= (0)::numeric)),
    CONSTRAINT profiles_diet_check CHECK ((diet = ANY (ARRAY['veg'::text, 'jain'::text, 'eggetarian'::text, 'nonveg'::text]))),
    CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT profiles_pkey PRIMARY KEY (id)
);

CREATE INDEX idx_restaurants_city ON public.restaurants USING btree (city);

CREATE INDEX idx_restaurants_cuisine ON public.restaurants USING btree (cuisine);

CREATE INDEX idx_dishes_restaurant ON public.dishes USING btree (restaurant_id);

CREATE INDEX idx_dishes_veg_type ON public.dishes USING btree (veg_type);

CREATE INDEX idx_dishes_price ON public.dishes USING btree (price);

CREATE INDEX idx_dishes_allergens ON public.dishes USING gin (allergens);

ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dishes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);

REVOKE ALL ON TABLE public.restaurants, public.dishes, public.profiles FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.restaurants, public.dishes, public.profiles TO service_role;

GRANT SELECT ON TABLE public.profiles TO authenticated;

COMMIT;
