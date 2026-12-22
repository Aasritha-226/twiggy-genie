
-- Twiggy Genie
-- Migration 003: Transactional cart functions
-- Requires migrations 001 and 002.

BEGIN;

-- ==========================================
-- 1. ALLERGEN NORMALIZATION
-- ==========================================

CREATE OR REPLACE FUNCTION public.normalize_food_allergen(
    p_value text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
    SELECT CASE normalized
        WHEN 'peanuts' THEN 'peanut'
        WHEN 'groundnut' THEN 'peanut'
        WHEN 'groundnuts' THEN 'peanut'
        WHEN 'tree_nuts' THEN 'tree_nut'
        WHEN 'treenut' THEN 'tree_nut'
        WHEN 'treenuts' THEN 'tree_nut'
        WHEN 'dairy' THEN 'milk'
        WHEN 'eggs' THEN 'egg'
        WHEN 'soya' THEN 'soy'
        WHEN 'soybeans' THEN 'soy'
        WHEN 'sesame_seeds' THEN 'sesame'
        WHEN 'shell_fish' THEN 'shellfish'
        WHEN 'crustaceans' THEN 'shellfish'
        ELSE normalized
    END
    FROM (
        SELECT replace(
            replace(lower(btrim(p_value)), ' ', '_'),
            '-', '_'
        ) AS normalized
    ) AS value;
$$;

-- ==========================================
-- 2. FOOD SAFETY VALIDATION
-- ==========================================

CREATE OR REPLACE FUNCTION public.assert_dish_allowed(
    p_user_id uuid,
    p_dish_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_profile public.profiles%ROWTYPE;
    v_dish public.dishes%ROWTYPE;
    v_restaurant public.restaurants%ROWTYPE;
    v_conflicts text[];
BEGIN
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;

    SELECT *
    INTO v_dish
    FROM public.dishes
    WHERE id = p_dish_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'DISH_NOT_FOUND';
    END IF;

    SELECT *
    INTO v_restaurant
    FROM public.restaurants
    WHERE id = v_dish.restaurant_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESTAURANT_NOT_FOUND';
    END IF;

    IF v_restaurant.is_open IS NOT TRUE THEN
        RAISE EXCEPTION 'RESTAURANT_CLOSED';
    END IF;

    IF v_profile.city IS NULL
       OR v_profile.city <> v_restaurant.city THEN
        RAISE EXCEPTION 'RESTAURANT_CITY_MISMATCH';
    END IF;

    -- Dietary restrictions.

    IF NOT (
        CASE v_profile.diet
            WHEN 'veg' THEN
                v_dish.veg_type = 'veg'

            WHEN 'jain' THEN
                v_dish.veg_type = 'veg'
                AND v_dish.jain_friendly IS TRUE

            WHEN 'eggetarian' THEN
                v_dish.veg_type IN ('veg', 'egg')

            WHEN 'nonveg' THEN
                v_dish.veg_type IN (
                    'veg', 'egg', 'nonveg'
                )

            ELSE false
        END
    ) THEN
        RAISE EXCEPTION 'DIET_RESTRICTION';
    END IF;

    -- Reject malformed allergen metadata.

    IF v_dish.allergens IS NULL
       OR v_profile.allergens IS NULL
       OR EXISTS (
           SELECT 1
           FROM unnest(
               v_dish.allergens || v_profile.allergens
           ) AS a(value)
           WHERE a.value IS NULL
              OR btrim(a.value) = ''
       ) THEN
        RAISE EXCEPTION 'INVALID_ALLERGEN_METADATA';
    END IF;

    -- Compare normalized allergens.

    SELECT array_agg(DISTINCT
        public.normalize_food_allergen(d.value)
    )
    INTO v_conflicts
    FROM unnest(v_dish.allergens) AS d(value)
    JOIN unnest(v_profile.allergens) AS p(value)
      ON public.normalize_food_allergen(d.value)
       = public.normalize_food_allergen(p.value);

    IF coalesce(cardinality(v_conflicts), 0) > 0 THEN
        RAISE EXCEPTION 'ALLERGEN_RESTRICTION'
        USING DETAIL = array_to_string(v_conflicts, ', ');
    END IF;
END;
$$;

-- ==========================================
-- 3. CART SNAPSHOT
-- ==========================================

CREATE OR REPLACE FUNCTION public.get_cart_snapshot(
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
    v_items jsonb;
    v_restaurant jsonb;
    v_subtotal numeric := 0;
    v_item_count bigint := 0;
    v_delivery_fee numeric := 0;
    v_total numeric := 0;
BEGIN
    SELECT *
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;

    SELECT *
    INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR SHARE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'cart_id', NULL,
            'restaurant', NULL,
            'version', 0,
            'items', '[]'::jsonb,
            'item_count', 0,
            'subtotal', 0,
            'delivery_fee', 0,
            'total_amount', 0,
            'budget', v_profile.budget,
            'over_budget', false,
            'requires_extra_confirmation', false
        );
    END IF;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'city', r.city,
        'cuisine', r.cuisine,
        'is_open', r.is_open
    )
    INTO v_restaurant
    FROM public.restaurants r
    WHERE r.id = v_cart.restaurant_id;

    SELECT
        coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'dish_id', d.id,
                    'dish_name', d.name,
                    'restaurant_id', d.restaurant_id,
                    'quantity', ci.quantity,
                    'unit_price', d.price,
                    'line_total', ci.quantity * d.price,
                    'veg_type', d.veg_type,
                    'jain_friendly', d.jain_friendly,
                    'allergens', d.allergens,
                    'prep_minutes', d.prep_minutes
                )
                ORDER BY ci.created_at, d.id
            ),
            '[]'::jsonb
        ),
        coalesce(sum(ci.quantity * d.price), 0),
        coalesce(sum(ci.quantity), 0)
    INTO
        v_items,
        v_subtotal,
        v_item_count
    FROM public.cart_items ci
    JOIN public.dishes d
        ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart.id;

    v_total := v_subtotal + v_delivery_fee;

    RETURN jsonb_build_object(
        'cart_id', v_cart.id,
        'restaurant', v_restaurant,
        'version', v_cart.version,
        'items', v_items,
        'item_count', v_item_count,
        'subtotal', v_subtotal,
        'delivery_fee', v_delivery_fee,
        'total_amount', v_total,
        'budget', v_profile.budget,
        'over_budget', v_total > v_profile.budget,
        'requires_extra_confirmation', v_total > 2000
    );
