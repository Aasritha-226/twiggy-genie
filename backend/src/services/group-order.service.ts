import { randomBytes } from "node:crypto";
import { supabase } from "../config/supabase.js";
import type { ExtractedRestrictions } from "../utils/conversation-safety.js";
import { groupOrderErrorStatus } from "./group-order-errors.js";

export class GroupOrderError extends Error {
  constructor(message: string, public statusCode = 400, public code = "GROUP_ORDER_FAILED") { super(message); this.name = "GroupOrderError"; }
}

function dbError(error: { message?: string } | null): never {
  const text = error?.message ?? "Group order operation failed";
  const match = text.match(/(PROFILE_NOT_FOUND|GROUP_NOT_JOINABLE|GROUP_NOT_OPEN|GROUP_MEMBERSHIP_REQUIRED|DISH_NOT_FOUND|GROUP_RESTAURANT_CONFLICT|GROUP_DIET_RESTRICTION|GROUP_ALLERGEN_RESTRICTION|QUANTITY_LIMIT_EXCEEDED|INVALID_QUANTITY|INVALID_GROUP_RESTRICTION|GROUP_ITEM_NOT_FOUND|GROUP_OWNER_REQUIRED|GROUP_ALREADY_CHECKOUT|OWNER_GROUP_CHECKOUT_ACTIVE|GROUP_CHECKOUT_NOT_ABANDONED|GROUP_NOT_CHECKOUT|GROUP_CART_EMPTY|OWNER_CART_MUST_BE_EMPTY|RESTAURANT_CLOSED|RESTAURANT_CITY_MISMATCH|DIET_RESTRICTION|ALLERGEN_RESTRICTION)/);
  const code = match?.[1] ?? "GROUP_ORDER_FAILED";
  const status = groupOrderErrorStatus(code);
  throw new GroupOrderError(code.replaceAll("_", " ").toLowerCase(), status, code);
}

export async function createGroupOrder(userId: string) {
  const inviteCode = randomBytes(5).toString("hex").toUpperCase().slice(0, 8);
  const { data, error } = await supabase.rpc("create_food_order_group", { p_user_id: userId, p_invite_code: inviteCode });
  if (error) dbError(error);
  return data;
}

export async function joinGroupOrder(userId: string, inviteCode: string, restrictions: ExtractedRestrictions = { allergens: [], diet: null }) {
  const { data, error } = await supabase.rpc("join_food_order_group", { p_user_id: userId, p_invite_code: inviteCode, p_extra_diet: restrictions.diet, p_extra_allergens: restrictions.allergens });
  if (error) dbError(error);
  return data;
}

export async function addGroupOrderItem(userId: string, groupId: string, dishId: string, quantity: number, restrictions: ExtractedRestrictions = { allergens: [], diet: null }) {
  if (restrictions.allergens.length || restrictions.diet) {
    const { error: restrictionError } = await supabase.rpc("tighten_food_order_group_member_restrictions", { p_user_id: userId, p_group_id: groupId, p_extra_diet: restrictions.diet, p_extra_allergens: restrictions.allergens });
    if (restrictionError) dbError(restrictionError);
  }
  const { data, error } = await supabase.rpc("add_food_order_group_item", { p_user_id: userId, p_group_id: groupId, p_dish_id: dishId, p_quantity: quantity });
  if (error) dbError(error);
  return getGroupOrder(userId, groupId);
}

export async function setGroupOrderItem(userId: string, groupId: string, dishId: string, quantity: number) {
  const { error } = await supabase.rpc("set_food_order_group_item", { p_user_id: userId, p_group_id: groupId, p_dish_id: dishId, p_quantity: quantity });
  if (error) dbError(error);
  return getGroupOrder(userId, groupId);
}

export async function checkoutGroupOrder(userId: string, groupId: string, conversationId: string) {
  const { data, error } = await supabase.rpc("checkout_food_order_group", { p_user_id: userId, p_group_id: groupId, p_conversation_id: conversationId });
  if (error) dbError(error);
  return data;
}

export async function recoverGroupOrderCheckout(userId: string, groupId: string) {
  const { data, error } = await supabase.rpc("recover_food_order_group_checkout", { p_user_id: userId, p_group_id: groupId });
  if (error) dbError(error);
  return data;
}

export async function getGroupOrder(userId: string, groupId: string) {
  const { data: group, error } = await supabase.from("food_order_groups").select("id,owner_user_id,invite_code,status,restaurant_id,created_at").eq("id", groupId).maybeSingle();
  if (error) dbError(error);
  if (!group) throw new GroupOrderError("Group not found", 404, "GROUP_NOT_FOUND");
  const { count: memberCheck, error: memberError } = await supabase.from("food_order_group_members").select("user_id", { count: "exact", head: true }).eq("group_id", groupId).eq("user_id", userId);
  if (memberError) dbError(memberError);
  if (!memberCheck) throw new GroupOrderError("Group membership required", 403, "GROUP_MEMBERSHIP_REQUIRED");
  const { count: participantCount, error: countError } = await supabase.from("food_order_group_members").select("user_id", { count: "exact", head: true }).eq("group_id", groupId);
  if (countError) dbError(countError);
  const { data: items, error: itemsError } = await supabase.from("food_order_group_items").select("dish_id,quantity,updated_at,added_by").eq("group_id", groupId).order("updated_at");
  if (itemsError) dbError(itemsError);
  const dishIds = (items ?? []).map(item => item.dish_id);
  const { data: dishes, error: dishesError } = dishIds.length ? await supabase.from("dishes").select("id,name,price,restaurant_id,veg_type,jain_friendly,allergens").in("id", dishIds) : { data: [], error: null };
  if (dishesError) dbError(dishesError);
  const dishMap = new Map((dishes ?? []).map(dish => [dish.id, dish]));
  const { data: contributions, error: contributionError } = await supabase.from("food_order_group_item_contributions").select("dish_id,user_id,quantity").eq("group_id", groupId);
  if (contributionError) dbError(contributionError);
  const cartItems = (items ?? []).flatMap(item => {
    const dish = dishMap.get(item.dish_id);
    const addedBy = (contributions ?? []).filter(contribution => contribution.dish_id === item.dish_id).map(contribution => ({ user_id: contribution.user_id, quantity: contribution.quantity }));
    return dish ? [{ dish_id: dish.id, dish_name: dish.name, unit_price: Number(dish.price), quantity: item.quantity, line_total: Number(dish.price) * item.quantity, veg_type: dish.veg_type, jain_friendly: dish.jain_friendly, allergens: dish.allergens, added_by: addedBy }] : [];
  });
  return { group_id: group.id, invite_code: group.invite_code, status: group.status, restaurant_id: group.restaurant_id, created_at: group.created_at, is_owner: group.owner_user_id === userId, participant_count: participantCount ?? 0, items: cartItems, item_count: cartItems.reduce((sum, item) => sum + item.quantity, 0), total_amount: cartItems.reduce((sum, item) => sum + item.line_total, 0) };
}
