
import { z } from "zod";

import { supabase } from "../config/supabase.js";

import {
    OrderError,
    orderStatusSchema,
} from "./order.service.js";


// =====================================================
// VALIDATION SCHEMAS
// =====================================================

export const orderIdSchema = z.string().uuid();

export const trackingItemSchema = z.object({
    dish_id: z.string(),
    dish_name: z.string(),
    quantity: z.number().int().positive(),
    unit_price: z.number().nonnegative(),
    line_total: z.number().nonnegative(),
});

export const trackingResponseSchema = z.object({
    success: z.literal(true),

    order_id: z.string().uuid(),

    restaurant_id: z.string(),
    restaurant_name: z.string(),

    status: orderStatusSchema,

    items: z.array(trackingItemSchema),

    subtotal: z.number().nonnegative(),
    delivery_fee: z.number().nonnegative(),
    total_amount: z.number().nonnegative(),

    delivery_address: z.string(),

    estimated_delivery_minutes:
        z.number().int().positive(),

    placed_at: z.string(),
    updated_at: z.string(),

    delivered_at: z.string().nullable(),
    cancelled_at: z.string().nullable(),

    simulation_remaining_seconds:
        z.number().int().nonnegative(),

    can_cancel: z.boolean(),

    simulation: z.literal(true),

    message: z.string(),
});

export type TrackingResponse = z.infer<
    typeof trackingResponseSchema
>;


// =====================================================
// DATABASE ERROR HANDLING
// =====================================================

function handleTrackingError(error: {
    message: string;
}): never {

    switch (error.message.trim()) {

        case "ORDER_NOT_FOUND":
            throw new OrderError(
                "Order not found",
                404,
                "ORDER_NOT_FOUND"
            );

        case "ORDER_ALREADY_DELIVERED":
            throw new OrderError(
                "A delivered order cannot be cancelled",
                409,
                "ORDER_ALREADY_DELIVERED"
            );

        case "ORDER_CANCELLATION_NOT_ALLOWED":
            throw new OrderError(
                "The order is already out for delivery",
                409,
                "ORDER_CANCELLATION_NOT_ALLOWED"
            );

        default:
            console.error(
                "Tracking database error:",
                error
            );

            throw new OrderError(
                "Unable to complete order operation",
                500,
                "TRACKING_OPERATION_FAILED"
            );
    }
}


// =====================================================
// RESPONSE VALIDATION
// =====================================================

function parseTrackingResponse(
    data: unknown
): TrackingResponse {

    const parsed =
        trackingResponseSchema.safeParse(data);

    if (!parsed.success) {

        console.error(
            "Invalid tracking response:",
            parsed.error.issues
        );

        throw new OrderError(
            "Invalid order tracking response",
            500,
            "INVALID_TRACKING_RESPONSE"
        );
    }

    return parsed.data;
}


// =====================================================
// TRACK ORDER
// =====================================================

export async function trackOrder(
    userId: string,
    orderId: string
): Promise<TrackingResponse> {

    const { data, error } = await supabase.rpc(
        "track_order",
        {
            p_user_id: userId,
            p_order_id: orderId,
        }
    );

    if (error) {
        handleTrackingError(error);
    }

    return parseTrackingResponse(data);
}


// =====================================================
// CANCEL ORDER
// =====================================================

export async function cancelOrder(
    userId: string,
    orderId: string
): Promise<TrackingResponse> {

    const { data, error } = await supabase.rpc(
        "cancel_order",
        {
            p_user_id: userId,
            p_order_id: orderId,
        }
    );

    if (error) {
        handleTrackingError(error);
    }

    return parseTrackingResponse(data);
}
