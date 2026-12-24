import { supabase } from "../config/supabase.js";
import { validateFoodSafety } from "../utils/food-safety.js";
import { mergeDietRestrictions, type ExtractedRestrictions } from "../utils/conversation-safety.js";

export class RestrictionGuardError extends Error {
  readonly statusCode = 409;
  readonly code = "CONVERSATION_RESTRICTION_CONFLICT";
  constructor(message: string) { super(message); this.name = "RestrictionGuardError"; }
}

export async function assertCartMeetsConversationRestrictions(userId: string, restrictions: ExtractedRestrictions, extraDishId?: string): Promise<void> {
  if (!restrictions.allergens.length && !restrictions.diet) return;
  const [{ data: profile, error: profileError }, { data: cart, error: cartError }] = await Promise.all([
    supabase.from("profiles").select("diet,allergens").eq("id", userId).maybeSingle(),
    supabase.rpc("get_cart_snapshot", { p_user_id: userId }),
  ]);
  if (profileError || !profile || cartError) throw new Error("Could not verify current food restrictions");
  const cartItems = Array.isArray((cart as { items?: unknown[] } | null)?.items) ? (cart as { items: Array<{ dish_id: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] }> }).items : [];
  const dishIds = [...new Set([...cartItems.map(item => item.dish_id), ...(extraDishId ? [extraDishId] : [])])];
  if (!dishIds.length) return;
  const { data: dishes, error } = await supabase.from("dishes").select("id,veg_type,jain_friendly,allergens").in("id", dishIds);
  if (error || !dishes || dishes.length !== dishIds.length) throw new Error("Could not verify food safety for every cart item");
  const diet = restrictions.diet ? mergeDietRestrictions(profile.diet, restrictions.diet) : profile.diet;
  const allergens = [...new Set([...(profile.allergens ?? []), ...restrictions.allergens])];
  if (dishes.some(dish => !validateFoodSafety({ diet, allergens }, dish).allowed)) throw new RestrictionGuardError("This cart contains an item that conflicts with restrictions stated in this conversation. Remove it before continuing.");
}
