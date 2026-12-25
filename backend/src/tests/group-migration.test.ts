import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { groupOrderErrorStatus } from "../services/group-order-errors.js";

const migration = readFileSync(
  fileURLToPath(new URL("../../../supabase/migrations/008_shared_group_orders.sql", import.meta.url)),
  "utf8",
);

test("group allergen aggregation filters NULL and uses a typed empty array", () => {
  assert.match(migration, /array_agg\(DISTINCT allergen\) FILTER \(WHERE allergen IS NOT NULL\),'\{\}'::text\[\]/);
  assert.match(migration, /validate_group_allergens/);
});

test("one owner cannot have multiple active transferred group checkouts", () => {
  assert.match(migration, /UNIQUE INDEX[^;]*food_order_groups_one_checkout_per_owner[\s\S]*?WHERE status='CHECKOUT'/);
  assert.match(migration, /OWNER_GROUP_CHECKOUT_ACTIVE/);
});

test("cart, confirmation, and order association is explicit and group scoped", () => {
  assert.match(migration, /carts ADD COLUMN IF NOT EXISTS food_order_group_id/);
  assert.match(migration, /order_confirmations ADD COLUMN IF NOT EXISTS food_order_group_id/);
  assert.match(migration, /GROUP_CONFIRMATION_REQUIRED/);
  assert.match(migration, /WHERE c\.user_id=NEW\.user_id AND c\.food_order_group_id=g\.id/);
  assert.doesNotMatch(migration, /WHERE owner_user_id=NEW\.user_id AND status='CHECKOUT'/);
});

test("aggregated dish additions retain every participant's quantity attribution", () => {
  assert.match(migration, /food_order_group_item_contributions/);
  assert.match(migration, /ON CONFLICT\(group_id,dish_id\) DO UPDATE SET quantity=public\.food_order_group_items\.quantity\+EXCLUDED\.quantity,updated_at=clock_timestamp\(\)/);
  assert.doesNotMatch(migration, /DO UPDATE SET quantity=public\.food_order_group_items\.quantity\+EXCLUDED\.quantity,added_by=EXCLUDED\.added_by/);
});

test("checkout locks profile and cart before the group and checks an empty cart", () => {
  const checkout = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.checkout_food_order_group"));
  assert.ok(checkout.indexOf("FROM public.profiles WHERE id=p_user_id FOR UPDATE") < checkout.indexOf("FROM public.carts WHERE user_id=p_user_id FOR UPDATE"));
  assert.ok(checkout.indexOf("FROM public.carts WHERE user_id=p_user_id FOR UPDATE") < checkout.indexOf("FROM public.food_order_groups WHERE id=p_group_id FOR UPDATE"));
  assert.match(checkout, /OWNER_CART_MUST_BE_EMPTY/);
});

test("abandoned checkout recovery invalidates confirmations and clears only its own transfer", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.recover_food_order_group_checkout/);
  assert.match(migration, /SET invalidated_at=clock_timestamp\(\).*food_order_group_id=p_group_id/s);
  assert.match(migration, /IF v_cart\.food_order_group_id=p_group_id THEN[\s\S]*?DELETE FROM public\.cart_items/);
  assert.match(migration, /GROUP_CHECKOUT_NOT_ABANDONED/);
});

test("diet and allergy checks run during add, transfer, and final order insertion", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.assert_group_member_dish/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.assert_food_order_group_restrictions/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.assert_group_order_confirmation/);
});

test("final order trigger validates every item against every member of the bound checkout group", () => {
  const triggerGuard = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.assert_food_order_group_restrictions"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.consume_food_order_group_after_order"),
  );
  assert.match(triggerGuard, /id=v_cart\.food_order_group_id/);
  assert.match(triggerGuard, /status='CHECKOUT'/);
  assert.match(triggerGuard, /FOR v_member IN SELECT user_id,diet,allergens FROM public\.food_order_group_members WHERE group_id=v_group\.id LOOP/);
  assert.match(triggerGuard, /PERFORM public\.assert_group_member_dish\(v_member\.user_id,v_item\.dish_id,v_member\.diet,v_member\.allergens\)/);
});

test("final group dish validation preserves profile and group allergy guards independent of conversation", () => {
  const memberCheck = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.assert_group_member_dish"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.create_food_order_group"),
  );
  const profileGuard = memberCheck.indexOf("PERFORM public.assert_dish_allowed(p_user_id,p_dish_id)");
  const groupAllergenGuard = memberCheck.indexOf("RAISE EXCEPTION 'GROUP_ALLERGEN_RESTRICTION'");
  assert.ok(profileGuard >= 0 && groupAllergenGuard > profileGuard, "participant saved allergy check runs before group-specific allergy check");
  assert.match(memberCheck, /public\.validate_group_allergens\(p_group_allergens\)/);
  assert.match(memberCheck, /normalize_food_allergen\(d\.value\)=a\.value/);
});

test("group tables and definer functions have restricted grants and pinned search paths", () => {
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /FROM PUBLIC,anon,authenticated/);
  assert.match(migration, /TO service_role/);
  assert.doesNotMatch(migration, /SECURITY DEFINER(?! SET search_path = '')/);
});

test("checkout contention is a conflict while ownership and membership failures remain forbidden", () => {
  assert.equal(groupOrderErrorStatus("OWNER_GROUP_CHECKOUT_ACTIVE"), 409);
  assert.equal(groupOrderErrorStatus("OWNER_CART_MUST_BE_EMPTY"), 409);
  assert.equal(groupOrderErrorStatus("GROUP_ALREADY_CHECKOUT"), 409);
  assert.equal(groupOrderErrorStatus("GROUP_OWNER_REQUIRED"), 403);
  assert.equal(groupOrderErrorStatus("GROUP_MEMBERSHIP_REQUIRED"), 403);
  assert.equal(groupOrderErrorStatus("DISH_NOT_FOUND"), 404);
});
