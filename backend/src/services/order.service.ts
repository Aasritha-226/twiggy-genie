
import { z } from "zod";
import { supabase } from "../config/supabase.js";
import { cartSnapshotSchema } from "./cart.service.js";

// =====================================================
// ORDER RESPONSE SCHEMAS
// =====================================================

export const confirmationIdSchema = z.string().uuid();

export const orderStatusSchema = z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
]);

export const orderPreviewSchema = cartSnapshotSchema.extend({
    delivery_address: z.string(),
    delivery_city: z.string(),
    delivery_lat: z.number(),
    delivery_lng: z.number(),

    distance_km: z.number().nonnegative(),
    prep_minutes: z.number().int().positive(),
    travel_minutes: z.number().int().positive(),
    estimated_delivery_minutes: z.number().int().positive(),

    saved_diet: z.enum([
        "veg",
        "jain",
        "eggetarian",
        "nonveg",
    ]),

    saved_allergens: z.array(z.string()),

    confirmation_id: confirmationIdSchema,
    confirmation_required: z.literal(true),
    extra_confirmation_completed: z.boolean(),

    created_at: z.string(),
    expires_at: z.string(),

    confirmation_validity_seconds: z.number().int().positive(),

    message: z.string(),
});

export const extraConfirmationSchema = z.object({
    confirmation_id: confirmationIdSchema,
    cart_id: z.string().uuid(),
    cart_version: z.number().int().positive(),

    total_amount: z.number().nonnegative(),

    requires_extra_confirmation: z.literal(true),
    extra_confirmation_completed: z.literal(true),

    extra_confirmed_at: z.string(),
    expires_at: z.string(),

    message: z.string(),
});

export const orderItemSchema = z.object({
    dish_id: z.string(),
    dish_name: z.string(),

    quantity: z.number().int().positive(),
    unit_price: z.number().nonnegative(),
    line_total: z.number().nonnegative(),
});

export const placedOrderSchema = z.object({
    success: z.literal(true),

    order_id: z.string().uuid(),
    confirmation_id: confirmationIdSchema,

    status: orderStatusSchema,

    restaurant_id: z.string(),
    restaurant_name: z.string(),

    items: z.array(orderItemSchema),
    item_count: z.number().int().positive(),

    subtotal: z.number().nonnegative(),
    delivery_fee: z.number().nonnegative(),
    total_amount: z.number().nonnegative(),

    delivery_address: z.string(),

    estimated_delivery_minutes: z.number().int().positive(),

    placed_at: z.string(),
    estimated_delivery_at: z.string(),

    confirmation_consumed: z.literal(true),
    cart_cleared: z.literal(true),

    message: z.string(),
});


// =====================================================
// TYPESCRIPT TYPES
// =====================================================

export type OrderPreview = z.infer<
    typeof orderPreviewSchema
>;

export type ExtraConfirmation = z.infer<
    typeof extraConfirmationSchema
>;

export type PlacedOrder = z.infer<
    typeof placedOrderSchema
>;

export type OrderStatus = z.infer<
    typeof orderStatusSchema
>;


// =====================================================
// CUSTOM ORDER ERROR
// =====================================================

export class OrderError extends Error {
    constructor(
        message: string,
        public readonly statusCode: number,
        public readonly code: string
    ) {
        super(message);
        this.name = "OrderError";
    }
}


// =====================================================
// DATABASE ERROR MAPPING
// =====================================================

const ORDER_ERRORS: Record<
    string,
    {
        statusCode: number;
        message: string;
    }
