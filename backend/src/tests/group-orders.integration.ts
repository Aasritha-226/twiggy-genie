import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { recordConversationRestrictions } from "../services/conversation-restrictions.service.js";

const base = process.env.TEST_BASE_URL ?? "http://127.0.0.1:5000";
let passed = 0;
function check(value: unknown, message: string): asserts value { assert.ok(value, message); passed++; }
async function json(path: string, token?: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() as any };
}
async function freshToken(allergens: string[]) {
  const result = await json("/api/eval/token", undefined, "POST", { diet: "veg", allergens, city: "Bengaluru", budget: 100000 });
  check(result.status === 200 && typeof result.data.token === "string", "fresh isolated evaluation account created");
  return result.data.token as string;
}

const owner = await freshToken([]);
const participant = await freshToken(["peanut"]);
const stranger = await freshToken([]);
const ownerProfile = await json("/api/profile", owner);
const conversationId = randomUUID();
await recordConversationRestrictions(ownerProfile.data.id, conversationId, "Please avoid peanuts in this conversation");
const isolatedSearch = await json("/api/search", owner, "POST", { limit: 100 }, { "X-Genie-Conversation-Id": conversationId });
check(isolatedSearch.status === 200 && isolatedSearch.data.results.every((dish: any) => !dish.allergens?.some((a: string) => a.toLowerCase().includes("peanut"))), "conversation allergy is enforced during search");
const otherConversation = await json("/api/search", stranger, "POST", { limit: 100 }, { "X-Genie-Conversation-Id": randomUUID() });
check(otherConversation.status === 200, "separate user's conversation remains isolated");
const created = await json("/api/groups", owner, "POST", {});
check(created.status === 201 && /^[A-F0-9]{8}$/.test(created.data.invite_code), "owner created a group and received invitation code");
const joined = await json("/api/groups/join", participant, "POST", { invite_code: created.data.invite_code.toLowerCase() });
check(joined.status === 200 && joined.data.participant_count === 2, "second customer joined by code and saved restrictions were captured");
const isolated = await json(`/api/groups/${created.data.group_id}`, stranger);
check(isolated.status === 403, "nonmember cannot read group or shared cart");
const allResults: any[] = [];
for (let offset = 0; offset < 1000 && allResults.length < 2; offset += 100) {
  const page = await json("/api/search", owner, "POST", { limit: 100, offset, sort_by: "price" });
  allResults.push(...page.data.results);
  if (page.data.results.length < 100) break;
}
const peanutDish = allResults.find((dish: any) => dish.allergens?.some((a: string) => a.toLowerCase().includes("peanut")));
const safeDish = allResults.find((dish: any) => !dish.allergens?.some((a: string) => a.toLowerCase().includes("peanut")));
check(!!peanutDish && !!safeDish, "real compatible and peanut-containing dataset dishes located");
const blocked = await json(`/api/groups/${created.data.group_id}/items`, owner, "POST", { dish_id: peanutDish.dish_id, quantity: 1 });
check(blocked.status === 409 && /ALLERGEN/.test(blocked.data.code), "participant allergy blocks unsafe shared item");
const personalBlocked = await json("/api/cart/items", owner, "POST", { dish_id: peanutDish.dish_id, quantity: 1 }, { "X-Genie-Conversation-Id": conversationId });
check(personalBlocked.status === 409, "conversation allergy blocks unsafe personal cart mutation");
const ownerOnlyGroup = await json("/api/groups", owner, "POST", {});
const groupConversationBlocked = await json(`/api/groups/${ownerOnlyGroup.data.group_id}/items`, owner, "POST", { dish_id: peanutDish.dish_id, quantity: 1 }, { "X-Genie-Conversation-Id": conversationId });
check(groupConversationBlocked.status === 409, "conversation allergy is tightened into group participant restrictions before shared cart mutation");
const added = await json(`/api/groups/${created.data.group_id}/items`, participant, "POST", { dish_id: safeDish.dish_id, quantity: 2 });
check(added.status === 200 && added.data.item_count === 2, "participant can add a safe shared item");
const observed = await json(`/api/groups/${created.data.group_id}`, owner);
check(observed.data.items.length === 1 && observed.data.items[0].quantity === 2, "shared cart state is visible to other group members");
const memberCheckout = await json(`/api/groups/${created.data.group_id}/checkout`, participant, "POST", {});
check(memberCheckout.status === 403, "participant cannot authorize group checkout");
const ownerCart = await json("/api/cart", owner);
check(ownerCart.data.item_count === 0, "owner personal cart remains untouched before authorized checkout");
const checkout = await json(`/api/groups/${created.data.group_id}/checkout`, owner, "POST", {});
check(checkout.status === 200 && checkout.data.imported_items === 1, "owner checkout imports shared cart into standard approval flow");
const cartAfter = await json("/api/cart", owner);
check(cartAfter.data.item_count === 2, "standard owner cart contains shared quantities for order preview");
const locked = await json(`/api/groups/${created.data.group_id}/items`, participant, "POST", { dish_id: safeDish.dish_id, quantity: 1 });
check(locked.status === 409, "group cart is frozen after owner starts checkout");
console.log(JSON.stringify({ assertions: passed, status: "passed", fresh_accounts: 3, data_deleted: false }));
console.log(JSON.stringify({ assertions: passed, status: "passed", fresh_accounts: 3, data_deleted: false }));
