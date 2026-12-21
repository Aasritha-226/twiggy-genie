
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { supabase } from "../config/supabase.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const dataPath = path.resolve(
  __dirname,
  "../../../data"
);

async function seedDatabase() {
  console.log("Starting Twiggy Genie dataset import...");

  const restaurants = JSON.parse(
    fs.readFileSync(
      path.join(dataPath, "restaurants.json"),
      "utf-8"
    )
  );

  const dishes = JSON.parse(
    fs.readFileSync(
      path.join(dataPath, "dishes.json"),
      "utf-8"
    )
  );

  console.log(`Restaurants found: ${restaurants.length}`);
  console.log(`Dishes found: ${dishes.length}`);

  // Import restaurants first because dishes
  // reference restaurant IDs.
  const { error: restaurantError } = await supabase
    .from("restaurants")
    .upsert(restaurants, { onConflict: "id" });

  if (restaurantError) {
    throw new Error(restaurantError.message);
  }

  console.log("Restaurants imported successfully!");

  // Import dishes in batches of 500.
  const batchSize = 500;

  for (let i = 0; i < dishes.length; i += batchSize) {
    const batch = dishes.slice(i, i + batchSize);

    const { error } = await supabase
      .from("dishes")
      .upsert(batch, { onConflict: "id" });

    if (error) {
      throw new Error(
        `Dish import failed at batch ${i}: ${error.message}`
      );
    }

    console.log(
      `Dishes imported: ${Math.min(i + batchSize, dishes.length)}/${dishes.length}`
    );
  }

  // Verify database record counts.
  const restaurantResult = await supabase
    .from("restaurants")
    .select("id", { count: "exact", head: true });

  const dishResult = await supabase
    .from("dishes")
    .select("id", { count: "exact", head: true });

  if (restaurantResult.error || dishResult.error) {
    throw new Error("Unable to verify database counts");
  }

  console.log("\nDatabase import completed!");
  console.log(`Total restaurants: ${restaurantResult.count}`);
  console.log(`Total dishes: ${dishResult.count}`);

  if (
    restaurantResult.count !== restaurants.length ||
    dishResult.count !== dishes.length
  ) {
    throw new Error("Database record counts do not match dataset");
  }
}

seedDatabase().catch((error) => {
  console.error("Import failed:", error.message);
  process.exit(1);
});
