BEGIN;

ALTER TABLE public.order_confirmations
ADD COLUMN IF NOT EXISTS initial_approved_at
timestamptz;

CREATE OR REPLACE FUNCTION public.record_initial_approval(
    p_user_id uuid,
    p_confirmation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_confirmation public.order_confirmations%ROWTYPE;
BEGIN
    SELECT *
    INTO v_confirmation
    FROM public.order_confirmations
    WHERE id = p_confirmation_id
      AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIRMATION_NOT_FOUND';
    END IF;

    IF v_confirmation.consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_ALREADY_USED';
    END IF;

    IF v_confirmation.invalidated_at IS NOT NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_INVALIDATED';
    END IF;

    IF v_confirmation.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'CONFIRMATION_EXPIRED';
    END IF;

    UPDATE public.order_confirmations
    SET initial_approved_at = COALESCE(
        initial_approved_at,
        clock_timestamp()
    )
    WHERE id = p_confirmation_id
      AND user_id = p_user_id
    RETURNING * INTO v_confirmation;

    RETURN jsonb_build_object(
        'confirmation_id', v_confirmation.id,
        'initial_approved_at',
            v_confirmation.initial_approved_at,
        'requires_extra_confirmation',
            v_confirmation.requires_extra_confirmation
    );
END;
$$;

REVOKE ALL ON FUNCTION
public.record_initial_approval(uuid, uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.record_initial_approval(uuid, uuid)
TO service_role;

COMMIT;