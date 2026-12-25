
import { z } from "zod";

import {
    createGenieMcpClient,
    executeMcpTool,
    closeGenieMcpClient,
} from "./mcp-client.js";

import { supabase } from "../config/supabase.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";
import { assertCartMeetsConversationRestrictions } from "../services/restriction-guard.service.js";

// =====================================================
// APPROVAL INPUT VALIDATION
// =====================================================

export const approvalInputSchema = z.object({

    confirmation_id: z.string().uuid(),

    action: z.enum([
        "approve_order",
        "approve_high_value_order",
    ]),

    approved: z.literal(true),

}).strict();


export type ApprovalInput =
    z.infer<typeof approvalInputSchema>;


// =====================================================
// APPROVAL RESPONSE
// =====================================================

export interface ApprovalResponse {

    success: boolean;

    status:
        | "ORDER_PLACED"
        | "EXTRA_CONFIRMATION_REQUIRED"
        | "APPROVAL_FAILED";

    message: string;

    data?: unknown;

}


// =====================================================
// MCP ERROR CODE EXTRACTION
// =====================================================

function getErrorCode(
    content: unknown
): string {

    if (!Array.isArray(content)) {
        return "UNKNOWN_ERROR";
    }

    for (const item of content) {

        if (
            item?.type === "text" &&
            typeof item.text === "string"
        ) {

            try {

                const parsed =
                    JSON.parse(item.text);

                if (typeof parsed.code === "string") {
                    return parsed.code;
                }

            } catch {
                continue;
            }
        }
    }

    return "UNKNOWN_ERROR";
}


async function verifyApprovalStage(
    userId: string,
    input: ApprovalInput
): Promise<void> {

    if (input.action === "approve_order") {

        const { error } = await supabase.rpc(
            "record_initial_approval",
            {
                p_user_id: userId,
                p_confirmation_id:
                    input.confirmation_id,
            }
        );

        if (error) {
            throw new Error(error.message);
        }

        return;
    }

    const { data, error } = await supabase
        .from("order_confirmations")
        .select(
            "initial_approved_at,requires_extra_confirmation,expires_at,consumed_at,invalidated_at"
        )
        .eq("id", input.confirmation_id)
        .eq("user_id", userId)
        .maybeSingle();

    if (error || !data) {
        throw new Error("CONFIRMATION_NOT_FOUND");
    }

    if (!data.initial_approved_at) {
        throw new Error("INITIAL_APPROVAL_REQUIRED");
    }

    if (!data.requires_extra_confirmation) {
        throw new Error(
            "EXTRA_CONFIRMATION_NOT_REQUIRED"
        );
    }

    if (data.consumed_at) {
        throw new Error("CONFIRMATION_ALREADY_USED");
    }

    if (data.invalidated_at) {
        throw new Error("CONFIRMATION_INVALIDATED");
    }

    if (
        new Date(data.expires_at).getTime() <= Date.now()
    ) {
        throw new Error("CONFIRMATION_EXPIRED");
    }
}





// =====================================================
// CUSTOMER APPROVAL HANDLER
// =====================================================





export async function approveGenieOrder(

    accessToken: string,

    userId: string,

    input: ApprovalInput,
    conversationId?: string

): Promise<ApprovalResponse> {

    const approval =
        approvalInputSchema.parse(input);

    await assertCartMeetsConversationRestrictions(userId, await getConversationRestrictions(userId, conversationId));
    await verifyApprovalStage(userId, approval);

    const client =
        await createGenieMcpClient(accessToken, conversationId);

    try {

        // Stage 1: Explicit initial approval.

        if (approval.action === "approve_order") {

            const result = await executeMcpTool(

                client,

                "place_order",

                {
                    confirmation_id:
                        approval.confirmation_id,
                }
            );


            if (result.success) {

                return {

                    success: true,

                    status: "ORDER_PLACED",

                    message:
                        "Your simulated order has been placed successfully.",

                    data: result.data,
                };
            }


            const errorCode =
                getErrorCode(result.content);


            // The database prevents high-value
            // orders without additional approval.

            if (
                errorCode ===
                "EXTRA_CONFIRMATION_REQUIRED"
            ) {

                return {

                    success: false,

                    status:
                        "EXTRA_CONFIRMATION_REQUIRED",

                    message:
                        "Your order exceeds ₹2,000. Please confirm once more before placing it.",

                    data: {
                        confirmation_id:
                            approval.confirmation_id,
                    },
                };
            }


            return {

                success: false,

                status: "APPROVAL_FAILED",

                message:
                    "Order could not be placed. Review your cart and generate a new preview if necessary.",

                data: result.content,
            };
        }


        // Stage 2: Additional high-value approval.

        const extra = await executeMcpTool(

            client,

            "confirm_high_value_order",

            {
                confirmation_id:
                    approval.confirmation_id,
            }
        );


        if (!extra.success) {

            return {

                success: false,

                status: "APPROVAL_FAILED",

                message:
                    "Additional confirmation failed. Please review your order.",

                data: extra.content,
            };
        }


        // Place the order only after the backend
        // records the additional approval.

        const placed = await executeMcpTool(

            client,

            "place_order",

            {
                confirmation_id:
                    approval.confirmation_id,
            }
        );


        if (!placed.success) {

            return {

                success: false,

                status: "APPROVAL_FAILED",

                message:
                    "Order placement failed after additional confirmation.",

                data: placed.content,
            };
        }


        return {

            success: true,

            status: "ORDER_PLACED",

            message:
                "Your high-value simulated order has been placed successfully.",

            data: placed.data,
        };

    } finally {

        await closeGenieMcpClient(client)
            .catch(() => {});
    }
}
