
import { Router } from "express";

import {
    requireAuth,
} from "../middleware/auth.middleware.js";

import {
    approvalInputSchema,
    approveGenieOrder,
} from "../agent/approval.service.js";
import { mapApprovalRouteFailure } from "../services/approval-errors.js";
import { RestrictionGuardError } from "../services/restriction-guard.service.js";


const router = Router();

router.use(requireAuth);


// =====================================================
// POST /api/approval
// =====================================================

router.post("/", async (req, res) => {

    res.setHeader(
        "Cache-Control",
        "no-store"
    );

    const parsed =
        approvalInputSchema.safeParse(req.body);

    if (!parsed.success) {

        res.status(400).json({

            error: "Invalid approval request",

            code: "INVALID_APPROVAL_INPUT",

            details: parsed.error.issues,
        });

        return;
    }


    const authorization =
        req.headers.authorization;

    if (
        !authorization ||
        !authorization.startsWith("Bearer ")
    ) {

        res.status(401).json({

            error: "Authentication required",
        });

        return;
    }


    const accessToken =
        authorization.slice(7).trim();


    try {

        const result =
            await approveGenieOrder(

                accessToken,

                req.userId!,

                parsed.data,
            req.header("x-genie-conversation-id")
            );


        if (result.success) {

            res.status(200).json(result);

            return;
        }


        if (
            result.status ===
            "EXTRA_CONFIRMATION_REQUIRED"
        ) {

            res.status(200).json(result);

            return;
        }


        res.status(409).json(result);

    } catch (error) {
        if (error instanceof RestrictionGuardError) {
            res.status(error.statusCode).json({ error: error.message, code: error.code });
            return;
        }
        const failure = mapApprovalRouteFailure(error);
        res.status(failure.statusCode).json({ error: failure.message, code: failure.code });
    }
});


export default router;
