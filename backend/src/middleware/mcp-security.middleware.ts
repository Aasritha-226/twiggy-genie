
import type {
    Request,
    Response,
    NextFunction,
} from "express";


// =====================================================
// ALLOWED MCP ORIGINS
// =====================================================

function getAllowedOrigins(): Set<string> {

    const configuredOrigins =
        (process.env.MCP_ALLOWED_ORIGINS || "")
            .split(",")
            .map(origin => origin.trim())
            .filter(Boolean);

    const allowedOrigins = new Set(configuredOrigins);

    if (process.env.NODE_ENV !== "production") {

        allowedOrigins.add("http://localhost:3000");
        allowedOrigins.add("http://localhost:5000");
        allowedOrigins.add("http://127.0.0.1:3000");
        allowedOrigins.add("http://127.0.0.1:5000");
    }

    return allowedOrigins;
}


// =====================================================
// MCP ORIGIN VALIDATION
// =====================================================

export function validateMcpOrigin(
    req: Request,
    res: Response,
    next: NextFunction
): void {

    const origin = req.headers.origin;

    // Native MCP clients and server-to-server requests
    // may not include an Origin header.
    // Authentication is still required.

    if (origin === undefined) {
        next();
        return;
    }

    const allowedOrigins = getAllowedOrigins();

    if (!allowedOrigins.has(origin)) {

        res.status(403).json({
            jsonrpc: "2.0",
            error: {
                code: -32000,
                message: "MCP origin is not allowed",
            },
            id: null,
        });

        return;
    }

    next();
}
