import { z } from "zod";
import { supabase } from "../config/supabase.js";
import { extractConversationRestrictions, mergeConversationRestrictions, type ExtractedRestrictions } from "../utils/conversation-safety.js";
import type { Diet } from "../utils/food-safety.js";

const idSchema = z.string().uuid();
const nullableLimit = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number)]).refine(value => value >= 1 && value <= 100000).nullable();
const rowSchema = z.object({ allergens: z.array(z.string()), diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).nullable(), max_dish_price: nullableLimit, max_order_total: nullableLimit, expires_at: z.string() });

export async function getConversationRestrictions(userId: string, conversationId?: string): Promise<ExtractedRestrictions> {
  if (!conversationId || !idSchema.safeParse(conversationId).success) return { allergens: [], diet: null };
  const { data, error } = await supabase.from("conversation_restrictions").select("allergens,diet,max_dish_price,max_order_total,expires_at").eq("user_id", userId).eq("conversation_id", conversationId).maybeSingle();
  if (error) throw new Error("Could not load conversation food restrictions");
  const parsed = rowSchema.safeParse(data);
  if (!parsed.success || new Date(parsed.data.expires_at).getTime() <= Date.now()) return { allergens: [], diet: null };
  return { allergens: parsed.data.allergens, diet: parsed.data.diet as Diet | null, maxDishPrice: parsed.data.max_dish_price, maxOrderTotal: parsed.data.max_order_total };
}

export async function recordConversationRestrictions(userId: string, conversationId: string | undefined, text: string): Promise<ExtractedRestrictions> {
  const prior = await getConversationRestrictions(userId, conversationId);
  const next = extractConversationRestrictions(text);
  const merged = mergeConversationRestrictions(prior, next);
  const priceChanged = next.maxDishPrice !== undefined || next.maxOrderTotal !== undefined;
  if (!conversationId || (!next.allergens.length && !next.diet && !priceChanged)) return prior;
  const { error } = await supabase.from("conversation_restrictions").upsert({ user_id: userId, conversation_id: conversationId, allergens: merged.allergens, diet: merged.diet, max_dish_price: merged.maxDishPrice ?? null, max_order_total: merged.maxOrderTotal ?? null, expires_at: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString() }, { onConflict: "user_id,conversation_id" });
  if (error) throw new Error("Could not record conversation food restrictions");
  return merged;
}