> = {
    PROFILE_NOT_FOUND: {
        statusCode: 404,
        message: "Customer profile not found",
    },

    EMPTY_CART: {
        statusCode: 409,
        message: "Your cart is empty",
    },

    DELIVERY_ADDRESS_REQUIRED: {
        statusCode: 422,
        message: "Please provide a delivery address",
    },

    INVALID_DELIVERY_COORDINATES: {
        statusCode: 422,
        message: "Your delivery location is invalid",
    },

    INVALID_RESTAURANT_COORDINATES: {
        statusCode: 422,
        message: "Restaurant delivery location is invalid",
    },

    RESTAURANT_NOT_FOUND: {
        statusCode: 404,
        message: "Restaurant not found",
    },

    DISH_NOT_FOUND: {
        statusCode: 404,
        message: "A dish in your cart no longer exists",
    },

    RESTAURANT_CLOSED: {
        statusCode: 409,
        message: "The restaurant is currently closed",
    },

    RESTAURANT_CITY_MISMATCH: {
        statusCode: 422,
        message: "Restaurant is outside your delivery city",
    },

    RESTAURANT_CONFLICT: {
        statusCode: 409,
        message: "Your cart contains conflicting restaurants",
    },

    DIET_RESTRICTION: {
        statusCode: 422,
        message: "An item conflicts with your dietary restrictions",
    },

    ALLERGEN_RESTRICTION: {
        statusCode: 422,
        message: "An item contains an allergen listed in your profile",
    },

    GROUP_DIET_RESTRICTION: {
        statusCode: 409,
        message: "An item in the shared order conflicts with a participant's dietary restriction",
    },

    GROUP_ALLERGEN_RESTRICTION: {
        statusCode: 409,
        message: "An item in the shared order conflicts with a participant's allergy restriction",
    },

    INVALID_ALLERGEN_METADATA: {
        statusCode: 422,
        message: "Unable to verify an item's allergy information",
    },

    CONFIRMATION_REQUIRED: {
        statusCode: 400,
        message: "An order confirmation ID is required",
    },

    CONFIRMATION_NOT_FOUND: {
        statusCode: 404,
        message: "Order confirmation not found",
    },

    CONFIRMATION_ALREADY_USED: {
        statusCode: 409,
        message: "This confirmation has already been used",
    },

    CONFIRMATION_INVALIDATED: {
        statusCode: 409,
        message: "Confirmation is no longer valid. Request a new preview",
    },

    CONFIRMATION_EXPIRED: {
        statusCode: 410,
        message: "Confirmation expired. Request a new order preview",
    },

    CONFIRMATION_CART_MISMATCH: {
        statusCode: 409,
        message: "Confirmation does not match the current cart",
    },

    CART_CHANGED: {
        statusCode: 409,
        message: "Your cart changed. Request a new order preview",
    },

    EXTRA_CONFIRMATION_REQUIRED: {
        statusCode: 409,
        message: "Additional approval is required for orders above Rs. 2000",
    },

    EXTRA_CONFIRMATION_NOT_REQUIRED: {
        statusCode: 409,
        message: "This order does not require additional confirmation",
    },

    ORDER_PREVIEW_CHANGED: {
        statusCode: 409,
        message: "Order details changed. Request a new preview",
    },

    ORDER_TOTAL_CHANGED: {
        statusCode: 409,
        message: "Order price changed. Review the updated total",
    },

    CONFIRMATION_CONSUMPTION_FAILED: {
        statusCode: 500,
        message: "Unable to complete order confirmation",
    },
};


// =====================================================
// DATABASE ERROR HANDLER
// =====================================================

interface DatabaseError {
    message: string;
    code?: string;
    details?: string | null;
}

function handleOrderDatabaseError(
    error: DatabaseError
): never {
    const errorCode = error.message.trim();

    if (Object.hasOwn(ORDER_ERRORS, errorCode)) {
        const mapped = ORDER_ERRORS[errorCode];

        let message = mapped.message;

        if (
            errorCode === "ALLERGEN_RESTRICTION" &&
            error.details
        ) {
            message += `. Conflicting allergens: ${error.details}`;
        }

        throw new OrderError(
            message,
            mapped.statusCode,
            errorCode
        );
    }

    console.error("Order database operation failed", {
        code: error.code,
        message: error.message,
    });

    throw new OrderError(
        "Unable to complete the order operation",
        500,
        "ORDER_OPERATION_FAILED"
    );
}


// =====================================================
// VALIDATE DATABASE RESPONSES
// =====================================================

function parseOrderResponse<T>(
    schema: z.ZodType<T>,
    data: unknown
): T {
    const parsed = schema.safeParse(data);

    if (!parsed.success) {
        console.error(
            "Invalid order response:",
            parsed.error.issues
        );

        throw new OrderError(
            "Unable to retrieve a valid order response",
            500,
            "INVALID_ORDER_RESPONSE"
        );
    }

    return parsed.data;
}


