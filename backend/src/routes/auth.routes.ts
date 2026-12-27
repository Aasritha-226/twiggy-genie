
import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { supabase } from "../config/supabase.js";
import { createAuthClient } from "../services/auth.service.js";
import { AUTH_RATE_LIMITED_RESPONSE, isAuthProviderRateLimit } from "../utils/auth-rate-limit.js";

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: AUTH_RATE_LIMITED_RESPONSE
});

const signupSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(72)
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(72)
});

// Register a new user
router.post("/signup", authLimiter, async (req, res) => {
  try {
    const parsed = signupSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid signup details",
        details: parsed.error.issues
      });
      return;
    }

    const { full_name, email, password } = parsed.data;

    const authClient = createAuthClient();

    const { data, error } = await authClient.auth.signUp({
      email,
      password,
      options: {
        data: { full_name },
        emailRedirectTo: process.env.APP_PUBLIC_URL || "http://localhost:5000/app/"
      }
    });

    if (error || !data.user) {
      if (error && isAuthProviderRateLimit(error)) {
        res.status(429).json(AUTH_RATE_LIMITED_RESPONSE);
        return;
      }
      res.status(400).json({
        error: "Unable to register user"
      });
      return;
    }

    const { error: profileError } = await supabase
      .from("profiles")
      .upsert({
        id: data.user.id,
        full_name,
      }, { onConflict: "id", ignoreDuplicates: true });
    if (profileError) {
      res.status(500).json({ error: "Unable to initialize user profile" });
      return;
    }

    res.status(201).json({
      message: data.session
        ? "Registration successful"
        : "Check your email to confirm registration",
      token: data.session?.access_token ?? null,
      user: {
        id: data.user.id,
        email: data.user.email
      }
    });
  } catch {
    res.status(500).json({
      error: "Registration failed"
    });
  }
});

// Login an existing user
router.post("/login", authLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid login details"
      });
      return;
    }

    const authClient = createAuthClient();

    const { data, error } =
      await authClient.auth.signInWithPassword(parsed.data);

    if (error || !data.session || !data.user) {
      if (error && isAuthProviderRateLimit(error)) {
        res.status(429).json(AUTH_RATE_LIMITED_RESPONSE);
        return;
      }
      res.status(401).json({
        error: "Invalid credentials or unconfirmed email"
      });
      return;
    }

    // Ensure the authenticated user has a profile.
    const { error: profileError } = await supabase
      .from("profiles")
      .upsert(
        {
          id: data.user.id,
          full_name: data.user.user_metadata.full_name ?? null
        },
        {
          onConflict: "id",
          ignoreDuplicates: true
        }
      );

    if (profileError) {
      res.status(500).json({
        error: "Unable to initialize user profile"
      });
      return;
    }

    res.json({
      message: "Login successful",
      token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      user: {
        id: data.user.id,
        email: data.user.email
      }
    });
  } catch {
    res.status(500).json({
      error: "Login failed"
    });
  }
});

export default router;
