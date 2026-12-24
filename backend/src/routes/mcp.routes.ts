
import { Router } from "express";

import { StreamableHTTPServerTransport } from
    "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { requireAuth } from
    "../middleware/auth.middleware.js";

import { createMcpServer } from
    "../mcp/server.js";

import { validateMcpOrigin } from
    "../middleware/mcp-security.middleware.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";
import { z } from "zod";

const router = Router();

// Authenticate every MCP request

router.use(validateMcpOrigin);
router.use(requireAuth);

router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});

// Streamable HTTP endpoint
router.post("/", async (req, res) => {

    if (!req.userId) {
        res.status(401).json({
            error: "Authentication required",
        });
        return;
    }

    const conversationId = req.header("x-genie-conversation-id");
    if (conversationId && !z.string().uuid().safeParse(conversationId).success) {
        res.status(400).json({ error: "Invalid conversation ID" });
        return;
    }
    let restrictions;
    try {
        restrictions = await getConversationRestrictions(req.userId, conversationId);
    } catch {
        res.status(503).json({ error: "Could not load conversation restrictions" });
        return;
    }
    const server = createMcpServer(req.userId, restrictions);

    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });

    try {

        res.on("close", () => {
            void server.close().catch(error => {
                console.error("MCP cleanup error:", error);
            });
        });

        await server.connect(transport);

        await transport.handleRequest(
            req,
            res,
            req.body
        );

    } catch (error) {

        console.error("MCP request failed:", error);

        if (!res.headersSent) {
            res.status(500).json({
                jsonrpc: "2.0",
                error: {
                    code: -32603,
                    message: "Internal server error",
                },
                id: null,
            });
        }

        await server.close().catch(() => {});
    }
});

// Stateless transport method handling
router.get("/", (_req, res) => {

    res.setHeader("Allow", "POST");

    res.status(405).json({
        jsonrpc: "2.0",
        error: {
            code: -32000,
            message: "Method not allowed",
        },
        id: null,
    });
});

router.delete("/", (_req, res) => {

    res.setHeader("Allow", "POST");

    res.status(405).json({
        jsonrpc: "2.0",
        error: {
            code: -32000,
            message: "Method not allowed",
        },
        id: null,
    });
});

export default router;
