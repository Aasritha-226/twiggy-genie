
import { Router } from "express";
import { z } from "zod";
import { supabase } from "../config/supabase.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = Router();

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(100).optional(),

  city: z.enum([
    "Bengaluru",
    "Hyderabad",
    "Mumbai",
    "Delhi",
    "Pune",
    "Chennai"
  ]).optional(),

  delivery_address: z.string().trim().min(5).max(500).optional(),

  lat: z.number().min(-90).max(90).optional(),

  lng: z.number().min(-180).max(180).optional(),

  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg"
  ]).optional(),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).optional(),

  budget: z.number().positive().max(100000).optional()
}).strict();

// Protect every profile endpoint
router.use(requireAuth);

// Get the authenticated user's profile
router.get("/", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", req.userId!)
      .maybeSingle();

    if (error) {
      res.status(500).json({
        error: "Unable to retrieve profile"
      });
      return;
    }

    if (!data) {
      res.status(404).json({
        error: "Profile not found"
      });
      return;
    }

    res.json(data);
  } catch {
    res.status(500).json({
      error: "Profile retrieval failed"
    });
  }
});

// Update the authenticated user's profile
router.patch("/", async (req, res) => {
  try {
    const parsed = profileSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid profile details",
        details: parsed.error.issues
      });
      return;
    }

    const updates = parsed.data;

    if (updates.allergens) {
      updates.allergens = [
        ...new Set(
          updates.allergens.map(
            (allergen) => allergen.toLowerCase()
          )
        )
      ];
    }

    const { data, error } = await supabase
      .from("profiles")
      .upsert({
        ...updates,
        id: req.userId!,
        updated_at: new Date().toISOString()
      }, {
        onConflict: "id"
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({
        error: "Unable to update profile"
      });
      return;
    }

    res.json({
      message: "Profile updated successfully",
      profile: data
    });
  } catch {
    res.status(500).json({
      error: "Profile update failed"
    });
  }
});

export default router;
