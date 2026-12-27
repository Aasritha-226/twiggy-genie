import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assistantRequestedOrderApproval, assistantRequestedSeparateApproval, chooseBestRatedRecommendation, isBestRatedSelection, isExplicitOrderApproval } from "../utils/order-approval-intent.js";

test("explicit order approvals are narrow and exclude contextual yes responses", () => {
  for (const phrase of ["yes", "YES.", "confirm order", "place the order", "go ahead", "yes I approve", "I confirm", "I approve this order", "yes, I confirm the preview"]) assert.equal(isExplicitOrderApproval(phrase), true);
  for (const phrase of ["yes the one with the best rating", "yes add it", "looks good", "maybe", "yes, but what is the ETA?"]) assert.equal(isExplicitOrderApproval(phrase), false);
});

test("approval must follow an assistant preview request and high value needs a separate request", () => {
  assert.equal(assistantRequestedOrderApproval("Please confirm this order preview before I place it."), true);
  assert.equal(assistantRequestedOrderApproval("Review your order preview. Would you like to place the order?"), true);
  assert.equal(assistantRequestedOrderApproval("I found your best-rated chicken option."), false);
  assert.equal(assistantRequestedSeparateApproval("This is above ₹2,000. Please provide a separate confirmation."), true);
  assert.equal(assistantRequestedSeparateApproval("Please confirm this order."), false);
});

test("best-rated selection chooses the highest-rated currently verified recommendation", () => {
  const candidates = [
    { dish_id: "D0001", restaurant_rating: 4.2, rating: 4.9, eta_minutes: 20, price: 240 },
    { dish_id: "D0002", restaurant_rating: 4.8, rating: 4.1, eta_minutes: 28, price: 280 },
    { dish_id: "D0003", restaurant_rating: 5, rating: 5, eta_minutes: 12, price: 200 },
  ];
  assert.equal(isBestRatedSelection("yes the one with the best rating"), true);
  assert.equal(chooseBestRatedRecommendation(candidates, ["D0001", "D0002"])?.dish_id, "D0002", "unrecommended catalog rows are excluded even with higher ratings");
});

test("preview migration reuses the exact active confirmation and rotates only after cart snapshot changes", async () => {
  const migration = await readFile(new URL("../../../supabase/migrations/010_reuse_active_order_preview.sql", import.meta.url), "utf8");
  assert.match(migration, /preview_snapshot = v_preview/);
  assert.match(migration, /expires_at > v_now/);
  assert.match(migration, /consumed_at IS NULL/);
  assert.match(migration, /invalidated_at IS NULL/);
  assert.match(migration, /RETURN v_preview \|\| jsonb_build_object/);
  assert.match(migration, /UPDATE public\.order_confirmations[\s\S]*SET invalidated_at = v_now/);
});
