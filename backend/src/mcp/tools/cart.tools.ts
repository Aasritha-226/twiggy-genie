
import { McpServer } from
    "@modelcontextprotocol/sdk/server/mcp.js";

import { z } from "zod";

import {
    viewCart,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
    cartSnapshotSchema,
    CartError,
} from "../../services/cart.service.js";
import type { ExtractedRestrictions } from "../../utils/conversation-safety.js";
import { assertCartMeetsConversationRestrictions, RestrictionGuardError } from "../../services/restriction-guard.service.js";


// =====================================================
// INPUT VALIDATION
// =====================================================

const dishIdSchema = z.string()
    .trim()
    .regex(/^D\d{4}$/, "Invalid dish ID");

const quantitySchema = z.number()
    .int()
    .min(1)
    .max(99);


// =====================================================
// STANDARD TOOL RESPONSES
// =====================================================

function cartSuccess(data: unknown) {

    const result = cartSnapshotSchema.parse(data);

    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(result),
            },
        ],
        structuredContent: result,
    };
}


function cartFailure(error: unknown) {

    if (error instanceof RestrictionGuardError) {
        return {
            isError: true,
            content: [{ type: "text" as const, text: JSON.stringify({ error: error.message, code: error.code }) }],
        };
    }

    if (error instanceof CartError) {

        return {
            isError: true,
            content: [
                {
                    type: "text" as const,
                    text: JSON.stringify({
                        error: error.message,
                        code: error.code,
                    }),
                },
            ],
        };
    }

    console.error("MCP cart operation failed:", error);

    return {
        isError: true,
        content: [
            {
                type: "text" as const,
                text: JSON.stringify({
                    error: "Cart operation failed",
                    code: "CART_OPERATION_FAILED",
                }),
            },
        ],
    };
}


// =====================================================
// REGISTER CART TOOLS
// =====================================================

export function registerCartTools(
    server: McpServer,
    userId: string,
    restrictions: ExtractedRestrictions = { allergens: [], diet: null }
): void {

    // -------------------------------------------------
    // TOOL 1: VIEW CART
    // -------------------------------------------------

    server.registerTool(
        "view_cart",
        {
            title: "View Cart",
            description:
                "View the authenticated customer's current cart, " +
                "items, quantities, prices, total amount, budget " +
                "and high-value confirmation requirement.",

            inputSchema: {},

            outputSchema: cartSnapshotSchema.shape,

            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },

        async () => {
            try {
                return cartSuccess(
                    await viewCart(userId)
                );
            } catch (error) {
                return cartFailure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 2: ADD TO CART
    // -------------------------------------------------

    server.registerTool(
        "add_to_cart",
        {
            title: "Add to Cart",

            description:
                "Add a dish to the customer's cart. " +
                "The backend enforces dietary restrictions, " +
                "allergies, restaurant availability and " +
                "single-restaurant cart rules. " +
                "This does not place an order.",

            inputSchema: {
                dish_id: dishIdSchema.describe(
                    "Exact dish ID from search or menu results"
                ),

                quantity: quantitySchema.default(1)
                    .describe("Number of units to add"),
            },

            outputSchema: cartSnapshotSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async ({ dish_id, quantity }) => {
            try {
                await assertCartMeetsConversationRestrictions(userId, restrictions, dish_id, false);
                return cartSuccess(
                    await addToCart(
                        userId,
                        dish_id,
                        quantity
                    )
                );
            } catch (error) {
                return cartFailure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 3: UPDATE CART ITEM
    // -------------------------------------------------

    server.registerTool(
        "update_cart_item",
        {
            title: "Update Cart Item",

            description:
                "Set an existing cart item's quantity to an " +
                "exact value. Use remove_cart_item to remove it.",

            inputSchema: {
                dish_id: dishIdSchema,

                quantity: quantitySchema.describe(
                    "New total quantity, not an increment"
                ),
            },

            outputSchema: cartSnapshotSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async ({ dish_id, quantity }) => {
            try {
                await assertCartMeetsConversationRestrictions(userId, restrictions, undefined, false);
                return cartSuccess(
                    await updateCartItem(
                        userId,
                        dish_id,
                        quantity
                    )
                );
            } catch (error) {
                return cartFailure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 4: REMOVE CART ITEM
    // -------------------------------------------------

    server.registerTool(
        "remove_cart_item",
        {
            title: "Remove Cart Item",

            description:
                "Remove a specific dish and all its units " +
                "from the authenticated customer's cart.",

            inputSchema: {
                dish_id: dishIdSchema,
            },

            outputSchema: cartSnapshotSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async ({ dish_id }) => {
            try {
                return cartSuccess(
                    await removeCartItem(
                        userId,
                        dish_id
                    )
                );
            } catch (error) {
                return cartFailure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 5: CLEAR CART
    // -------------------------------------------------

    server.registerTool(
        "clear_cart",
        {
            title: "Clear Cart",

            description:
                "Remove all items from the customer's cart. " +
                "Only use when the customer explicitly requests " +
                "to empty or replace the entire cart.",

            inputSchema: {},

            outputSchema: cartSnapshotSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async () => {
            try {
                return cartSuccess(
                    await clearCart(userId)
                );
            } catch (error) {
                return cartFailure(error);
            }
        }
    );
}
