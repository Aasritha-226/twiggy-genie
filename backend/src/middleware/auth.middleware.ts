
import type {
  Request,
  Response,
  NextFunction
} from "express";

import { verifyAccessToken } from "../services/auth.service.js";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      res.status(401).json({
        error: "Authentication required"
      });
      return;
    }

    const token = authorization.slice(7).trim();

    if (!token) {
      res.status(401).json({
        error: "Access token required"
      });
      return;
    }

    const user = await verifyAccessToken(token);

    if (!user) {
      res.status(401).json({
        error: "Invalid or expired access token"
      });
      return;
    }

    req.userId = user.id;

    next();
  } catch (error) {
    console.error("Authentication verification failed");

    res.status(503).json({
      error: "Authentication service unavailable"
    });
  }
}