// =====================================================
// SERVICE 1: PREVIEW ORDER
// =====================================================

export async function previewOrder(
    userId: string
): Promise<OrderPreview> {
    const { data, error } = await supabase.rpc(
        "preview_order",
        {
            p_user_id: userId,
        }
    );

    if (error) {
        handleOrderDatabaseError(error);
    }

    return parseOrderResponse(
        orderPreviewSchema,
        data
    );
}


// =====================================================
// SERVICE 2: ADDITIONAL HIGH-VALUE CONFIRMATION
// =====================================================

export async function confirmHighValueOrder(
    userId: string,
    confirmationId: string
): Promise<ExtraConfirmation> {
    const { data: confirmation, error: lookupError } = await supabase
        .from("order_confirmations")
        .select("initial_approved_at,requires_extra_confirmation,expires_at,consumed_at,invalidated_at")
        .eq("id", confirmationId)
        .eq("user_id", userId)
        .maybeSingle();
    if (lookupError || !confirmation) {
        throw new OrderError("Order confirmation not found", 404, "CONFIRMATION_NOT_FOUND");
    }
    if (!confirmation.initial_approved_at) {
        throw new OrderError("The first customer approval is required", 409, "INITIAL_APPROVAL_REQUIRED");
    }
    if (!confirmation.requires_extra_confirmation) {
        throw new OrderError("This order does not require additional confirmation", 409, "EXTRA_CONFIRMATION_NOT_REQUIRED");
    }
    if (confirmation.consumed_at) {
        throw new OrderError("This confirmation has already been used", 409, "CONFIRMATION_ALREADY_USED");
    }
    if (confirmation.invalidated_at) {
        throw new OrderError("Confirmation is no longer valid. Request a new preview", 409, "CONFIRMATION_INVALIDATED");
    }
    if (new Date(confirmation.expires_at).getTime() <= Date.now()) {
        throw new OrderError("Confirmation expired. Request a new order preview", 410, "CONFIRMATION_EXPIRED");
    }
    const { data, error } = await supabase.rpc(
        "confirm_high_value_order",
        {
            p_user_id: userId,
            p_confirmation_id: confirmationId,
        }
    );

    if (error) {
        handleOrderDatabaseError(error);
    }

    return parseOrderResponse(
        extraConfirmationSchema,
        data
    );
}


// =====================================================
// SERVICE 3: PLACE ORDER
// =====================================================

export async function placeOrder(
    userId: string,
    confirmationId: string
): Promise<PlacedOrder> {
    // Require an approval timestamp written by an authenticated checkout
    // action before either the API or MCP tool can reach the order RPC.
    const { data: confirmation, error: approvalLookupError } = await supabase
        .from("order_confirmations")
        .select("initial_approved_at,expires_at,consumed_at,invalidated_at")
        .eq("id", confirmationId)
        .eq("user_id", userId)
        .maybeSingle();

    if (approvalLookupError || !confirmation) {
        throw new OrderError("Order confirmation not found", 404, "CONFIRMATION_NOT_FOUND");
    }
    if (!confirmation.initial_approved_at) {
        throw new OrderError("Explicit customer approval is required", 409, "INITIAL_APPROVAL_REQUIRED");
    }
    if (confirmation.consumed_at) {
        throw new OrderError("This confirmation has already been used", 409, "CONFIRMATION_ALREADY_USED");
    }
    if (confirmation.invalidated_at) {
        throw new OrderError("Confirmation is no longer valid. Request a new preview", 409, "CONFIRMATION_INVALIDATED");
    }
    if (new Date(confirmation.expires_at).getTime() <= Date.now()) {
        throw new OrderError("Confirmation expired. Request a new order preview", 410, "CONFIRMATION_EXPIRED");
    }

    const { data, error } = await supabase.rpc(
        "place_order",
        {
            p_user_id: userId,
            p_confirmation_id: confirmationId,
        }
    );

    if (error) {
        handleOrderDatabaseError(error);
    }

    return parseOrderResponse(
        placedOrderSchema,
        data
    );
}
