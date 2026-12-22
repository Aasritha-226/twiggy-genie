
import { supabase } from "../config/supabase.js";
import { z } from "zod";

// ==========================================
// 1. CART RESPONSE SCHEMAS
// ==========================================

export const cartRestaurantSchema = z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    is_open: z.boolean()
});

export const cartItemSchema = z.object({
    dish_id: z.string(),
    dish_name: z.string(),
    restaurant_id: z.string(),

    quantity: z.number().int().min(1).max(99),

    unit_price: z.number().nonnegative(),
    line_total: z.number().nonnegative(),

    veg_type: z.enum([
        "veg",
        "egg",
        "nonveg"
    ]),

    jain_friendly: z.boolean(),
    allergens: z.array(z.string()),
    prep_minutes: z.number().int().positive()
});

export const cartSnapshotSchema = z.object({
    cart_id: z.string().uuid().nullable(),

    restaurant: cartRestaurantSchema.nullable(),

    version: z.number().int().nonnegative(),

    items: z.array(cartItemSchema),

    item_count: z.number().int().nonnegative(),

    subtotal: z.number().nonnegative(),
    delivery_fee: z.number().nonnegative(),
    total_amount: z.number().nonnegative(),

    budget: z.number().nonnegative(),

    over_budget: z.boolean(),

    requires_extra_confirmation: z.boolean()
});

export type CartItem = z.infer<
    typeof cartItemSchema
>;

export type CartSnapshot = z.infer<
    typeof cartSnapshotSchema
>;

export type CartAction =
    | "add"
    | "update"
    | "remove"
    | "clear";

// ==========================================
// 2. CUSTOM CART ERROR
// ==========================================

export class CartError extends Error {
    constructor(
        message: string,
        public readonly statusCode: number,
        public readonly code: string
    ) {
        super(message);
        this.name = "CartError";
    }
}

// ==========================================
// 3. DATABASE ERROR MAPPING
// ==========================================

const CART_ERRORS: Record<
    string,
    {
        statusCode: number;
        message: string;
    }
> = {
    PROFILE_NOT_FOUND: {
        statusCode: 404,
        message: "Customer profile not found"
    },

    DISH_NOT_FOUND: {
        statusCode: 404,
        message: "The requested dish does not exist"
    },

    RESTAURANT_NOT_FOUND: {
        statusCode: 404,
        message: "Restaurant not found"
    },

    CART_NOT_FOUND: {
        statusCode: 404,
        message: "Your cart is empty"
    },

    CART_ITEM_NOT_FOUND: {
        statusCode: 404,
        message: "This dish is not in your cart"
    },

    DIET_RESTRICTION: {
        statusCode: 422,
        message:
            "This dish conflicts with your saved dietary restrictions"
    },

    ALLERGEN_RESTRICTION: {
        statusCode: 422,
        message:
            "This dish contains an allergen listed in your profile"
    },

    INVALID_ALLERGEN_METADATA: {
        statusCode: 422,
        message:
            "This dish cannot be verified against your allergy restrictions"
    },

    RESTAURANT_CLOSED: {
        statusCode: 409,
        message:
            "This restaurant is currently closed"
    },

    RESTAURANT_CONFLICT: {
        statusCode: 409,
        message:
            "Your cart contains dishes from another restaurant. Clear your cart before switching restaurants."
    },

    RESTAURANT_CITY_MISMATCH: {
        statusCode: 422,
        message:
            "This restaurant is outside your selected delivery city"
    },

    INVALID_CART_ACTION: {
        statusCode: 400,
        message: "Invalid cart operation"
    },

    DISH_ID_REQUIRED: {
        statusCode: 400,
        message: "A dish ID is required"
    },

    INVALID_QUANTITY: {
        statusCode: 400,
        message:
            "Quantity must be an integer between 1 and 99"
    },

    QUANTITY_LIMIT_EXCEEDED: {
        statusCode: 400,
        message:
            "The maximum quantity per dish is 99"
    }
};

interface DatabaseError {
    message: string;
    code?: string;
    details?: string | null;
}

function handleDatabaseError(
    error: DatabaseError
): never {
    const errorCode = error.message.trim();

    if (Object.hasOwn(CART_ERRORS, errorCode)) {
        const mapped = CART_ERRORS[errorCode];

        let message = mapped.message;

        if (
            errorCode === "ALLERGEN_RESTRICTION" &&
            error.details
        ) {
            message +=
                `. Conflicting allergens: ${error.details}`;
        }

        throw new CartError(
            message,
            mapped.statusCode,
            errorCode
        );
    }

    // Do not expose internal database errors
    // to customers or AI assistants.

    console.error("Cart database operation failed", {
        code: error.code,
        message: error.message
    });

    throw new CartError(
        "Unable to complete the cart operation",
        500,
        "CART_OPERATION_FAILED"
    );
}

// ==========================================
// 4. VALIDATE DATABASE RESPONSE
// ==========================================

function parseCartSnapshot(
    data: unknown
): CartSnapshot {
    const parsed =
        cartSnapshotSchema.safeParse(data);

    if (!parsed.success) {
        console.error(
            "Invalid cart snapshot:",
            parsed.error.issues
        );

        throw new CartError(
            "Unable to retrieve a valid cart",
            500,
            "INVALID_CART_RESPONSE"
        );
    }

    return parsed.data;
}

// ==========================================
// 5. VIEW CART
// ==========================================

export async function viewCart(
    userId: string
): Promise<CartSnapshot> {
    const { data, error } = await supabase.rpc(
        "get_cart_snapshot",
        {
            p_user_id: userId
        }
    );

    if (error) {
        handleDatabaseError(error);
    }

    return parseCartSnapshot(data);
}

// ==========================================
// 6. ATOMIC CART MUTATION
// ==========================================

async function mutateCart(
    userId: string,
    action: CartAction,
    dishId?: string,
    quantity?: number
): Promise<CartSnapshot> {
    const { data, error } = await supabase.rpc(
        "mutate_cart",
        {
            p_user_id: userId,
            p_action: action,
            p_dish_id: dishId ?? null,
            p_quantity: quantity ?? null
        }
    );

    if (error) {
        handleDatabaseError(error);
    }

    return parseCartSnapshot(data);
}

// ==========================================
// 7. ADD TO CART
// ==========================================

export async function addToCart(
    userId: string,
    dishId: string,
    quantity: number = 1
): Promise<CartSnapshot> {
    return mutateCart(
        userId,
        "add",
        dishId,
        quantity
    );
}

// ==========================================
// 8. UPDATE CART ITEM
// ==========================================

export async function updateCartItem(
    userId: string,
    dishId: string,
    quantity: number
): Promise<CartSnapshot> {
    return mutateCart(
        userId,
        "update",
        dishId,
        quantity
    );
}

// ==========================================
// 9. REMOVE CART ITEM
// ==========================================

export async function removeCartItem(
    userId: string,
    dishId: string
): Promise<CartSnapshot> {
    return mutateCart(
        userId,
        "remove",
        dishId
    );
}

// ==========================================
// 10. CLEAR CART
// ==========================================

export async function clearCart(
    userId: string
): Promise<CartSnapshot> {
    return mutateCart(
        userId,
        "clear"
    );
}
