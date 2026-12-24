
BEGIN;

-- =====================================================
-- 1. REFRESH ORDER STATUS
-- =====================================================

CREATE OR REPLACE FUNCTION public.refresh_order_status(
    p_user_id uuid,
    p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_order public.orders%ROWTYPE;
    v_elapsed double precision;
    v_new_status text;
    v_now timestamptz;
BEGIN
    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ORDER_NOT_FOUND';
    END IF;

    -- Terminal states must never change.
    IF v_order.status IN ('DELIVERED', 'CANCELLED') THEN
        RETURN pg_catalog.to_jsonb(v_order);
    END IF;

    v_now := pg_catalog.clock_timestamp();

    v_elapsed := GREATEST(
        0,
        EXTRACT(EPOCH FROM (v_now - v_order.placed_at))
    );

    v_new_status := CASE
        WHEN v_elapsed >= 90 THEN 'DELIVERED'
        WHEN v_elapsed >= 60 THEN 'OUT_FOR_DELIVERY'
        WHEN v_elapsed >= 30 THEN 'PREPARING'
        WHEN v_elapsed >= 15 THEN 'ACCEPTED'
        ELSE 'PLACED'
    END;

    -- Prevent backwards status transitions.
    IF array_position(
        ARRAY[
            'PLACED',
            'ACCEPTED',
            'PREPARING',
            'OUT_FOR_DELIVERY',
            'DELIVERED'
        ],
        v_new_status
    ) > array_position(
        ARRAY[
            'PLACED',
            'ACCEPTED',
            'PREPARING',
            'OUT_FOR_DELIVERY',
            'DELIVERED'
        ],
        v_order.status
    ) THEN

        UPDATE public.orders
        SET
            status = v_new_status,
            updated_at = v_now,
            delivered_at = CASE
                WHEN v_new_status = 'DELIVERED'
                THEN placed_at + interval '90 seconds'
                ELSE delivered_at
            END
        WHERE id = p_order_id
          AND user_id = p_user_id
        RETURNING * INTO v_order;

    END IF;

    RETURN pg_catalog.to_jsonb(v_order);
END;
$$;


-- =====================================================
-- 2. TRACK ORDER
-- =====================================================

CREATE OR REPLACE FUNCTION public.track_order(
    p_user_id uuid,
    p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_order jsonb;
    v_items jsonb;
    v_restaurant_name text;
    v_elapsed double precision;
    v_remaining integer;
    v_status text;
BEGIN
    v_order := public.refresh_order_status(
        p_user_id,
        p_order_id
    );

    v_status := v_order->>'status';

    SELECT name
    INTO v_restaurant_name
    FROM public.restaurants
    WHERE id = v_order->>'restaurant_id';

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'dish_id', oi.dish_id,
                'dish_name', oi.dish_name,
                'quantity', oi.quantity,
                'unit_price', oi.unit_price,
                'line_total', oi.line_total
            )
            ORDER BY oi.dish_id
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM public.order_items oi
    WHERE oi.order_id = p_order_id;

    v_elapsed := GREATEST(
        0,
        EXTRACT(
            EPOCH FROM (
                pg_catalog.clock_timestamp()
                - (v_order->>'placed_at')::timestamptz
            )
        )
    );

    v_remaining := CASE
        WHEN v_status IN ('DELIVERED', 'CANCELLED')
        THEN 0
        ELSE GREATEST(
            0,
            CEIL(90 - v_elapsed)::integer
        )
    END;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'restaurant_id', v_order->>'restaurant_id',
        'restaurant_name', v_restaurant_name,
        'status', v_status,
        'items', v_items,
        'subtotal', (v_order->>'subtotal')::numeric,
        'delivery_fee',
            (v_order->>'delivery_fee')::numeric,
        'total_amount',
            (v_order->>'total_amount')::numeric,
        'delivery_address',
            v_order->>'delivery_address',
        'estimated_delivery_minutes',
            (v_order->>'estimated_delivery_minutes')::integer,
        'placed_at', v_order->>'placed_at',
        'updated_at', v_order->>'updated_at',
        'delivered_at', v_order->>'delivered_at',
        'cancelled_at', v_order->>'cancelled_at',
        'simulation_remaining_seconds', v_remaining,
        'can_cancel',
            v_status IN ('PLACED', 'ACCEPTED', 'PREPARING'),
        'simulation', true,
        'message', CASE v_status
            WHEN 'PLACED'
                THEN 'Your order has been placed.'
            WHEN 'ACCEPTED'
                THEN 'The restaurant accepted your order.'
            WHEN 'PREPARING'
                THEN 'Your food is being prepared.'
            WHEN 'OUT_FOR_DELIVERY'
                THEN 'Your food is on its way.'
            WHEN 'DELIVERED'
                THEN 'Your order has been delivered.'
            WHEN 'CANCELLED'
                THEN 'Your order has been cancelled.'
            ELSE 'Order status updated.'
        END
    );
END;
$$;


-- =====================================================
-- 3. CANCEL ORDER
-- =====================================================

CREATE OR REPLACE FUNCTION public.cancel_order(
    p_user_id uuid,
    p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_order jsonb;
    v_status text;
BEGIN
    -- Refresh and lock before checking cancellation.
    v_order := public.refresh_order_status(
        p_user_id,
        p_order_id
    );

    v_status := v_order->>'status';

    -- Repeated cancellation is safe.
    IF v_status = 'CANCELLED' THEN
        RETURN public.track_order(
            p_user_id,
            p_order_id
        );
    END IF;

    IF v_status = 'DELIVERED' THEN
        RAISE EXCEPTION 'ORDER_ALREADY_DELIVERED';
    END IF;

    IF v_status = 'OUT_FOR_DELIVERY' THEN
        RAISE EXCEPTION 'ORDER_CANCELLATION_NOT_ALLOWED';
    END IF;

    UPDATE public.orders
    SET
        status = 'CANCELLED',
        cancelled_at = pg_catalog.clock_timestamp(),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_order_id
      AND user_id = p_user_id;

    RETURN public.track_order(
        p_user_id,
        p_order_id
    );
END;
$$;


-- =====================================================
-- 4. SECURITY PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION
    public.refresh_order_status(uuid, uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.track_order(uuid, uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.cancel_order(uuid, uuid)
FROM PUBLIC, anon, authenticated;


GRANT EXECUTE ON FUNCTION
    public.refresh_order_status(uuid, uuid)
TO service_role;

GRANT EXECUTE ON FUNCTION
    public.track_order(uuid, uuid)
TO service_role;

GRANT EXECUTE ON FUNCTION
    public.cancel_order(uuid, uuid)
TO service_role;

COMMIT;
