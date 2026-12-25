import { supabase } from "../config/supabase.js";
import { validateFoodSafety } from "../utils/food-safety.js";
import { isWithinOrderTotalLimit, mergeDietRestrictions, type ExtractedRestrictions } from "../utils/conversation-safety.js";

export class RestrictionGuardError extends Error {
  readonly statusCode = 409;
  constructor(message: string, readonly code = "CONVERSATION_RESTRICTION_CONFLICT") { super(message); this.name = "RestrictionGuardError"; }
}

export async function assertCartMeetsConversationRestrictions(userId: string, restrictions: ExtractedRestrictions, extraDishId?: string, enforceOrderTotal = true): Promise<void> {
  if (!restrictions.allergens.length && !restrictions.diet && restrictions.maxDishPrice == null && (!enforceOrderTotal || restrictions.maxOrderTotal === undefined)) return;
  const [{ data: profile, error: profileError }, { data: cart, error: cartError }] = await Promise.all([
    restrictions.allergens.length || restrictions.diet
      ? supabase.from("profiles").select("diet,allergens").eq("id", userId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.rpc("get_cart_snapshot", { p_user_id: userId }),
  ]);
  if (profileError || cartError) throw new Error("Could not verify current food restrictions");
  const total = Number((cart as { total_amount?: unknown } | null)?.total_amount ?? 0);
  if (enforceOrderTotal && !isWithinOrderTotalLimit(total, restrictions.maxOrderTotal)) {
    throw new RestrictionGuardError(`The cart total exceeds the conversation's ₹${restrictions.maxOrderTotal} order limit. Remove items or explicitly change the limit before previewing or placing the order.`, "ORDER_BUDGET_LIMIT");
  }
  const cartItems = Array.isArray((cart as { items?: unknown[] } | null)?.items) ? (cart as { items: Array<{ dish_id: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] }> }).items : [];
  const dishIds = [...new Set([...cartItems.map(item => item.dish_id), ...(extraDishId ? [extraDishId] : [])])];
  if (!dishIds.length) return;
  const needsFoodSafety = restrictions.allergens.length > 0 || restrictions.diet !== null;
  const { data: dishes, error } = await supabase.from("dishes").select("id,price,veg_type,jain_friendly,allergens").in("id", dishIds);
  if (error || !dishes || dishes.length !== dishIds.length) throw new Error("Could not verify food safety for every cart item");
  if (restrictions.maxDishPrice !== undefined && restrictions.maxDishPrice !== null && dishes.some(dish => Number(dish.price) > restrictions.maxDishPrice!)) {
    throw new RestrictionGuardError(`A cart item exceeds the conversation's ₹${restrictions.maxDishPrice} per-dish ceiling. Remove it or explicitly change the ceiling before continuing.`, "DISH_PRICE_LIMIT");
  }
  if (needsFoodSafety) {
    if (!profile) throw new Error("Could not verify current food restrictions");
    const diet = restrictions.diet ? mergeDietRestrictions(profile.diet, restrictions.diet) : profile.diet;
    const allergens = [...new Set([...(profile.allergens ?? []), ...restrictions.allergens])];
    if (dishes.some(dish => !validateFoodSafety({ diet, allergens }, dish).allowed)) throw new RestrictionGuardError("This cart contains an item that conflicts with restrictions stated in this conversation. Remove it before continuing.");
  }
}
