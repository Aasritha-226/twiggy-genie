BEGIN;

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
    v_preview := public.build_order_preview(p_user_id);
    v_cart_id := (v_preview ->> 'cart_id')::uuid;
    v_cart_version := (v_preview ->> 'version')::bigint;
    v_total_amount := (v_preview ->> 'total_amount')::numeric;
    v_now := clock_timestamp();

    -- A repeated preview for an unchanged cart must keep its original ID.
    -- Replacing it during a confirmation turn made that approval stale.
    SELECT * INTO v_confirmation
    FROM public.order_confirmations
    WHERE user_id = p_user_id
      AND cart_id = v_cart_id
      AND cart_version = v_cart_version
      AND preview_snapshot = v_preview
      AND consumed_at IS NULL
      AND invalidated_at IS NULL
      AND expires_at > v_now
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
        RETURN v_preview || jsonb_build_object(
            'confirmation_id', v_confirmation.id,
            'confirmation_required', true,
            'requires_extra_confirmation', v_confirmation.requires_extra_confirmation,
            'extra_confirmation_completed', v_confirmation.extra_confirmed_at IS NOT NULL,
            'created_at', v_confirmation.created_at,
            'expires_at', v_confirmation.expires_at,
            'confirmation_validity_seconds', GREATEST(0, EXTRACT(EPOCH FROM (v_confirmation.expires_at - v_now))::integer),
            'message', CASE WHEN v_confirmation.requires_extra_confirmation
                THEN 'Review the order and obtain explicit customer approval. An additional confirmation is required because the total exceeds Rs. 2000.'
                ELSE 'Review the order and obtain explicit customer approval before placement.' END
        );
    END IF;

    UPDATE public.order_confirmations
    SET invalidated_at = v_now
    WHERE user_id = p_user_id
      AND cart_id = v_cart_id
      AND consumed_at IS NULL
      AND invalidated_at IS NULL;

    INSERT INTO public.order_confirmations (
        user_id, cart_id, cart_version, total_amount, preview_snapshot, created_at, expires_at
    ) VALUES (
        p_user_id, v_cart_id, v_cart_version, v_total_amount, v_preview, v_now, v_now + interval '5 minutes'
    ) RETURNING * INTO v_confirmation;

    RETURN v_preview || jsonb_build_object(
        'confirmation_id', v_confirmation.id,
        'confirmation_required', true,
        'requires_extra_confirmation', v_confirmation.requires_extra_confirmation,
        'extra_confirmation_completed', false,
        'created_at', v_confirmation.created_at,
        'expires_at', v_confirmation.expires_at,
        'confirmation_validity_seconds', 300,
        'message', CASE WHEN v_confirmation.requires_extra_confirmation
            THEN 'Review the order and obtain explicit customer approval. An additional confirmation is required because the total exceeds Rs. 2000.'
            ELSE 'Review the order and obtain explicit customer approval before placement.' END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_order(uuid) TO service_role;

COMMIT;
