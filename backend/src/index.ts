import authRoutes from "./routes/auth.routes.js";
import mcpRoutes from "./routes/mcp.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { supabase } from "./config/supabase.js";
import evalRoutes from "./routes/eval.routes.js";
import searchRoutes from "./routes/search.routes.js";
import cartRoutes from "./routes/cart.routes.js";
import orderRoutes from "./routes/order.routes.js";
import approvalRoutes from "./routes/approval.routes.js";
import { rateLimit } from "express-rate-limit";
import chatRoutes from "./routes/chat.routes.js";
import groupOrderRoutes from "./routes/group-order.routes.js";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

const allowedOrigins = (process.env.CORS_ORIGINS || process.env.MCP_ALLOWED_ORIGINS || "http://localhost:3000")
  .split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) callback(null, true);
    else callback(new Error("Origin is not allowed"));
  },
  credentials: true,
}));
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/eval", evalRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/groups", groupOrderRoutes);
app.use("/mcp", rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }), mcpRoutes);
app.use("/api/approval", approvalRoutes);
app.use("/api/chat", chatRoutes);




// Explicitly exclude untrusted restaurant descriptions.
const restaurantColumns =
  "id,name,city,cuisine,lat,lng,rating,open_hours,is_open,price_band";

// Home API
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to Twiggy Genie API",
    status: "running"
  });
});

// Database health check
app.get("/api/health", async (req, res) => {
  try {
    const [restaurants, dishes] = await Promise.all([
      supabase
        .from("restaurants")
        .select("id", { count: "exact", head: true }),

      supabase
        .from("dishes")
        .select("id", { count: "exact", head: true })
    ]);

    if (restaurants.error || dishes.error) {
      throw new Error("Database health check failed");
    }

    res.json({
      status: "healthy",
      database: "connected",
      restaurants: restaurants.count,
      dishes: dishes.count
    });
  } catch (error) {
    console.error("Health check failed:", error);

    res.status(503).json({
      status: "unhealthy",
      database: "unavailable"
    });
  }
});

// Restaurant listing API
app.get("/api/restaurants", async (req, res) => {
  try {
    const { city, cuisine } = req.query;

    let query = supabase
      .from("restaurants")
      .select(restaurantColumns)
      .eq("is_open", true);

    if (typeof city === "string" && city.trim()) {
      query = query.ilike("city", city.trim());
    }

    if (typeof cuisine === "string" && cuisine.trim()) {
      query = query.ilike("cuisine", cuisine.trim());
    }

    const { data, error } = await query
      .order("rating", { ascending: false })
      .order("id", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    res.json({
      count: data.length,
      restaurants: data
    });
  } catch (error) {
    console.error("Restaurant search failed:", error);

    res.status(500).json({
      error: "Unable to retrieve restaurants"
    });
  }
});

// Restaurant menu API
app.get("/api/restaurants/:id/menu", async (req, res) => {
  try {
    const restaurantId = req.params.id;

    const { data: restaurant, error: restaurantError } =
      await supabase
        .from("restaurants")
        .select(restaurantColumns)
        .eq("id", restaurantId)
        .maybeSingle();

    if (restaurantError) {
      throw new Error(restaurantError.message);
    }

    if (!restaurant) {
      res.status(404).json({
        error: "Restaurant not found"
      });
      return;
    }

    const { data: menu, error: menuError } =
      await supabase
        .from("dishes")
        .select("*")
        .eq("restaurant_id", restaurantId)
        .order("id", { ascending: true });

    if (menuError) {
      throw new Error(menuError.message);
    }

    res.json({
      restaurant,
      count: menu.length,
      menu
    });
  } catch (error) {
    console.error("Menu retrieval failed:", error);

    res.status(500).json({
      error: "Unable to retrieve menu"
    });
  }
});

// Serve the bundled static client from the same origin for local walkthroughs.
const frontendPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../frontend");
app.use("/app", express.static(frontendPath, { index: "index.html" }));

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log("Twiggy Genie Backend Started!");
  console.log(`Server: http://localhost:${PORT}`);
  console.log("Database provider: Supabase PostgreSQL");
});
