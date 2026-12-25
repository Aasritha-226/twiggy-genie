
import { Router } from "express";
import { z } from "zod";

import {
  requireAuth
} from "../middleware/auth.middleware.js";

import {
  searchRestaurants,
  SearchError
} from "../services/search.service.js";
import { getConversationRestrictions } from "../services/conversation-restrictions.service.js";

const router = Router();

// ==========================================
// SEARCH INPUT VALIDATION
// ==========================================

export const searchSchema = z.object({

  query: z.string()
    .trim()
    .min(1)
    .max(150)
    .optional(),

  cuisine: z.string()
    .trim()
    .min(1)
    .max(100)
    .optional(),

  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg"
  ]).optional(),

  exclude_allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).optional(),

  max_price: z.number()
    .positive()
    .max(100000)
    .describe("Maximum unit price per dish; independent from the complete cart/order budget")
    .optional(),

  min_rating: z.number()
    .min(0)
    .max(5)
    .optional(),

  min_restaurant_rating: z.number()
    .min(0)
    .max(5)
    .optional(),

  min_spice_level: z.number()
    .int()
    .min(0)
    .max(5)
    .optional(),

  max_spice_level: z.number()
    .int()
    .min(0)
    .max(5)
    .optional(),

  max_eta_minutes: z.number()
    .int()
    .positive()
    .max(1440)
    .optional(),

  sort_by: z.enum([
    "rating",
    "price",
    "eta"
  ]).optional(),

  limit: z.number()
    .int()
    .min(1)
    .max(100)
    .default(20),

  offset: z.number()
    .int()
    .min(0)
    .max(100000)
    .default(0)

}).strict().refine(
  (filters) =>
    filters.min_spice_level === undefined ||
    filters.max_spice_level === undefined ||
    filters.min_spice_level <= filters.max_spice_level,
  {
    message:
      "Minimum spice level cannot exceed maximum spice level",
    path: ["min_spice_level"]
  }
);

// ==========================================
// AUTHENTICATED SEARCH ENDPOINT
// ==========================================

router.post("/", requireAuth, async (req, res) => {
  try {
    const parsed = searchSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid search parameters",
        details: parsed.error.issues
      });
      return;
    }

    if (!req.userId) {
      res.status(401).json({
        error: "Authentication required"
      });
      return;
    }

    const results = await searchRestaurants(
      req.userId,
      parsed.data,
      await getConversationRestrictions(req.userId, req.header("x-genie-conversation-id"))
    );

    res.setHeader("Cache-Control", "no-store");

    res.status(200).json(results);

  } catch (error) {
    if (error instanceof SearchError) {
      res.status(error.statusCode).json({
        error: error.message
      });
      return;
    }

    console.error("Advanced search failed:", error);

    res.status(500).json({
      error: "Unable to complete search"
    });
  }
});

export default router;
