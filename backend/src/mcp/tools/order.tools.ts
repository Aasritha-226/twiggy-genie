
import { McpServer } from
    "@modelcontextprotocol/sdk/server/mcp.js";

import {
    previewOrder,
    placeOrder,
    confirmHighValueOrder,
    confirmationIdSchema,
    orderPreviewSchema,
    placedOrderSchema,
    extraConfirmationSchema,
    OrderError,
} from "../../services/order.service.js";

import {
    trackOrder,
    cancelOrder,
    orderIdSchema,
    trackingResponseSchema,
} from "../../services/tracking.service.js";
import type { ExtractedRestrictions } from "../../utils/conversation-safety.js";
import { assertCartMeetsConversationRestrictions, RestrictionGuardError } from "../../services/restriction-guard.service.js";


// =====================================================
// STANDARD SUCCESS RESPONSE
// =====================================================

function success(data: Record<string, unknown>) {

    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(data),
            },
        ],

        structuredContent: data,
    };
}


// =====================================================
// STANDARD ERROR RESPONSE
// =====================================================

function failure(error: unknown) {

    if (error instanceof RestrictionGuardError) {
        return {
            isError: true,
            content: [{ type: "text" as const, text: JSON.stringify({ error: error.message, code: error.code }) }],
        };
    }

    if (error instanceof OrderError) {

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

    console.error("MCP order operation failed:", error);

    return {
        isError: true,

        content: [
            {
                type: "text" as const,

                text: JSON.stringify({
                    error: "Order operation failed",
                    code: "ORDER_OPERATION_FAILED",
                }),
            },
        ],
    };
}


// =====================================================
// REGISTER ORDER TOOLS
// =====================================================

export function registerOrderTools(
    server: McpServer,
    userId: string,
    restrictions: ExtractedRestrictions = { allergens: [], diet: null }
): void {


    // -------------------------------------------------
    // TOOL 1: PREVIEW ORDER
    // -------------------------------------------------

    server.registerTool(
        "preview_order",

        {
            title: "Preview Order",

            description:
                "Generate a checkout preview for the current cart. " +
                "Returns items, quantities, total price, delivery address, " +
                "estimated delivery time and a confirmation ID. " +
                "The confirmation ID expires after five minutes. " +
                "Show the preview to the customer and wait for explicit " +
                "approval before placing the order. " +
                "This tool does not place an order. " +
                "Orders above Rs. 2000 require additional confirmation.",

            inputSchema: {},

            outputSchema: orderPreviewSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async () => {

            try {
                await assertCartMeetsConversationRestrictions(userId, restrictions);

                const result = await previewOrder(userId);

                return success(
                    orderPreviewSchema.parse(result)
                );

            } catch (error) {

                return failure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 2: CONFIRM HIGH-VALUE ORDER
    // -------------------------------------------------

    server.registerTool(
        "confirm_high_value_order",

        {
            title: "Confirm High-Value Order",

            description:
                "Record additional approval for an order above Rs. 2000. " +
                "Use only after showing the order total and receiving " +
                "a separate explicit confirmation from the customer. " +
                "Requires a valid, unexpired confirmation ID. " +
                "This tool does not place an order.",

            inputSchema: {
                confirmation_id: confirmationIdSchema.describe(
                    "Confirmation ID returned by preview_order"
                ),
            },

            outputSchema: extraConfirmationSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },

        async ({ confirmation_id }) => {

            try {
                await assertCartMeetsConversationRestrictions(userId, restrictions);

                const result = await confirmHighValueOrder(
                    userId,
                    confirmation_id
                );

                return success(
                    extraConfirmationSchema.parse(result)
                );

            } catch (error) {

                return failure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 3: PLACE ORDER
    // -------------------------------------------------

    server.registerTool(
        "place_order",

        {
            title: "Place Order",

            description:
                "Place a simulated food order using a valid confirmation ID. " +
                "Only call after the customer explicitly approves the " +
                "latest order preview. Never assume approval. " +
                "For orders above Rs. 2000, additional confirmation " +
                "must already be completed. " +
                "The backend validates ownership, expiry, cart version, " +
                "prices, restaurant availability, diet and allergies. " +
                "A confirmation ID can only be consumed once. " +
                "Successful placement clears the cart.",

            inputSchema: {
                confirmation_id: confirmationIdSchema.describe(
                    "Valid confirmation ID from the approved order preview"
                ),
            },

            outputSchema: placedOrderSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async ({ confirmation_id }) => {

            try {
                await assertCartMeetsConversationRestrictions(userId, restrictions);

                const result = await placeOrder(
                    userId,
                    confirmation_id
                );

                return success(
                    placedOrderSchema.parse(result)
                );

            } catch (error) {

                return failure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 4: TRACK ORDER
    // -------------------------------------------------

    server.registerTool(
        "track_order",

        {
            title: "Track Order",

            description:
                "Track an existing order belonging to the authenticated " +
                "customer using its order ID. Returns current delivery " +
                "status, order items, total amount and cancellation eligibility. " +
                "Delivery progression is simulated for demonstration.",

            inputSchema: {
                order_id: orderIdSchema.describe(
                    "Order ID returned by place_order"
                ),
            },

            outputSchema: trackingResponseSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },

        async ({ order_id }) => {

            try {

                const result = await trackOrder(
                    userId,
                    order_id
                );

                return success(
                    trackingResponseSchema.parse(result)
                );

            } catch (error) {

                return failure(error);
            }
        }
    );


    // -------------------------------------------------
    // TOOL 5: CANCEL ORDER
    // -------------------------------------------------

    server.registerTool(
        "cancel_order",

        {
            title: "Cancel Order",

            description:
                "Cancel an existing order belonging to the authenticated " +
                "customer. Only call when the customer requests cancellation. " +
                "Orders can be cancelled while placed, accepted or preparing. " +
                "Orders already out for delivery or delivered cannot be cancelled.",

            inputSchema: {
                order_id: orderIdSchema.describe(
                    "Order ID that the customer wants to cancel"
                ),
            },

            outputSchema: trackingResponseSchema.shape,

            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: false,
            },
        },

        async ({ order_id }) => {

            try {

                const result = await cancelOrder(
                    userId,
                    order_id
                );

                return success(
                    trackingResponseSchema.parse(result)
                );

            } catch (error) {

                return failure(error);
            }
        }
    );
}
