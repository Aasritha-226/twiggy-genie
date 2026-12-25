import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadIntegrationEnvironment, progress, requestJson, stage, verifyBackend } from "./integration-support.js";

const base = loadIntegrationEnvironment();
await stage("configuration and backend preflight", () => verifyBackend(base));
const { supabase } = await import("../config/supabase.js");
const { recordConversationRestrictions } = await import("../services/conversation-restrictions.service.js");
let passed = 0;
function check(value: unknown, message: string): asserts value { assert.ok(value, message); passed++; }
async function json(path: string, token?: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return requestJson(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function freshToken(allergens: string[]) {
  const result = await json("/api/eval/token", undefined, "POST", { diet: "veg", allergens, city: "Bengaluru", budget: 100000 });
  check(result.status === 200 && typeof result.data.token === "string", "fresh isolated evaluation account created");
  return result.data.token as string;
}

async function runIntegration() {
progress("creating four isolated evaluation accounts");
const owner = await freshToken([]);
const participant = await freshToken(["peanut"]);
const stranger = await freshToken([]);
const concurrencyOwner = await freshToken([]);
const ownerProfile = await json("/api/profile", owner);
const conversationId = randomUUID();
progress("checking conversation restriction isolation");
await recordConversationRestrictions(ownerProfile.data.id, conversationId, "Please avoid peanuts in this conversation");
const isolatedSearch = await json("/api/search", owner, "POST", { limit: 100 }, { "X-Genie-Conversation-Id": conversationId });
check(isolatedSearch.status === 200 && isolatedSearch.data.results.every((dish: any) => !dish.allergens?.some((a: string) => a.toLowerCase().includes("peanut"))), "conversation allergy is enforced during search");
const otherConversation = await json("/api/search", stranger, "POST", { limit: 100 }, { "X-Genie-Conversation-Id": randomUUID() });
check(otherConversation.status === 200, "separate user's conversation remains isolated");
progress("creating group, joining participant, and checking membership authorization");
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
progress("checking aggregated contributor quantities and owner-only checkout");
check(added.status === 200 && added.data.item_count === 2, "participant can add a safe shared item");
const sameDishAdded = await json(`/api/groups/${created.data.group_id}/items`, owner, "POST", { dish_id: safeDish.dish_id, quantity: 3 });
check(sameDishAdded.status === 200 && sameDishAdded.data.items[0].quantity === 5, "same dish quantities aggregate across contributors");
const observed = await json(`/api/groups/${created.data.group_id}`, owner);
check(observed.data.items.length === 1 && observed.data.items[0].quantity === 5 && observed.data.items[0].added_by.length === 2 && observed.data.items[0].added_by.reduce((sum: number, item: any) => sum + item.quantity, 0) === 5, "shared cart preserves each contributor and their quantity");
const memberCheckout = await json(`/api/groups/${created.data.group_id}/checkout`, participant, "POST", {}, { "X-Genie-Conversation-Id": randomUUID() });
check(memberCheckout.status === 403, "participant cannot authorize group checkout");
const ownerCart = await json("/api/cart", owner);
check(ownerCart.data.item_count === 0, "owner personal cart remains untouched before authorized checkout");
const checkoutConversation = randomUUID();
const checkoutHeaders = { "X-Genie-Conversation-Id": checkoutConversation };
const checkoutResults = await Promise.all([
  json(`/api/groups/${created.data.group_id}/checkout`, owner, "POST", {}, checkoutHeaders),
  json(`/api/groups/${created.data.group_id}/checkout`, owner, "POST", {}, checkoutHeaders),
]);
const checkoutGroupAfter = await json(`/api/groups/${created.data.group_id}`, owner);
const cartAfter = await json("/api/cart", owner);
const { data: cartBinding, error: cartBindingError } = await supabase.from("carts").select("food_order_group_id").eq("user_id", ownerProfile.data.id).maybeSingle();
progress(`same-group concurrent checkout diagnostic: responses=${JSON.stringify(checkoutResults.map(result => ({ status: result.status, code: result.data?.code ?? null })))}, group_status=${checkoutGroupAfter.data?.status ?? "NO_GROUP"}, bound_to_target_group=${cartBinding?.food_order_group_id === created.data.group_id}, cart_item_count=${cartAfter.data?.item_count ?? "NO_CART"}, item_quantities=${JSON.stringify((cartAfter.data?.items ?? []).map((item: any) => item.quantity))}, binding_error=${cartBindingError?.code ?? "none"}`);
check(checkoutResults.filter(result => result.status === 200).length === 1 && checkoutResults.filter(result => result.status === 409).length === 1, `concurrent owner checkout must return one 200 and one 409 (actual=${checkoutResults.map(result => `${result.status}:${result.data?.code ?? "none"}`).join(",")})`);
check(checkoutGroupAfter.data?.status === "CHECKOUT" && !cartBindingError && cartBinding?.food_order_group_id === created.data.group_id, "concurrent checkout leaves the group in CHECKOUT and binds the cart to that group");
check(cartAfter.data?.item_count === 5 && (cartAfter.data?.items ?? []).length === 1 && cartAfter.data.items[0].quantity === 5, "concurrent checkout transfers the shared quantity exactly once without duplication");
progress("checking transferred cart and participant restrictions through preview and final placement");
check(cartAfter.data.item_count === 5, "standard owner cart contains shared quantities for order preview");
const sameConversationAdd = await json("/api/cart/items", owner, "POST", { dish_id: peanutDish.dish_id, quantity: 1 }, checkoutHeaders);
check(sameConversationAdd.status === 409, "group participant restrictions also protect owner cart changes in the checkout conversation");
const newConversation = randomUUID();
const unsafeCartAdd = await json("/api/cart/items", owner, "POST", { dish_id: peanutDish.dish_id, quantity: 1 }, { "X-Genie-Conversation-Id": newConversation });
check(unsafeCartAdd.status === 200, "isolated owner can mutate personal cart from a new conversation for final SQL guard test");
const preview = await json("/api/orders/preview", owner, "POST", {}, { "X-Genie-Conversation-Id": newConversation });
check(preview.status === 200 && typeof preview.data.confirmation_id === "string", "owner can preview the transferred cart in a different conversation");
const cartBeforeFinalPlace = await json("/api/cart", owner);
const { count: ordersBeforeFinalPlace, error: ordersBeforeError } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", ownerProfile.data.id);
assert.equal(ordersBeforeError, null, "read owner order count before unsafe final placement");
const readConfirmation = async () => {
  const result = await supabase.from("order_confirmations")
    .select("user_id,initial_approved_at,extra_confirmed_at,consumed_at,invalidated_at,order_id,expires_at")
    .eq("id", preview.data.confirmation_id).single();
  assert.equal(result.error, null, "read confirmation state around each approval or placement operation");
  assert.equal(result.data?.user_id, ownerProfile.data.id, "approval belongs to the authenticated group owner");
  return result.data!;
};
const confirmationBeforeFirstPlace = await readConfirmation();
const firstPlace = await json("/api/orders/place", owner, "POST", { confirmation_id: preview.data.confirmation_id }, { "X-Genie-Conversation-Id": newConversation });
const confirmationAfterFirstPlace = await readConfirmation();
const firstRequestRecordedApproval = !confirmationBeforeFirstPlace.initial_approved_at && !!confirmationAfterFirstPlace.initial_approved_at && confirmationAfterFirstPlace.user_id === confirmationBeforeFirstPlace.user_id && confirmationAfterFirstPlace.extra_confirmed_at === confirmationBeforeFirstPlace.extra_confirmed_at && confirmationAfterFirstPlace.consumed_at === confirmationBeforeFirstPlace.consumed_at && confirmationAfterFirstPlace.invalidated_at === confirmationBeforeFirstPlace.invalidated_at && confirmationAfterFirstPlace.order_id === confirmationBeforeFirstPlace.order_id && confirmationAfterFirstPlace.expires_at === confirmationBeforeFirstPlace.expires_at;
check(firstRequestRecordedApproval, "REST placement request records the customer's initial approval before final SQL placement");
progress(`initial approval/first placement diagnostic: response=${firstPlace.status}:${firstPlace.data?.code ?? "NO_CODE"}; before=${JSON.stringify(confirmationBeforeFirstPlace)}; after=${JSON.stringify(confirmationAfterFirstPlace)}; approval_transition=${firstRequestRecordedApproval}`);

let finalPlace = firstPlace;
let confirmationBeforeFinalPlace = confirmationAfterFirstPlace;
let confirmationAfterFinalPlace = confirmationAfterFirstPlace;
if (firstPlace.status === 409 && firstPlace.data.code === "EXTRA_CONFIRMATION_REQUIRED") {
  const beforeExtraApproval = await readConfirmation();
  const extra = await json("/api/orders/confirm-extra", owner, "POST", { confirmation_id: preview.data.confirmation_id });
  const afterExtraApproval = await readConfirmation();
  const extraApprovalRecorded = extra.status === 200 && !!afterExtraApproval.extra_confirmed_at && afterExtraApproval.user_id === beforeExtraApproval.user_id && afterExtraApproval.initial_approved_at === beforeExtraApproval.initial_approved_at && afterExtraApproval.consumed_at === beforeExtraApproval.consumed_at && afterExtraApproval.invalidated_at === beforeExtraApproval.invalidated_at && afterExtraApproval.order_id === beforeExtraApproval.order_id && afterExtraApproval.expires_at === beforeExtraApproval.expires_at;
  check(extraApprovalRecorded, "separate high-value approval is recorded without consuming or invalidating confirmation");
  progress(`additional approval diagnostic: response=${extra.status}:${extra.data?.code ?? "NO_CODE"}; before=${JSON.stringify(beforeExtraApproval)}; after=${JSON.stringify(afterExtraApproval)}; approval_transition=${extraApprovalRecorded}`);
  confirmationBeforeFinalPlace = await readConfirmation();
  finalPlace = await json("/api/orders/place", owner, "POST", { confirmation_id: preview.data.confirmation_id }, { "X-Genie-Conversation-Id": newConversation });
  confirmationAfterFinalPlace = await readConfirmation();
} else if ((firstPlace.status === 409 && firstPlace.data?.code === "GROUP_ALLERGEN_RESTRICTION") || (firstPlace.status === 422 && firstPlace.data?.code === "ALLERGEN_RESTRICTION")) {
  // The first REST request intentionally records initial approval before its
  // nested atomic placement fails. Replay from the now-approved state to prove
  // that approval cannot bypass the final participant restriction.
  confirmationBeforeFinalPlace = await readConfirmation();
  finalPlace = await json("/api/orders/place", owner, "POST", { confirmation_id: preview.data.confirmation_id }, { "X-Genie-Conversation-Id": newConversation });
  confirmationAfterFinalPlace = await readConfirmation();
}
const cartAfterFinalPlace = await json("/api/cart", owner);
const { count: ordersAfterFinalPlace, error: ordersAfterError } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", ownerProfile.data.id);
const { data: finalConfirmation, error: confirmationReadError } = await supabase.from("order_confirmations")
  .select("user_id,initial_approved_at,extra_confirmed_at,consumed_at,invalidated_at,order_id,expires_at")
  .eq("id", preview.data.confirmation_id).single();
const { data: finalBinding, error: finalBindingError } = await supabase.from("carts")
  .select("food_order_group_id").eq("user_id", ownerProfile.data.id).maybeSingle();
const { data: finalGroup, error: finalGroupError } = await supabase.from("food_order_groups")
  .select("status").eq("id", created.data.group_id).single();
const participantProfile = await json("/api/profile", participant);
const { data: participantRestrictions, error: participantRestrictionsError } = await supabase.from("food_order_group_members")
  .select("diet,allergens").eq("group_id", created.data.group_id).eq("user_id", participantProfile.data.id).single();
const { data: unsafeDish, error: dishReadError } = await supabase.from("dishes")
  .select("id,veg_type,jain_friendly,allergens").eq("id", peanutDish.dish_id).single();
const { data: noConversationOverride, error: conversationReadError } = await supabase.from("conversation_restrictions")
  .select("conversation_id").eq("user_id", ownerProfile.data.id).eq("conversation_id", newConversation).maybeSingle();
const { error: memberDishError } = await supabase.rpc("assert_group_member_dish", {
  p_user_id: participantProfile.data.id,
  p_dish_id: peanutDish.dish_id,
  p_group_diet: participantRestrictions?.diet ?? "veg",
  p_group_allergens: participantRestrictions?.allergens ?? [],
});
const restrictionRejected =
  (finalPlace.status === 409 && finalPlace.data?.code === "GROUP_ALLERGEN_RESTRICTION") ||
  (finalPlace.status === 422 && finalPlace.data?.code === "ALLERGEN_RESTRICTION");
const cartUnchanged = JSON.stringify(cartAfterFinalPlace.data) === JSON.stringify(cartBeforeFinalPlace.data);
const confirmationUnchangedDuringRejectedPlacement = confirmationBeforeFinalPlace.user_id === confirmationAfterFinalPlace.user_id && confirmationBeforeFinalPlace.initial_approved_at === confirmationAfterFinalPlace.initial_approved_at && confirmationBeforeFinalPlace.extra_confirmed_at === confirmationAfterFinalPlace.extra_confirmed_at && confirmationBeforeFinalPlace.consumed_at === confirmationAfterFinalPlace.consumed_at && confirmationBeforeFinalPlace.invalidated_at === confirmationAfterFinalPlace.invalidated_at && confirmationBeforeFinalPlace.order_id === confirmationAfterFinalPlace.order_id && confirmationBeforeFinalPlace.expires_at === confirmationAfterFinalPlace.expires_at;
const confirmationFinalStateMatchesAttempt = confirmationAfterFinalPlace.user_id === finalConfirmation?.user_id && confirmationAfterFinalPlace.initial_approved_at === finalConfirmation?.initial_approved_at && confirmationAfterFinalPlace.extra_confirmed_at === finalConfirmation?.extra_confirmed_at && confirmationAfterFinalPlace.consumed_at === finalConfirmation?.consumed_at && confirmationAfterFinalPlace.invalidated_at === finalConfirmation?.invalidated_at && confirmationAfterFinalPlace.order_id === finalConfirmation?.order_id && confirmationAfterFinalPlace.expires_at === finalConfirmation?.expires_at;
progress(`final group SQL placement diagnostic: expected HTTP 409/422 allergy restriction; actual HTTP ${finalPlace.status} code=${finalPlace.data?.code ?? "NO_CODE"}; direct member RPC sqlstate=${memberDishError?.code ?? "none"} message=${memberDishError?.message ?? "NO_ERROR"} details=${memberDishError?.details ?? "none"} hint=${memberDishError?.hint ?? "none"}; group_status=${finalGroup?.status ?? "NO_GROUP"}; cart_bound_to_group=${finalBinding?.food_order_group_id === created.data.group_id}; participant_diet=${participantRestrictions?.diet ?? "UNKNOWN"}; participant_allergens=${JSON.stringify(participantRestrictions?.allergens ?? [])}; unsafe_dish=${JSON.stringify(unsafeDish ?? {})}; conversation_override_present=${!!noConversationOverride}; cart_unchanged=${cartUnchanged}; cart_item_count=${cartAfterFinalPlace.data?.item_count ?? "NO_CART"}; cart_item_quantities=${JSON.stringify((cartAfterFinalPlace.data?.items ?? []).map((item: any) => item.quantity))}; order_count_before=${ordersBeforeFinalPlace ?? "UNKNOWN"}; order_count_after=${ordersAfterFinalPlace ?? "UNKNOWN"}; confirmation_before_rejected_placement=${JSON.stringify(confirmationBeforeFinalPlace)}; confirmation_after_rejected_placement=${JSON.stringify(confirmationAfterFinalPlace)}; confirmation_unchanged_during_rejected_placement=${confirmationUnchangedDuringRejectedPlacement}; confirmation_final=${JSON.stringify(finalConfirmation ?? {})}; confirmation_final_matches=${confirmationFinalStateMatchesAttempt}; read_errors=${JSON.stringify([ordersAfterError?.code, confirmationReadError?.code, finalBindingError?.code, finalGroupError?.code, participantRestrictionsError?.code, dishReadError?.code, conversationReadError?.code].filter(Boolean))}`);
check(restrictionRejected, `final atomic SQL placement must reject the unsafe dish with the exact participant allergy status/code after conversation ID changes (actual=${finalPlace.status}:${finalPlace.data?.code ?? "NO_CODE"}, direct_member_rpc=${memberDishError?.message ?? "NO_ERROR"})`);
check(!ordersAfterError && ordersAfterFinalPlace === ordersBeforeFinalPlace && !confirmationReadError && confirmationUnchangedDuringRejectedPlacement && confirmationFinalStateMatchesAttempt && !finalConfirmation?.consumed_at && !finalConfirmation?.order_id, "unsafe final placement creates no order and leaves confirmation approval/consumption state unchanged");
check(!finalBindingError && finalBinding?.food_order_group_id === created.data.group_id && !finalGroupError && finalGroup?.status === "CHECKOUT" && cartUnchanged, "rejected unsafe placement preserves the transferred group cart binding, contents, and checkout state");
const locked = await json(`/api/groups/${created.data.group_id}/items`, participant, "POST", { dish_id: safeDish.dish_id, quantity: 1 });
check(locked.status === 409, "group cart is frozen after owner starts checkout");

// A separate owner races two distinct groups. The profile lock plus partial unique
// index must permit exactly one transfer and leave the losing group open.
progress("racing checkout requests from two groups owned by one customer");
const parallelA = await json("/api/groups", concurrencyOwner, "POST", {});
const parallelB = await json("/api/groups", concurrencyOwner, "POST", {});
await json(`/api/groups/${parallelA.data.group_id}/items`, concurrencyOwner, "POST", { dish_id: safeDish.dish_id, quantity: 1 });
await json(`/api/groups/${parallelB.data.group_id}/items`, concurrencyOwner, "POST", { dish_id: safeDish.dish_id, quantity: 1 });
const parallelResults = await Promise.all([
  json(`/api/groups/${parallelA.data.group_id}/checkout`, concurrencyOwner, "POST", {}, { "X-Genie-Conversation-Id": randomUUID() }),
  json(`/api/groups/${parallelB.data.group_id}/checkout`, concurrencyOwner, "POST", {}, { "X-Genie-Conversation-Id": randomUUID() }),
]);
const parallelConflict = parallelResults.find(result => result.status === 409);
check(parallelResults.filter(result => result.status === 200).length === 1 && parallelConflict?.data?.code === "OWNER_GROUP_CHECKOUT_ACTIVE", `concurrent checkout from different groups returns one success and the exact owner-active-checkout conflict (actual=${parallelResults.map(result => `${result.status}:${result.data?.code ?? "NO_CODE"}`).join(",")})`);
const parallelStates = await Promise.all([json(`/api/groups/${parallelA.data.group_id}`, concurrencyOwner), json(`/api/groups/${parallelB.data.group_id}`, concurrencyOwner)]);
check(parallelStates.filter(result => result.data.status === "CHECKOUT").length === 1 && parallelStates.filter(result => result.data.status === "OPEN").length === 1, "concurrent group checkout leaves the losing group available");
const activeGroup = parallelStates.find(result => result.data.status === "CHECKOUT")!.data;
const parallelCart = await json("/api/cart", concurrencyOwner);
const { data: parallelBinding, error: parallelBindingError } = await supabase.from("carts").select("food_order_group_id").eq("user_id", (await json("/api/profile", concurrencyOwner)).data.id).maybeSingle();
check(!parallelBindingError && parallelBinding?.food_order_group_id === activeGroup.group_id && parallelCart.data.item_count === 1 && parallelCart.data.items[0]?.quantity === 1, "different-group checkout race transfers one quantity and binds only the winning group");
const activeConversation = randomUUID();
const activePreview = await json("/api/orders/preview", concurrencyOwner, "POST", {}, { "X-Genie-Conversation-Id": activeConversation });
check(activePreview.status === 200, "transferred group cart can be previewed through standard confirmation flow");
progress("recovering an abandoned transfer and rejecting its prior confirmation");
const { error: ageError } = await supabase.from("food_order_groups").update({ checkout_at: new Date(Date.now() - 16 * 60_000).toISOString() }).eq("id", activeGroup.group_id);
assert.equal(ageError, null, "stale-checkout setup updated only the fresh test group");
const recovered = await json(`/api/groups/${activeGroup.group_id}/recover`, concurrencyOwner, "POST", {});
check(recovered.status === 200 && recovered.data.status === "OPEN", "abandoned group checkout can be safely recovered");
const recoveredCart = await json("/api/cart", concurrencyOwner);
check(recoveredCart.status === 200 && recoveredCart.data.item_count === 0, "recovery clears only the group-owned transferred cart");
const { data: confirmationBeforeStaleAttempt, error: staleBeforeError } = await supabase.from("order_confirmations").select("initial_approved_at,extra_confirmed_at,consumed_at,invalidated_at,order_id").eq("id", activePreview.data.confirmation_id).single();
assert.equal(staleBeforeError, null, "read recovered checkout confirmation before replay attempt");
const staleApproval = await json("/api/orders/place", concurrencyOwner, "POST", { confirmation_id: activePreview.data.confirmation_id }, { "X-Genie-Conversation-Id": activeConversation });
const { data: confirmationAfterStaleAttempt, error: staleAfterError } = await supabase.from("order_confirmations").select("initial_approved_at,extra_confirmed_at,consumed_at,invalidated_at,order_id").eq("id", activePreview.data.confirmation_id).single();
check(staleApproval.status === 409 && staleApproval.data.code === "CONFIRMATION_INVALIDATED", `recovered checkout confirmation is rejected with its exact invalidation code (actual=${staleApproval.status}:${staleApproval.data?.code ?? "NO_CODE"})`);
check(!staleAfterError && JSON.stringify(confirmationAfterStaleAttempt) === JSON.stringify(confirmationBeforeStaleAttempt) && confirmationAfterStaleAttempt?.invalidated_at, "rejected stale approval leaves the already-invalidated confirmation unchanged");
check(recovered.data.status === "OPEN" && recoveredCart.data.item_count === 0, "stale confirmation replay leaves the recovered group open and cart empty");
console.log(JSON.stringify({ assertions: passed, status: "passed", fresh_accounts: 4, data_deleted: false }));
}

try {
  await runIntegration();
} catch (error) {
  progress(`group integration runner stopped: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
}
