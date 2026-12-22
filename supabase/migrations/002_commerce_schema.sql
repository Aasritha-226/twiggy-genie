
-- Twiggy Genie
-- Migration 002: Commerce database schema
-- Requires migration 001 to be applied.

BEGIN;

-- ==========================================
-- 1. CARTS
-- ==========================================

CREATE TABLE public.carts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL UNIQUE
        REFERENCES public.profiles(id) ON DELETE CASCADE,

    restaurant_id text
        REFERENCES public.restaurants(id),

    version bigint NOT NULL DEFAULT 1
        CHECK (version >= 1),

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now()
);

-- ==========================================
-- 2. CART ITEMS
-- ==========================================

CREATE TABLE public.cart_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    cart_id uuid NOT NULL
        REFERENCES public.carts(id) ON DELETE CASCADE,

    dish_id text NOT NULL
        REFERENCES public.dishes(id),

    quantity integer NOT NULL
        CHECK (quantity BETWEEN 1 AND 99),

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT unique_cart_dish
        UNIQUE (cart_id, dish_id)
);

-- ==========================================
-- 3. ORDERS
-- ==========================================

CREATE TABLE public.orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL
        REFERENCES public.profiles(id) ON DELETE CASCADE,

    restaurant_id text NOT NULL
        REFERENCES public.restaurants(id),

    status text NOT NULL DEFAULT 'PLACED'
        CHECK (status IN (
            'PLACED',
            'ACCEPTED',
            'PREPARING',
            'OUT_FOR_DELIVERY',
            'DELIVERED',
            'CANCELLED'
        )),

    subtotal numeric(12,2) NOT NULL
        CHECK (subtotal >= 0),

    delivery_fee numeric(12,2) NOT NULL DEFAULT 0
        CHECK (delivery_fee >= 0),

    total_amount numeric(12,2) NOT NULL
        CHECK (total_amount >= 0),

    delivery_address text NOT NULL,

    delivery_lat double precision NOT NULL
        CHECK (delivery_lat BETWEEN -90 AND 90),

    delivery_lng double precision NOT NULL
        CHECK (delivery_lng BETWEEN -180 AND 180),

    estimated_delivery_minutes integer NOT NULL
        CHECK (estimated_delivery_minutes > 0),

    placed_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    cancelled_at timestamptz,

    delivered_at timestamptz,

    CONSTRAINT valid_order_total
        CHECK (total_amount = subtotal + delivery_fee)
);

-- ==========================================
-- 4. ORDER ITEMS
-- ==========================================

CREATE TABLE public.order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    order_id uuid NOT NULL
        REFERENCES public.orders(id) ON DELETE CASCADE,

    dish_id text NOT NULL
        REFERENCES public.dishes(id),

    dish_name text NOT NULL,

    quantity integer NOT NULL
        CHECK (quantity BETWEEN 1 AND 99),

    unit_price numeric(10,2) NOT NULL
        CHECK (unit_price >= 0),

    line_total numeric(12,2)
        GENERATED ALWAYS AS
        (quantity * unit_price) STORED,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT unique_order_dish
        UNIQUE (order_id, dish_id)
);

-- ==========================================
-- 5. ORDER CONFIRMATIONS
-- ==========================================

CREATE TABLE public.order_confirmations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL
        REFERENCES public.profiles(id) ON DELETE CASCADE,

    cart_id uuid NOT NULL
        REFERENCES public.carts(id) ON DELETE CASCADE,

    cart_version bigint NOT NULL
        CHECK (cart_version >= 1),

    total_amount numeric(12,2) NOT NULL
        CHECK (total_amount >= 0),

    -- Immutable checkout snapshot.
    preview_snapshot jsonb NOT NULL
        CHECK (jsonb_typeof(preview_snapshot) = 'object'),

    requires_extra_confirmation boolean
        GENERATED ALWAYS AS
        (total_amount > 2000) STORED,

    extra_confirmed_at timestamptz,

    created_at timestamptz NOT NULL DEFAULT now(),

    expires_at timestamptz NOT NULL
        DEFAULT (now() + interval '5 minutes'),

    consumed_at timestamptz,

    invalidated_at timestamptz,

    order_id uuid UNIQUE
        REFERENCES public.orders(id) ON DELETE CASCADE,

    CONSTRAINT valid_confirmation_expiry
        CHECK (expires_at > created_at),

    CONSTRAINT valid_confirmation_consumption
        CHECK (
            (consumed_at IS NULL AND order_id IS NULL)
            OR
            (consumed_at IS NOT NULL AND order_id IS NOT NULL)
        ),

    CONSTRAINT valid_confirmation_state
        CHECK (
            consumed_at IS NULL
            OR invalidated_at IS NULL
        ),

    CONSTRAINT valid_extra_confirmation
        CHECK (
            consumed_at IS NULL
            OR total_amount <= 2000
            OR extra_confirmed_at IS NOT NULL
        )
);

-- ==========================================
-- 6. PERFORMANCE INDEXES
-- ==========================================

CREATE INDEX idx_cart_items_dish
    ON public.cart_items(dish_id);

CREATE INDEX idx_orders_user
    ON public.orders(user_id, placed_at DESC);

CREATE INDEX idx_orders_restaurant
    ON public.orders(restaurant_id);

CREATE INDEX idx_orders_status
    ON public.orders(status);

CREATE INDEX idx_order_items_dish
    ON public.order_items(dish_id);

CREATE INDEX idx_confirmations_user
    ON public.order_confirmations(user_id);

CREATE INDEX idx_confirmations_cart
    ON public.order_confirmations(cart_id);

CREATE INDEX idx_confirmations_expiry
    ON public.order_confirmations(expires_at);

-- ==========================================
-- 7. ENABLE ROW LEVEL SECURITY
-- ==========================================

ALTER TABLE public.carts
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.cart_items
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.orders
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_items
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_confirmations
    ENABLE ROW LEVEL SECURITY;

-- ==========================================
-- 8. CUSTOMER READ POLICIES
-- ==========================================

CREATE POLICY "Users can view own cart"
ON public.carts
FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can view own cart items"
ON public.cart_items
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.carts c
        WHERE c.id = cart_items.cart_id
        AND c.user_id = (SELECT auth.uid())
    )
);

CREATE POLICY "Users can view own orders"
ON public.orders
FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can view own order items"
ON public.order_items
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.orders o
        WHERE o.id = order_items.order_id
        AND o.user_id = (SELECT auth.uid())
    )
);

-- Confirmation records remain backend-only.

-- ==========================================
-- 9. SECURE DATABASE PERMISSIONS
-- ==========================================

REVOKE ALL ON TABLE
    public.carts,
    public.cart_items,
    public.orders,
    public.order_items,
    public.order_confirmations
FROM PUBLIC, anon, authenticated, service_role;

-- Customers can read their own commerce data.
-- All mutations must go through our backend.

GRANT SELECT ON TABLE
    public.carts,
    public.cart_items,
    public.orders,
    public.order_items
TO authenticated;

-- Backend permissions.

GRANT SELECT, INSERT, UPDATE ON TABLE
    public.carts,
    public.orders,
    public.order_confirmations
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.cart_items
TO service_role;

GRANT SELECT, INSERT
ON TABLE public.order_items
TO service_role;

COMMIT;
