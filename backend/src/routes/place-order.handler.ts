import type { Request, Response } from "express";
import { z } from "zod";
import { mapApprovalRouteFailure } from "../services/approval-errors.js";
import { confirmationIdSchema, OrderError, type PlacedOrder } from "../services/order.service.js";

const inputSchema = z.object({ confirmation_id: confirmationIdSchema }).strict();

export interface PlaceOrderRouteDependencies {
  assertRestrictions(userId: string, conversationId?: string): Promise<void>;
  recordInitialApproval(userId: string, confirmationId: string): Promise<{ error: unknown | null }>;
  placeOrder(userId: string, confirmationId: string): Promise<PlacedOrder>;
}

export function createPlaceOrderHandler(dependencies: PlaceOrderRouteDependencies) {
  return async (req: Request, res: Response): Promise<void> => {
    const parsed = inputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "A valid confirmation ID is required", code: "INVALID_CONFIRMATION_INPUT", details: parsed.error.issues });
      return;
    }
    if (!req.userId) {
      res.status(401).json({ error: "Authentication required", code: "AUTHENTICATION_REQUIRED" });
      return;
    }

    const userId = req.userId;
    try {
      await dependencies.assertRestrictions(userId, req.header("x-genie-conversation-id"));
      const { error } = await dependencies.recordInitialApproval(userId, parsed.data.confirmation_id);
      if (error) {
        const failure = mapApprovalRouteFailure(error);
        if (failure.code !== "APPROVAL_OPERATION_FAILED") {
          res.status(failure.statusCode).json({ error: failure.message, code: failure.code });
        } else {
          const dbError = error && typeof error === "object" ? error as Record<string, unknown> : {};
          console.error("Initial approval RPC returned an unrecognized failure", {
            databaseCode: typeof dbError.code === "string" ? dbError.code : "unknown",
            messageLength: typeof dbError.message === "string" ? dbError.message.length : 0,
            hasDetails: typeof dbError.details === "string" && dbError.details.length > 0,
            hasHint: typeof dbError.hint === "string" && dbError.hint.length > 0,
          });
          // Preserve the existing response for non-confirmation RPC failures.
          res.status(409).json({ error: "Please review the current order preview again", code: "INITIAL_APPROVAL_FAILED" });
        }
        return;
      }

      const order = await dependencies.placeOrder(userId, parsed.data.confirmation_id);
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof OrderError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      if (error && typeof error === "object" && "statusCode" in error && "code" in error && "message" in error) {
        const routeError = error as { statusCode: number; code: string; message: string };
        res.status(routeError.statusCode).json({ error: routeError.message, code: routeError.code });
        return;
      }
      console.error("Unexpected order placement route error", error instanceof Error ? error.message : "unknown error");
      res.status(500).json({ error: "Unable to complete order request", code: "INTERNAL_SERVER_ERROR" });
    }
  };
}
