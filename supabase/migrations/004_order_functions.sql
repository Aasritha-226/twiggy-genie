
BEGIN;

-- =====================================================
-- TWIGGY GENIE
-- Migration 004: Secure order checkout functions
-- =====================================================


-- =====================================================
-- FUNCTION 1: Build and validate order preview
-- =====================================================

CREATE OR REPLACE FUNCTION public.build_order_preview(
    p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_profile public.profiles%ROWTYPE;
    v_cart public.carts%ROWTYPE;
    v_restaurant public.restaurants%ROWTYPE;

    v_item record;
    v_snapshot jsonb;

    v_max_prep integer := 0;

    v_haversine double precision;
    v_distance_km double precision;
    v_travel_minutes integer;
    v_eta_minutes integer;

BEGIN

    -- Lock customer profile first.
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;


    -- Validate delivery address.
    IF v_profile.delivery_address IS NULL
        OR btrim(v_profile.delivery_address) = ''
        OR v_profile.city IS NULL
        OR btrim(v_profile.city) = ''
    THEN
        RAISE EXCEPTION 'DELIVERY_ADDRESS_REQUIRED';
    END IF;


    -- Validate delivery coordinates.
    IF v_profile.lat IS NULL
        OR v_profile.lng IS NULL
        OR NOT (v_profile.lat BETWEEN -90 AND 90)
        OR NOT (v_profile.lng BETWEEN -180 AND 180)
    THEN
        RAISE EXCEPTION 'INVALID_DELIVERY_COORDINATES';
    END IF;


    -- Lock the customer's cart.
    SELECT *
    INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPTY_CART';
    END IF;


    IF v_cart.restaurant_id IS NULL THEN
        RAISE EXCEPTION 'EMPTY_CART';
    END IF;


    IF NOT EXISTS (
        SELECT 1
        FROM public.cart_items
        WHERE cart_id = v_cart.id
    ) THEN
        RAISE EXCEPTION 'EMPTY_CART';
    END IF;


    -- Retrieve and lock restaurant.
    SELECT *
    INTO v_restaurant
    FROM public.restaurants
    WHERE id = v_cart.restaurant_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESTAURANT_NOT_FOUND';
    END IF;


    IF NOT v_restaurant.is_open THEN
        RAISE EXCEPTION 'RESTAURANT_CLOSED';
    END IF;


    IF v_restaurant.city IS DISTINCT FROM v_profile.city THEN
        RAISE EXCEPTION 'RESTAURANT_CITY_MISMATCH';
    END IF;


    IF NOT (v_restaurant.lat BETWEEN -90 AND 90)
        OR NOT (v_restaurant.lng BETWEEN -180 AND 180)
    THEN
        RAISE EXCEPTION 'INVALID_RESTAURANT_COORDINATES';
    END IF;


    -- Revalidate every cart item.
    FOR v_item IN

        SELECT
            ci.dish_id,
            ci.quantity,
            d.restaurant_id,
            d.prep_minutes

        FROM public.cart_items AS ci

        JOIN public.dishes AS d
            ON d.id = ci.dish_id

        WHERE ci.cart_id = v_cart.id

        ORDER BY ci.dish_id

        FOR SHARE OF ci, d

    LOOP

        -- Prevent mixed-restaurant carts.
        IF v_item.restaurant_id
            IS DISTINCT FROM v_cart.restaurant_id
        THEN
            RAISE EXCEPTION 'RESTAURANT_CONFLICT';
        END IF;


        -- Reuse existing dietary and allergy guardrails.
        PERFORM public.assert_dish_allowed(
            p_user_id,
            v_item.dish_id
        );


        -- Assume dishes can be prepared in parallel.
        v_max_prep := GREATEST(
            v_max_prep,
            v_item.prep_minutes
        );

    END LOOP;


    -- Calculate geographical distance using Haversine.
    v_haversine :=

        power(
            sin(
                radians(
                    v_profile.lat - v_restaurant.lat
                ) / 2
            ),
            2
        )

        +

        cos(radians(v_restaurant.lat))
        * cos(radians(v_profile.lat))

        * power(
            sin(
                radians(
                    v_profile.lng - v_restaurant.lng
                ) / 2
            ),
            2
        );


    -- Clamp to avoid floating-point rounding errors.
    v_haversine := LEAST(
        1.0,
        GREATEST(0.0, v_haversine)
    );


    v_distance_km :=

        6371.0 * 2.0 *

        atan2(
            sqrt(v_haversine),
            sqrt(1.0 - v_haversine)
        );


    -- Simulated delivery speed: 20 km/h.
    -- Minimum travel time: 5 minutes.
    v_travel_minutes := GREATEST(
        5,
        ceil(
            (v_distance_km / 20.0) * 60.0
        )::integer
    );


    v_eta_minutes :=
        v_max_prep + v_travel_minutes;


    -- Retrieve database-controlled cart prices.
    v_snapshot := public.get_cart_snapshot(
        p_user_id
    );


    -- Add delivery and checkout information.
    RETURN v_snapshot || jsonb_build_object(

        'delivery_address',
        v_profile.delivery_address,

        'delivery_city',
        v_profile.city,

        'delivery_lat',
        v_profile.lat,

        'delivery_lng',
        v_profile.lng,

        'distance_km',
        round(v_distance_km::numeric, 2),

        'prep_minutes',
        v_max_prep,

        'travel_minutes',
        v_travel_minutes,

        'estimated_delivery_minutes',
        v_eta_minutes,

        'saved_diet',
        v_profile.diet,

        'saved_allergens',
        to_jsonb(v_profile.allergens)

    );

END;
$$;


-- Restrict execution to the trusted backend.
REVOKE ALL ON FUNCTION
    public.build_order_preview(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.build_order_preview(uuid)
TO service_role;


-- Additional checkout functions will be added below.


-- =====================================================
-- FUNCTION 2: Generate secure order confirmation
-- =====================================================

CREATE OR REPLACE FUNCTION public.preview_order(
    p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE

    v_preview jsonb;

    v_cart_id uuid;
    v_cart_version bigint;
    v_total_amount numeric(12, 2);

    v_confirmation public.order_confirmations%ROWTYPE;

    v_now timestamptz;

BEGIN

    -- Validate and lock the current cart.
    v_preview := public.build_order_preview(
        p_user_id
    );


    -- Extract trusted values from the database preview.
    v_cart_id :=
        (v_preview ->> 'cart_id')::uuid;

    v_cart_version :=
        (v_preview ->> 'version')::bigint;

    v_total_amount :=
        (v_preview ->> 'total_amount')::numeric;


    -- Use the current time after acquiring locks.
    v_now := clock_timestamp();


    -- Invalidate previous unused confirmations.
    -- Only the latest preview should remain valid.
    UPDATE public.order_confirmations

    SET invalidated_at = v_now

    WHERE user_id = p_user_id
        AND cart_id = v_cart_id
        AND consumed_at IS NULL
        AND invalidated_at IS NULL;


    -- Generate a new confirmation record.
    INSERT INTO public.order_confirmations (

        user_id,
        cart_id,
        cart_version,
        total_amount,
        preview_snapshot,
        created_at,
        expires_at

    )
    VALUES (

        p_user_id,
        v_cart_id,
        v_cart_version,
        v_total_amount,
        v_preview,
        v_now,
        v_now + interval '5 minutes'

    )
    RETURNING *
    INTO v_confirmation;


    -- Return structured order preview and confirmation.
    RETURN v_preview || jsonb_build_object(

        'confirmation_id',
        v_confirmation.id,

        'confirmation_required',
        true,

        'requires_extra_confirmation',
        v_confirmation.requires_extra_confirmation,

        'extra_confirmation_completed',
        false,

        'created_at',
        v_confirmation.created_at,

        'expires_at',
        v_confirmation.expires_at,

        'confirmation_validity_seconds',
        300,

        'message',
        CASE

            WHEN v_confirmation.requires_extra_confirmation
            THEN
                'Review the order and obtain explicit '
                || 'customer approval. An additional '
                || 'confirmation is required because '
                || 'the total exceeds Rs. 2000.'

            ELSE
                'Review the order and obtain explicit '
                || 'customer approval before placing it.'

        END

    );

END;
$$;


-- Restrict execution to the trusted backend.
REVOKE ALL ON FUNCTION
    public.preview_order(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.preview_order(uuid)
TO service_role;


-- Additional confirmation and checkout functions follow.

-- =====================================================
-- FUNCTION 3: Confirm high-value orders
-- =====================================================

CREATE OR REPLACE FUNCTION public.confirm_high_value_order(
    p_user_id uuid,
    p_confirmation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE

    v_profile public.profiles%ROWTYPE;
    v_cart public.carts%ROWTYPE;

    v_confirmation public.order_confirmations%ROWTYPE;

    v_current_preview jsonb;

    v_now timestamptz;

BEGIN

    -- Lock profile first to maintain consistent
    -- locking order across all commerce functions.
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;


    -- Lock the current customer's cart.
    SELECT *
    INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPTY_CART';
    END IF;


    -- Retrieve confirmation belonging only
    -- to the authenticated customer.
    SELECT *
    INTO v_confirmation
    FROM public.order_confirmations
    WHERE id = p_confirmation_id
        AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIRMATION_NOT_FOUND';
    END IF;


    -- Reject confirmations that have already been used.
    IF v_confirmation.consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_ALREADY_USED';
    END IF;


    -- Reject invalidated confirmations.
    IF v_confirmation.invalidated_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_INVALIDATED';
    END IF;


    -- Reject expired confirmations.
    IF v_confirmation.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'CONFIRMATION_EXPIRED';
    END IF;


    -- Ensure confirmation belongs to the current cart.
    IF v_confirmation.cart_id
        IS DISTINCT FROM v_cart.id
    THEN
        RAISE EXCEPTION 'CONFIRMATION_CART_MISMATCH';
    END IF;


    -- Ensure the cart has not changed.
    IF v_confirmation.cart_version
        IS DISTINCT FROM v_cart.version
    THEN
        RAISE EXCEPTION 'CART_CHANGED';
    END IF;


    -- Additional confirmation is required only
    -- for orders exceeding Rs. 2000.
    IF NOT v_confirmation.requires_extra_confirmation THEN
        RAISE EXCEPTION 'EXTRA_CONFIRMATION_NOT_REQUIRED';
    END IF;


    -- Revalidate the entire current order.
    v_current_preview := public.build_order_preview(
        p_user_id
    );


    -- Reject changes to prices, items, address,
    -- dietary restrictions or other preview details.
    IF v_current_preview
        IS DISTINCT FROM v_confirmation.preview_snapshot
    THEN
        RAISE EXCEPTION 'ORDER_PREVIEW_CHANGED';
    END IF;


    -- Explicitly verify the approved total.
    IF (v_current_preview ->> 'total_amount')::numeric
        IS DISTINCT FROM v_confirmation.total_amount
    THEN
        RAISE EXCEPTION 'ORDER_TOTAL_CHANGED';
    END IF;


    -- Recheck expiration after validation.
    v_now := clock_timestamp();

    IF v_confirmation.expires_at <= v_now THEN
        RAISE EXCEPTION 'CONFIRMATION_EXPIRED';
    END IF;


    -- Record the additional confirmation.
    -- Preserve the original timestamp on repeated calls.
    UPDATE public.order_confirmations

    SET extra_confirmed_at = COALESCE(
        extra_confirmed_at,
        v_now
    )

    WHERE id = v_confirmation.id
        AND user_id = p_user_id

    RETURNING *
    INTO v_confirmation;


    -- Return structured confirmation information.
    RETURN jsonb_build_object(

        'confirmation_id',
        v_confirmation.id,

        'cart_id',
        v_confirmation.cart_id,

        'cart_version',
        v_confirmation.cart_version,

        'total_amount',
        v_confirmation.total_amount,

        'requires_extra_confirmation',
        true,

        'extra_confirmation_completed',
        true,

        'extra_confirmed_at',
        v_confirmation.extra_confirmed_at,

        'expires_at',
        v_confirmation.expires_at,

        'message',
        'Additional confirmation recorded. '
        || 'The order is ready for placement '
        || 'before the confirmation expires.'

    );

END;
$$;


-- Restrict execution to the trusted backend.
REVOKE ALL ON FUNCTION
    public.confirm_high_value_order(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.confirm_high_value_order(uuid, uuid)
TO service_role;


-- Atomic order placement function follows.

-- =====================================================
-- FUNCTION 4: Atomic order placement
-- =====================================================

CREATE OR REPLACE FUNCTION public.place_order(
    p_user_id uuid,
    p_confirmation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE

    v_profile public.profiles%ROWTYPE;
    v_cart public.carts%ROWTYPE;

    v_confirmation public.order_confirmations%ROWTYPE;
    v_order public.orders%ROWTYPE;

    v_current_preview jsonb;
    v_order_items jsonb;

    v_now timestamptz;

BEGIN

    -- A confirmation ID is mandatory.
    IF p_confirmation_id IS NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_REQUIRED';
    END IF;


    -- Lock the customer profile.
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;


    -- Lock the customer's cart.
    SELECT *
    INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPTY_CART';
    END IF;


    -- Lock confirmation and verify ownership.
    SELECT *
    INTO v_confirmation
    FROM public.order_confirmations
    WHERE id = p_confirmation_id
        AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIRMATION_NOT_FOUND';
    END IF;


    -- Prevent reuse of a consumed confirmation.
    IF v_confirmation.consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_ALREADY_USED';
    END IF;


    -- Reject invalidated confirmations.
    IF v_confirmation.invalidated_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_INVALIDATED';
    END IF;


    -- Reject expired confirmations.
    IF v_confirmation.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'CONFIRMATION_EXPIRED';
    END IF;


    -- Verify confirmation belongs to this cart.
    IF v_confirmation.cart_id
        IS DISTINCT FROM v_cart.id
    THEN
        RAISE EXCEPTION 'CONFIRMATION_CART_MISMATCH';
    END IF;


    -- Verify the cart version has not changed.
    IF v_confirmation.cart_version
        IS DISTINCT FROM v_cart.version
    THEN
        RAISE EXCEPTION 'CART_CHANGED';
    END IF;


    -- Enforce additional confirmation above Rs. 2000.
    IF v_confirmation.requires_extra_confirmation
        AND v_confirmation.extra_confirmed_at IS NULL
    THEN
        RAISE EXCEPTION 'EXTRA_CONFIRMATION_REQUIRED';
    END IF;


    -- Revalidate the complete current order.
    v_current_preview := public.build_order_preview(
        p_user_id
    );


    -- Verify the total has not changed.
    IF (v_current_preview ->> 'total_amount')::numeric
        IS DISTINCT FROM v_confirmation.total_amount
    THEN
        RAISE EXCEPTION 'ORDER_TOTAL_CHANGED';
    END IF;


    -- Reject any changes to the validated preview.
    IF v_current_preview
        IS DISTINCT FROM v_confirmation.preview_snapshot
    THEN
        RAISE EXCEPTION 'ORDER_PREVIEW_CHANGED';
    END IF;


    -- Recheck expiry immediately before checkout.
    v_now := clock_timestamp();

    IF v_confirmation.expires_at <= v_now THEN
        RAISE EXCEPTION 'CONFIRMATION_EXPIRED';
    END IF;


    -- Create the order using trusted database values.
    INSERT INTO public.orders (

        user_id,
        restaurant_id,
        status,
        subtotal,
        delivery_fee,
        total_amount,
        delivery_address,
        delivery_lat,
        delivery_lng,
        estimated_delivery_minutes,
        placed_at,
        updated_at

    )
    VALUES (

        p_user_id,

        v_cart.restaurant_id,

        'PLACED',

        (v_current_preview ->> 'subtotal')::numeric,

        (v_current_preview ->> 'delivery_fee')::numeric,

        (v_current_preview ->> 'total_amount')::numeric,

        v_current_preview ->> 'delivery_address',

        (v_current_preview ->> 'delivery_lat')::double precision,

        (v_current_preview ->> 'delivery_lng')::double precision,

        (v_current_preview ->> 'estimated_delivery_minutes')::integer,

        v_now,

        v_now

    )
    RETURNING *
    INTO v_order;


    -- Preserve the ordered dishes and their prices.
    INSERT INTO public.order_items (

        order_id,
        dish_id,
        dish_name,
        quantity,
        unit_price,
        created_at

    )

    SELECT

        v_order.id,
        d.id,
        d.name,
        ci.quantity,
        d.price,
        v_now

    FROM public.cart_items AS ci

    JOIN public.dishes AS d
        ON d.id = ci.dish_id

    WHERE ci.cart_id = v_cart.id;


    -- Mark the confirmation as consumed.
    UPDATE public.order_confirmations

    SET
        consumed_at = v_now,
        order_id = v_order.id

    WHERE id = v_confirmation.id
        AND user_id = p_user_id
        AND consumed_at IS NULL
        AND invalidated_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIRMATION_CONSUMPTION_FAILED';
    END IF;


    -- Invalidate any remaining unused confirmations.
    UPDATE public.order_confirmations

    SET invalidated_at = v_now

    WHERE cart_id = v_cart.id
        AND user_id = p_user_id
        AND consumed_at IS NULL
        AND invalidated_at IS NULL;


    -- Remove all items from the completed cart.
    DELETE FROM public.cart_items
    WHERE cart_id = v_cart.id;


    -- Reset cart while preserving its identity.
    UPDATE public.carts

    SET
        restaurant_id = NULL,
        version = version + 1,
        updated_at = v_now

    WHERE id = v_cart.id
        AND user_id = p_user_id;


    -- Build structured order item response.
    SELECT COALESCE(

        jsonb_agg(

            jsonb_build_object(

                'dish_id',
                oi.dish_id,

                'dish_name',
                oi.dish_name,

                'quantity',
                oi.quantity,

                'unit_price',
                oi.unit_price,

                'line_total',
                oi.line_total

            )

            ORDER BY oi.dish_id

        ),

        '[]'::jsonb

    )

    INTO v_order_items

    FROM public.order_items AS oi

    WHERE oi.order_id = v_order.id;


    -- Return the successfully placed order.
    RETURN jsonb_build_object(

        'success',
        true,

        'order_id',
        v_order.id,

        'confirmation_id',
        v_confirmation.id,

        'status',
        v_order.status,

        'restaurant_id',
        v_order.restaurant_id,

        'restaurant_name',
        v_current_preview -> 'restaurant' ->> 'name',

        'items',
        v_order_items,

        'item_count',
        (v_current_preview ->> 'item_count')::integer,

        'subtotal',
        v_order.subtotal,

        'delivery_fee',
        v_order.delivery_fee,

        'total_amount',
        v_order.total_amount,

        'delivery_address',
        v_order.delivery_address,

        'estimated_delivery_minutes',
        v_order.estimated_delivery_minutes,

        'placed_at',
        v_order.placed_at,

        'estimated_delivery_at',
        v_order.placed_at
            + make_interval(
                mins => v_order.estimated_delivery_minutes
            ),

        'confirmation_consumed',
        true,

        'cart_cleared',
        true,

        'message',
        'Order placed successfully.'

    );

END;
$$;


-- Restrict execution to the trusted backend.
REVOKE ALL ON FUNCTION
    public.place_order(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.place_order(uuid, uuid)
TO service_role;


-- =====================================================
-- END OF MIGRATION 004
-- =====================================================

COMMIT;
