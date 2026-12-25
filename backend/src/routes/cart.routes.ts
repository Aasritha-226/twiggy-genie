
import { Router, Request, Response } from "express";
import { z } from "zod";

import { requireAuth } from "../middleware/auth.middleware.js";

import {
    viewCart,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
    CartError
} from "../services/cart.service.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";
import { assertCartMeetsConversationRestrictions, RestrictionGuardError } from "../services/restriction-guard.service.js";

const router = Router();

// All cart endpoints require authentication.

router.use(requireAuth);

// ==========================================
// 1. REQUEST VALIDATION SCHEMAS
// ==========================================

export const dishIdSchema = z.string()
    .trim()
    .regex(/^D\d{4}$/, "Invalid dish ID format");

export const addCartItemSchema = z.object({
    dish_id: dishIdSchema,

    quantity: z.number()
        .int()
        .min(1)
        .max(99)
        .default(1)
}).strict();

export const updateCartItemSchema = z.object({
    quantity: z.number()
        .int()
        .min(1)
        .max(99)
}).strict();

const dishParamsSchema = z.object({
    dishId: dishIdSchema
});

// ==========================================
// 2. SHARED ERROR HANDLING
// ==========================================

function handleCartError(
    error: unknown,
    res: Response
): void {
    if (error instanceof RestrictionGuardError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
    }
    if (error instanceof CartError) {
        res.status(error.statusCode).json({
            error: error.message,
            code: error.code
        });

        return;
    }

    console.error("Cart request failed:", error);

    res.status(500).json({
        error: "Unable to complete cart request",
        code: "INTERNAL_SERVER_ERROR"
    });
}

// ==========================================
// 3. VERIFIED USER ID
// ==========================================

function getUserId(req: Request): string {
    if (!req.userId) {
        throw new CartError(
            "Authentication required",
            401,
            "AUTHENTICATION_REQUIRED"
        );
    }

    return req.userId;
}

// Prevent caching of personalized cart data.

router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});

// ==========================================
// 4. GET /api/cart
// View current cart
// ==========================================

router.get("/", async (req, res) => {
    try {
        const userId = getUserId(req);

        const cart = await viewCart(userId);

        res.status(200).json(cart);

    } catch (error) {
        handleCartError(error, res);
    }
});

// ==========================================
// 5. POST /api/cart/items
// Add a dish to the cart
// ==========================================

router.post("/items", async (req, res) => {
    try {
        const userId = getUserId(req);

        const parsed = addCartItemSchema.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid cart item",
                code: "INVALID_CART_INPUT",
                details: parsed.error.issues
            });

            return;
        }

        const restrictions = await getConversationRestrictions(userId, req.header("x-genie-conversation-id"));
        await assertCartMeetsConversationRestrictions(userId, restrictions, parsed.data.dish_id, false);
        const cart = await addToCart(
            userId,
            parsed.data.dish_id,
            parsed.data.quantity
        );

        res.status(200).json(cart);

    } catch (error) {
        handleCartError(error, res);
    }
});

// ==========================================
// 6. PATCH /api/cart/items/:dishId
// Update dish quantity
// ==========================================

router.patch("/items/:dishId", async (req, res) => {
    try {
        const userId = getUserId(req);

        const params = dishParamsSchema.safeParse(
            req.params
        );

        const body = updateCartItemSchema.safeParse(
            req.body
        );

        if (!params.success) {
            res.status(400).json({
                error: "Invalid dish ID",
                code: "INVALID_DISH_ID",
                details: params.error.issues
            });

            return;
        }

        if (!body.success) {
            res.status(400).json({
                error: "Invalid quantity",
                code: "INVALID_QUANTITY",
                details: body.error.issues
            });

            return;
        }

        const restrictions = await getConversationRestrictions(userId, req.header("x-genie-conversation-id"));
        await assertCartMeetsConversationRestrictions(userId, restrictions, undefined, false);
        const cart = await updateCartItem(
            userId,
            params.data.dishId,
            body.data.quantity
        );

        res.status(200).json(cart);

    } catch (error) {
        handleCartError(error, res);
    }
});

// ==========================================
// 7. DELETE /api/cart/items/:dishId
// Remove a dish from the cart
// ==========================================

router.delete("/items/:dishId", async (req, res) => {
    try {
        const userId = getUserId(req);

        const parsed = dishParamsSchema.safeParse(
            req.params
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid dish ID",
                code: "INVALID_DISH_ID",
                details: parsed.error.issues
            });

            return;
        }

        const cart = await removeCartItem(
            userId,
            parsed.data.dishId
        );

        res.status(200).json(cart);

    } catch (error) {
        handleCartError(error, res);
    }
});

// ==========================================
// 8. DELETE /api/cart
// Clear the entire cart
// ==========================================

router.delete("/", async (req, res) => {
    try {
        const userId = getUserId(req);

        const cart = await clearCart(userId);

        res.status(200).json(cart);

    } catch (error) {
        handleCartError(error, res);
    }
});

export default router;
