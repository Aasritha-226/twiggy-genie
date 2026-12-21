
import { Router } from "express";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { supabase } from "../config/supabase.js";
import { createAuthClient } from "../services/auth.service.js";

const router = Router();

const evalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too many evaluation requests"
  }
});

const evalSchema = z.object({
  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg"
  ]),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30),

  city: z.string().trim().min(1).max(100),

  budget: z.number().positive().max(100000)
});

// Default coordinates for supported cities.
// Used only when evaluator does not supply an address.
const cityCoordinates: Record<
  string,
  { lat: number; lng: number }
> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 }
};

router.post("/token", evalLimiter, async (req, res) => {
  let createdUserId: string | undefined;

  try {
    const parsed = evalSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid evaluation profile",
        details: parsed.error.issues
      });
      return;
    }

    const { diet, allergens, city, budget } = parsed.data;

    const normalizedCity = Object.keys(cityCoordinates)
      .find(
        (name) => name.toLowerCase() === city.toLowerCase()
      );

    if (!normalizedCity) {
      res.status(400).json({
        error: "Unsupported city"
      });
      return;
    }

    const coordinates = cityCoordinates[normalizedCity]!;

    // Generate unique credentials for every evaluation.
    const email = `eval-${randomUUID()}@example.com`;

    const password = randomBytes(32).toString("hex");

    // Create an isolated, pre-confirmed evaluation user.
    const { data: created, error: createError } =
      await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: "Evaluation User"
        },
        app_metadata: {
          evaluation_user: true
        }
      });

    if (createError || !created.user) {
      throw new Error("Unable to create evaluation user");
    }

    createdUserId = created.user.id;

    // Store the evaluation user's preferences.
    const { error: profileError } = await supabase
      .from("profiles")
      .insert({
        id: createdUserId,
        full_name: "Evaluation User",
        diet,
        allergens: [
          ...new Set(
            allergens.map((a) => a.toLowerCase())
          )
        ],
        city: normalizedCity,
        budget,
        delivery_address:
          `Simulated evaluation address, ${normalizedCity}`,
        lat: coordinates.lat,
        lng: coordinates.lng
      });

    if (profileError) {
      throw new Error("Unable to create evaluation profile");
    }

    // Obtain a genuine Supabase access token.
    const authClient = createAuthClient();

    const { data: login, error: loginError } =
      await authClient.auth.signInWithPassword({
        email,
        password
      });

    if (loginError || !login.session) {
      throw new Error("Unable to issue evaluation token");
    }

    res.set("Cache-Control", "no-store");

    res.json({
      token: login.session.access_token
    });

  } catch (error) {
    // Clean up partially created evaluation accounts.
    if (createdUserId) {
      try {
        await supabase.auth.admin.deleteUser(createdUserId);
      } catch {
        console.error("Evaluation user cleanup failed");
      }
    }

    console.error(
      "Evaluation token creation failed:",
      error instanceof Error ? error.message : "Unknown error"
    );

    res.status(500).json({
      error: "Unable to generate evaluation token"
    });
  }
});

export default router;
