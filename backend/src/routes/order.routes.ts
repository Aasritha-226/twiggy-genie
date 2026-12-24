
import { Router, Request, Response } from "express";
import { z } from "zod";

import { requireAuth } from "../middleware/auth.middleware.js";
import { supabase } from "../config/supabase.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";
import { assertCartMeetsConversationRestrictions, RestrictionGuardError } from "../services/restriction-guard.service.js";

import {
    previewOrder,
    confirmHighValueOrder,
    placeOrder,
    confirmationIdSchema,
    OrderError,
} from "../services/order.service.js";

import {
    trackOrder,
    cancelOrder,
    orderIdSchema,
} from "../services/tracking.service.js";

const router = Router();


// =====================================================
// AUTHENTICATION AND CACHE CONTROL
// =====================================================

router.use(requireAuth);

router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});


// =====================================================
// REQUEST VALIDATION SCHEMAS
// =====================================================

export const previewOrderInputSchema = z
    .object({})
    .strict();

export const confirmationInputSchema = z
    .object({
        confirmation_id: confirmationIdSchema,
    })
    .strict();


// =====================================================
// AUTHENTICATED USER HELPER
// =====================================================

function getUserId(req: Request): string {
    if (!req.userId) {
        throw new OrderError(
            "Authentication required",
            401,
            "AUTHENTICATION_REQUIRED"
        );
    }

    return req.userId;
}


// =====================================================
// ERROR HANDLER
// =====================================================

function handleOrderError(
    error: unknown,
    res: Response
): void {
    if (error instanceof RestrictionGuardError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
    }
    if (error instanceof OrderError) {
        res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
        });

        return;
    }

    console.error("Unexpected order route error:", error);

    res.status(500).json({
        error: "Unable to complete order request",
        code: "INTERNAL_SERVER_ERROR",
    });
}


// =====================================================
// ROUTE 1: PREVIEW ORDER
// POST /api/orders/preview
// =====================================================

router.post("/preview", async (req, res) => {
    try {
        const parsed = previewOrderInputSchema.safeParse(
            req.body ?? {}
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid order preview input",
                code: "INVALID_ORDER_INPUT",
                details: parsed.error.issues,
            });

            return;
        }

        const userId = getUserId(req);
        await assertCartMeetsConversationRestrictions(userId, await getConversationRestrictions(userId, req.header("x-genie-conversation-id")));

        const preview = await previewOrder(userId);

        res.status(200).json(preview);

    } catch (error) {
        handleOrderError(error, res);
    }
});


// =====================================================
// ROUTE 2: ADDITIONAL HIGH-VALUE CONFIRMATION
// POST /api/orders/confirm-extra
// =====================================================

router.post("/confirm-extra", async (req, res) => {
    try {
        const parsed = confirmationInputSchema.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "A valid confirmation ID is required",
                code: "INVALID_CONFIRMATION_INPUT",
                details: parsed.error.issues,
            });

            return;
        }

        const userId = getUserId(req);

        const confirmation = await confirmHighValueOrder(
            userId,
            parsed.data.confirmation_id
        );

        res.status(200).json(confirmation);

    } catch (error) {
        handleOrderError(error, res);
    }
});


// =====================================================
// ROUTE 3: PLACE ORDER
// POST /api/orders/place
// =====================================================

router.post("/place", async (req, res) => {
    try {
        const parsed = confirmationInputSchema.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "A valid confirmation ID is required",
                code: "INVALID_CONFIRMATION_INPUT",
                details: parsed.error.issues,
            });

            return;
        }

        const userId = getUserId(req);
        await assertCartMeetsConversationRestrictions(userId, await getConversationRestrictions(userId, req.header("x-genie-conversation-id")));

        // This route is called after an authenticated customer explicitly
        // approves the preview in the checkout interface.
        const { error: approvalError } = await supabase.rpc(
            "record_initial_approval",
            { p_user_id: userId, p_confirmation_id: parsed.data.confirmation_id }
        );
        if (approvalError) {
            res.status(409).json({ error: "Please review the current order preview again", code: "INITIAL_APPROVAL_FAILED" });
            return;
        }

        const order = await placeOrder(
            userId,
            parsed.data.confirmation_id
        );

        res.status(201).json(order);

    } catch (error) {
        handleOrderError(error, res);
    }
});


// =====================================================
// ROUTE 4: TRACK ORDER
// GET /api/orders/:orderId/track
// =====================================================

router.get("/:orderId/track", async (req, res) => {

    try {

        const parsed = orderIdSchema.safeParse(
            req.params.orderId
        );

        if (!parsed.success) {

            res.status(400).json({
                error: "Invalid order ID",
                code: "INVALID_ORDER_ID",
            });

            return;
        }

        const userId = getUserId(req);

        const tracking = await trackOrder(
            userId,
            parsed.data
        );

        res.status(200).json(tracking);

    } catch (error) {

        handleOrderError(error, res);
    }
});


// =====================================================
// ROUTE 5: CANCEL ORDER
// POST /api/orders/:orderId/cancel
// =====================================================

router.post("/:orderId/cancel", async (req, res) => {

    try {

        const parsed = orderIdSchema.safeParse(
            req.params.orderId
        );

        if (!parsed.success) {

            res.status(400).json({
                error: "Invalid order ID",
                code: "INVALID_ORDER_ID",
            });

            return;
        }

        const body = z.object({}).strict().safeParse(
            req.body ?? {}
        );

        if (!body.success) {

            res.status(400).json({
                error: "Invalid cancellation input",
                code: "INVALID_ORDER_INPUT",
            });

            return;
        }

        const userId = getUserId(req);

        const cancelledOrder = await cancelOrder(
            userId,
            parsed.data
        );

        res.status(200).json(cancelledOrder);

    } catch (error) {

        handleOrderError(error, res);
    }
});


export default router;