END;
$$;

-- ==========================================
-- 4. ATOMIC CART MUTATIONS
-- ==========================================

CREATE OR REPLACE FUNCTION public.mutate_cart(
    p_user_id uuid,
    p_action text,
    p_dish_id text DEFAULT NULL,
    p_quantity integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_cart public.carts%ROWTYPE;
    v_dish public.dishes%ROWTYPE;
    v_existing_quantity integer;
    v_new_quantity integer;
BEGIN
    -- Validate operation.

    IF p_action IS NULL
       OR p_action NOT IN (
           'add', 'update', 'remove', 'clear'
       ) THEN
        RAISE EXCEPTION 'INVALID_CART_ACTION';
    END IF;

    IF p_action IN ('add', 'update', 'remove')
       AND (
           p_dish_id IS NULL
           OR btrim(p_dish_id) = ''
       ) THEN
        RAISE EXCEPTION 'DISH_ID_REQUIRED';
    END IF;

    IF p_action IN ('add', 'update')
       AND (
           p_quantity IS NULL
           OR p_quantity NOT BETWEEN 1 AND 99
       ) THEN
        RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    -- Serialize commerce mutations for this user.

    PERFORM 1
    FROM public.profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND';
    END IF;

    -- Find and lock the user's cart.

    SELECT *
    INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        IF p_action = 'clear' THEN
            RETURN public.get_cart_snapshot(p_user_id);
        END IF;

        IF p_action <> 'add' THEN
            RAISE EXCEPTION 'CART_NOT_FOUND';
        END IF;

        INSERT INTO public.carts (user_id)
        VALUES (p_user_id)
        RETURNING * INTO v_cart;
    END IF;

    -- ======================================
    -- ADD OR UPDATE DISH
    -- ======================================

    IF p_action IN ('add', 'update') THEN

        PERFORM public.assert_dish_allowed(
            p_user_id,
            p_dish_id
        );

        SELECT *
        INTO v_dish
        FROM public.dishes
        WHERE id = p_dish_id;

        -- Prevent mixing restaurants.

        IF v_cart.restaurant_id IS NOT NULL
           AND v_cart.restaurant_id
               <> v_dish.restaurant_id THEN
            RAISE EXCEPTION 'RESTAURANT_CONFLICT';
        END IF;

        SELECT quantity
        INTO v_existing_quantity
        FROM public.cart_items
        WHERE cart_id = v_cart.id
          AND dish_id = p_dish_id;

        IF p_action = 'add' THEN
            v_new_quantity :=
                coalesce(v_existing_quantity, 0)
                + p_quantity;
        ELSE
            IF v_existing_quantity IS NULL THEN
                RAISE EXCEPTION 'CART_ITEM_NOT_FOUND';
            END IF;

            v_new_quantity := p_quantity;
        END IF;

        IF v_new_quantity NOT BETWEEN 1 AND 99 THEN
            RAISE EXCEPTION 'QUANTITY_LIMIT_EXCEEDED';
        END IF;

        INSERT INTO public.cart_items (
            cart_id,
            dish_id,
            quantity
        )
        VALUES (
            v_cart.id,
            p_dish_id,
            v_new_quantity
        )
        ON CONFLICT (cart_id, dish_id)
        DO UPDATE SET
            quantity = EXCLUDED.quantity,
            updated_at = now();

        UPDATE public.carts
        SET restaurant_id = v_dish.restaurant_id
        WHERE id = v_cart.id;

    -- ======================================
    -- REMOVE DISH
    -- ======================================

    ELSIF p_action = 'remove' THEN

        DELETE FROM public.cart_items
        WHERE cart_id = v_cart.id
          AND dish_id = p_dish_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'CART_ITEM_NOT_FOUND';
        END IF;

    -- ======================================
    -- CLEAR CART
    -- ======================================

    ELSIF p_action = 'clear' THEN

        DELETE FROM public.cart_items
        WHERE cart_id = v_cart.id;

    END IF;

    -- Reset restaurant when cart becomes empty.

    IF NOT EXISTS (
        SELECT 1
        FROM public.cart_items
        WHERE cart_id = v_cart.id
    ) THEN
        UPDATE public.carts
        SET restaurant_id = NULL
        WHERE id = v_cart.id;
    END IF;

    -- Increment cart version.

    UPDATE public.carts
    SET
        version = version + 1,
        updated_at = now()
    WHERE id = v_cart.id;

    -- Invalidate outstanding confirmations.

    UPDATE public.order_confirmations
    SET invalidated_at = now()
    WHERE cart_id = v_cart.id
      AND consumed_at IS NULL
      AND invalidated_at IS NULL;

    -- Return updated cart.

    RETURN public.get_cart_snapshot(p_user_id);
END;
$$;

-- ==========================================
-- 5. RESTRICT FUNCTION ACCESS
-- ==========================================

REVOKE ALL ON FUNCTION
    public.normalize_food_allergen(text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.assert_dish_allowed(uuid, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.get_cart_snapshot(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.mutate_cart(uuid, text, text, integer)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.normalize_food_allergen(text)
TO service_role;

GRANT EXECUTE ON FUNCTION
    public.assert_dish_allowed(uuid, text)
TO service_role;

GRANT EXECUTE ON FUNCTION
    public.get_cart_snapshot(uuid)
TO service_role;

GRANT EXECUTE ON FUNCTION
    public.mutate_cart(uuid, text, text, integer)
TO service_role;

COMMIT;
