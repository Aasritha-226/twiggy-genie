
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors());
app.use(express.json());

// Locate the official dataset folder
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.resolve(__dirname, "../../data");

// Restaurant data structure
interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

// Dish data structure
interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

// Load the official dataset
const restaurants: Restaurant[] = JSON.parse(
  fs.readFileSync(
    path.join(dataPath, "restaurants.json"),
    "utf-8"
  )
);

const dishes: Dish[] = JSON.parse(
  fs.readFileSync(
    path.join(dataPath, "dishes.json"),
    "utf-8"
  )
);

// Exclude untrusted restaurant descriptions
// from API responses to reduce prompt injection risk
function safeRestaurant(restaurant: Restaurant) {
  const { description, ...safeData } = restaurant;
  return safeData;
}

// Home API
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to Twiggy Genie API",
    status: "running"
  });
});

// Health check API
app.get("/api/health", (req, res) => {
  res.json({
    status: "healthy",
    restaurants: restaurants.length,
    dishes: dishes.length
  });
});

// Restaurant listing API
app.get("/api/restaurants", (req, res) => {
  const { city, cuisine } = req.query;

  let results = restaurants.filter(
    (restaurant) => restaurant.is_open
  );

  if (typeof city === "string") {
    results = results.filter(
      (restaurant) =>
        restaurant.city.toLowerCase() === city.toLowerCase()
    );
  }

  if (typeof cuisine === "string") {
    results = results.filter(
      (restaurant) =>
        restaurant.cuisine.toLowerCase() === cuisine.toLowerCase()
    );
  }

  res.json({
    count: results.length,
    restaurants: results.map(safeRestaurant)
  });
});

// Restaurant menu API
app.get("/api/restaurants/:id/menu", (req, res) => {
  const restaurant = restaurants.find(
    (item) => item.id === req.params.id
  );

  if (!restaurant) {
    res.status(404).json({
      error: "Restaurant not found"
    });
    return;
  }

  const menu = dishes.filter(
    (dish) => dish.restaurant_id === restaurant.id
  );

  res.json({
    restaurant: safeRestaurant(restaurant),
    count: menu.length,
    menu
  });
});

// Start the backend server
app.listen(PORT, "0.0.0.0", () => {
  console.log("Twiggy Genie Backend Started!");
  console.log(`Server: http://localhost:${PORT}`);
  console.log(`Restaurants loaded: ${restaurants.length}`);
  console.log(`Dishes loaded: ${dishes.length}`);
});
