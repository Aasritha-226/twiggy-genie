import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { closeWithDeadline, loadIntegrationEnvironment, progress, requestJson, stage, verifyBackend } from "./integration-support.js";
import { fetchWithTimeout } from "../utils/fetch-timeout.js";

const baseUrl = loadIntegrationEnvironment();
const expectedTools = [
  "search_restaurants", "get_menu", "view_cart", "add_to_cart",
  "update_cart_item", "remove_cart_item", "clear_cart", "preview_order",
  "confirm_high_value_order", "place_order", "track_order", "cancel_order",
];
let assertions = 0;
function check(value: unknown, message: string): asserts value {
  assert.ok(value, message);
  assertions += 1;
}
function dataOf(result: any): any {
  if (result.isError) {
    const text = result.content?.find((item: any) => item.type === "text")?.text;
    let detail: any;
    try { detail = JSON.parse(text); } catch { detail = text; }
    throw new Error(`Unexpected MCP tool error: ${JSON.stringify(detail)}`);
  }
  assertions += 1;
  return result.structuredContent;
}
async function freshToken(label: string, budget = 100000) {
  const response = await requestJson(`${baseUrl}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget }),
  });
  check(response.ok && !!response.data.token, `${label}: created a fresh evaluation account`);
  return response.data.token as string;
}
async function createClient(token: string) {
  const client = new Client({ name: "twiggy-genie-fresh-eval", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (input, init) => fetchWithTimeout(input, init, 15_000),
  });
  await client.connect(transport);
  return client;
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  return dataOf(await client.callTool({ name, arguments: args }));
}
async function postApproval(token: string, confirmationId: string, action: string) {
  return requestJson(`${baseUrl}/api/approval`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation_id: confirmationId, action, approved: true }),
  });
}
function mcpErrorCode(result: any): string | undefined {
  const text = result.content?.find((item: any) => item.type === "text")?.text;
  try { return JSON.parse(text).code; } catch { return undefined; }
}

let clientA: Client | undefined;
let clientB: Client | undefined;
let clientC: Client | undefined;
try {
  await stage("configuration and backend preflight", () => verifyBackend(baseUrl));
  const { supabase } = await import("../config/supabase.js");
  const [tokenA, tokenB] = await stage("create first two isolated evaluation accounts", async () => [
    await freshToken("account A"), await freshToken("account B"),
  ]);
  await stage("initialize authenticated MCP HTTP sessions", async () => {
    clientA = await createClient(tokenA);
    clientB = await createClient(tokenB);
  });

  await stage("discover authenticated MCP tools", async () => {
    const listed = await clientA!.listTools();
    const names = listed.tools.map(tool => tool.name).sort();
    check(expectedTools.every(name => names.includes(name)) && names.length === 12, "discovered all 12 authenticated MCP tools");
  });

  const search = await stage("search and menu MCP requests", async () => {
    const results = await call(clientA!, "search_restaurants", { limit: 100, sort_by: "price" });
    check(Array.isArray(results.results) && results.results.length > 0, "search tool returned compatible dishes");
    const shortcutCases = [
      ["Popular veg", { diet: "veg" }],
      ["Something spicy", { min_spice_level: 3 }],
      ["Under ₹300", { max_price: 300 }],
      ["Fast delivery", { max_eta_minutes: 30, sort_by: "eta" }],
    ] as const;
    for (const [label, filters] of shortcutCases) {
      const response = await requestJson(`${baseUrl}/api/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ ...filters, limit: 8 }),
      });
      check(response.ok && Array.isArray(response.data.results) && response.data.results.length > 0, `${label} structured filter returns compatible dishes from the real seeded database`);
      if (label === "Under ₹300") check(response.data.results.every((dish: any) => dish.price <= 300), "under-₹300 shortcut never returns a dish above its ceiling");
      if (label === "Fast delivery") check(response.data.results.every((dish: any) => dish.eta_minutes <= 30), "fast-delivery shortcut never returns a dish above its ETA ceiling");
    }
    const dishSearch = await requestJson(`${baseUrl}/api/search`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ query: "paneer", limit: 8 }),
    });
    check(dishSearch.ok && dishSearch.data.results.some((dish: any) => dish.dish_name.toLowerCase().includes("paneer")), "normal dish-name search matches seeded dishes");
    const cuisine = results.results[0].cuisine;
    const cuisineSearch = await requestJson(`${baseUrl}/api/search`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ query: cuisine, limit: 8 }),
    });
    check(cuisineSearch.ok && cuisineSearch.data.results.some((dish: any) => dish.cuisine.toLowerCase().includes(cuisine.toLowerCase())), "normal cuisine search matches the restaurant cuisine field");
    const budgetToken = await freshToken("budget-constrained discovery", 250);
    const withinSavedBudget = await requestJson(`${baseUrl}/api/search`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${budgetToken}` },
      body: JSON.stringify({ max_price: 300, limit: 100 }),
    });
    check(withinSavedBudget.ok && withinSavedBudget.data.results.length > 0 && withinSavedBudget.data.results.every((dish: any) => dish.price <= 250) && withinSavedBudget.data.applied_filters.max_price === 250, "saved budget narrows discovery without a broader shortcut or tool filter overriding it");
    const menu = await call(clientA!, "get_menu", { restaurant_id: "R001" });
    check(Array.isArray(menu.dishes) || Array.isArray(menu.menu), "menu tool returned R001 menu");
    return results;
  });

  const item = [...search.results].sort((a: any, b: any) => b.price - a.price)[0] as any;
  check(item && item.price > 0, "selected a real dish from search output");
  const quantity = Math.min(99, Math.max(1, Math.ceil(2010 / item.price)));
  await stage("cart mutation and high-value preview", async () => {
    const cart0 = await call(clientA!, "view_cart");
    check(cart0.item_count === 0, "fresh evaluation cart starts empty");
    const added = await call(clientA!, "add_to_cart", { dish_id: item.dish_id, quantity: 1 });
    check(added.item_count === 1, "add-to-cart tool succeeded");
    await call(clientA!, "update_cart_item", { dish_id: item.dish_id, quantity });
    await call(clientA!, "remove_cart_item", { dish_id: item.dish_id });
    await call(clientA!, "clear_cart");
    const highCart = await call(clientA!, "add_to_cart", { dish_id: item.dish_id, quantity });
    check(highCart.total_amount > 2000, "fresh evaluation cart exceeds high-value threshold");
  });

  const preview = await stage("high-value approval and cross-user protection", async () => {
    const result = await call(clientA!, "preview_order");
    check(result.confirmation_id && result.requires_extra_confirmation, "high-value preview returned a confirmation ID");
    const crossUser = await clientB!.callTool({ name: "place_order", arguments: { confirmation_id: result.confirmation_id } });
    check(crossUser.isError === true, "cross-user confirmation use was rejected");
    const unapproved = await clientA!.callTool({ name: "place_order", arguments: { confirmation_id: result.confirmation_id } });
    check(unapproved.isError === true, "direct unapproved placement was rejected");
    const first = await postApproval(tokenA, result.confirmation_id, "approve_order");
    check(first.status === 200 && first.data.status === "EXTRA_CONFIRMATION_REQUIRED", "first explicit approval was recorded and high-value second approval required");
    const bypass = await requestJson(`${baseUrl}/api/orders/place`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` }, body: JSON.stringify({ confirmation_id: result.confirmation_id }) });
    check(bypass.status === 409, "initial approval alone cannot bypass separate high-value approval");
    const second = await postApproval(tokenA, result.confirmation_id, "approve_high_value_order");
    check(second.status === 200 && second.data.status === "ORDER_PLACED", "separate high-value approval placed the simulated order");
    check(typeof second.data.data?.order_id === "string", "placed order has an ID");
    return { ...result, orderId: second.data.data.order_id as string };
  });

  await stage("tracking, cancellation, and confirmation replay", async () => {
    const tracked = await call(clientA!, "track_order", { order_id: preview.orderId });
    check(tracked.order_id === preview.orderId, "tracking is scoped to the owner");
    const crossTrack = await clientB!.callTool({ name: "track_order", arguments: { order_id: preview.orderId } });
    check(crossTrack.isError === true, "cross-user order tracking was rejected");
    const cancelled = await call(clientA!, "cancel_order", { order_id: preview.orderId });
    check(cancelled.status === "CANCELLED", "owner cancellation succeeded");
    const replay = await clientA!.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } });
    check(replay.isError === true, "reused confirmation was rejected");
  });

  await stage("normal-value approval with second account", async () => {
    const lowItem = [...search.results].sort((a: any, b: any) => a.price - b.price)[0] as any;
    await call(clientB!, "add_to_cart", { dish_id: lowItem.dish_id, quantity: 1 });
    const lowPreview = await call(clientB!, "preview_order");
    check(lowPreview.total_amount <= 2000 && !lowPreview.requires_extra_confirmation, "second fresh user has a normal-value preview");
    const unapproved = await clientB!.callTool({ name: "place_order", arguments: { confirmation_id: lowPreview.confirmation_id } });
    check(unapproved.isError === true, "normal-value direct placement also requires explicit approval");
    const approval = await postApproval(tokenB, lowPreview.confirmation_id, "approve_order");
    check(approval.status === 200 && approval.data.status === "ORDER_PLACED", "normal explicit approval placed the simulated order");
    const orderId = approval.data.data?.order_id;
    check(typeof orderId === "string", "normal order has an ID");
    await call(clientB!, "track_order", { order_id: orderId });
    await call(clientB!, "cancel_order", { order_id: orderId });
  });

  await stage("expiry protection with a third account", async () => {
    const tokenC = await freshToken("account C");
    clientC = await createClient(tokenC);
    const highItem = [...search.results].sort((a: any, b: any) => b.price - a.price)[0] as any;
    const quantity = Math.min(99, Math.max(1, Math.ceil(2010 / highItem.price)));
    await call(clientC, "add_to_cart", { dish_id: highItem.dish_id, quantity });
    const expiredPreview = await call(clientC, "preview_order");
    check(expiredPreview.requires_extra_confirmation === true, "expiry case has an unconsumed high-value confirmation");
    const initial = await postApproval(tokenC, expiredPreview.confirmation_id, "approve_order");
    check(initial.status === 200 && initial.data.status === "EXTRA_CONFIRMATION_REQUIRED", "first approval is recorded without placing the high-value order");

    const createdAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const expiresAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const { data: expiredRows, error: expireError } = await supabase.from("order_confirmations")
      .update({ created_at: createdAt, expires_at: expiresAt })
      .eq("id", expiredPreview.confirmation_id)
      .select("id,created_at,expires_at,initial_approved_at,extra_confirmed_at,consumed_at")
      .single();
    const returnedExpiry = expiredRows?.expires_at ? Date.parse(expiredRows.expires_at) : Number.NaN;
    progress(`expiry DB update diagnostic: expected expires_at <= current client time; returned_row=${!!expiredRows}, db_error_code=${expireError?.code ?? "none"}, requested_expires_at=${expiresAt}, returned_expires_at=${expiredRows?.expires_at ?? "NO_ROW"}, returned_expired=${returnedExpiry <= Date.now()}, initially_approved=${!!expiredRows?.initial_approved_at}, extra_confirmed=${!!expiredRows?.extra_confirmed_at}, consumed=${!!expiredRows?.consumed_at}`);
    check(!expireError && expiredRows?.id && returnedExpiry <= Date.now(), `confirmation expiry update must affect the fresh row and return an already expired database timestamp (db_error_code=${expireError?.code ?? "none"})`);

    const profile = await requestJson(`${baseUrl}/api/profile`, { headers: { Authorization: `Bearer ${tokenC}` } });
    const cartBeforePlace = await call(clientC, "view_cart");
    const { count: ordersBeforePlace, error: orderCountBeforeError } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", profile.data.id);
    check(!orderCountBeforeError, "read fresh account order count before expired placement");
    const extraHttp = await requestJson(`${baseUrl}/api/orders/confirm-extra`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenC}` },
      body: JSON.stringify({ confirmation_id: expiredPreview.confirmation_id }),
    });
    progress(`expired additional approval response: expected HTTP 410 CONFIRMATION_EXPIRED; actual HTTP ${extraHttp.status} ${extraHttp.data?.code ?? "NO_CODE"}`);
    check(extraHttp.status === 410 && extraHttp.data?.code === "CONFIRMATION_EXPIRED", "expired confirmation cannot receive additional approval");

    const apiPlace = await requestJson(`${baseUrl}/api/orders/place`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenC}` },
      body: JSON.stringify({ confirmation_id: expiredPreview.confirmation_id }),
    });
    progress(`expired REST placement response: expected HTTP 410 CONFIRMATION_EXPIRED; actual HTTP ${apiPlace.status} ${apiPlace.data?.code ?? "NO_CODE"}`);
    const cartAfterPlace = await call(clientC, "view_cart");
    const { count: ordersAfterPlace, error: orderCountAfterError } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", profile.data.id);
    progress(`expired REST state diagnostic: expected unchanged cart and order count ${ordersBeforePlace ?? "UNKNOWN"}; actual cart_equal=${JSON.stringify(cartAfterPlace) === JSON.stringify(cartBeforePlace)}, order_count=${ordersAfterPlace ?? "UNKNOWN"}, count_error=${orderCountAfterError?.code ?? "none"}`);
    check(!orderCountAfterError && JSON.stringify(cartAfterPlace) === JSON.stringify(cartBeforePlace) && ordersAfterPlace === ordersBeforePlace, "expired REST placement must not mutate cart or create an order");
    check(apiPlace.status === 410 && apiPlace.data?.code === "CONFIRMATION_EXPIRED", "expired confirmation cannot be approved or placed through REST");
    const repeatedPlace = await requestJson(`${baseUrl}/api/orders/place`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenC}` },
      body: JSON.stringify({ confirmation_id: expiredPreview.confirmation_id }),
    });
    progress(`expired confirmation replay response: expected HTTP 410 CONFIRMATION_EXPIRED; actual HTTP ${repeatedPlace.status} ${repeatedPlace.data?.code ?? "NO_CODE"}`);
    check(repeatedPlace.status === 410 && repeatedPlace.data?.code === "CONFIRMATION_EXPIRED", "repeated use of an expired confirmation remains rejected");

    const mcpExtra = await clientC!.callTool({ name: "confirm_high_value_order", arguments: { confirmation_id: expiredPreview.confirmation_id } });
    const mcpExtraCode = mcpErrorCode(mcpExtra);
    progress(`expired MCP additional approval response: expected isError CONFIRMATION_EXPIRED; actual isError=${!!mcpExtra.isError} code=${mcpExtraCode ?? "NO_CODE"}`);
    check(mcpExtra.isError === true && mcpExtraCode === "CONFIRMATION_EXPIRED", "expired confirmation cannot receive additional approval through MCP");

    const mcpPlace = await clientC!.callTool({ name: "place_order", arguments: { confirmation_id: expiredPreview.confirmation_id } });
    const mcpPlaceCode = mcpErrorCode(mcpPlace);
    progress(`expired MCP placement response: expected isError CONFIRMATION_EXPIRED; actual isError=${!!mcpPlace.isError} code=${mcpPlaceCode ?? "NO_CODE"}`);
    check(mcpPlace.isError === true && mcpPlaceCode === "CONFIRMATION_EXPIRED", "expired confirmation cannot place or replay an order through MCP");

    const databaseAttempts = await Promise.all([
      supabase.rpc("record_initial_approval", { p_user_id: profile.data.id, p_confirmation_id: expiredPreview.confirmation_id }),
      supabase.rpc("confirm_high_value_order", { p_user_id: profile.data.id, p_confirmation_id: expiredPreview.confirmation_id }),
      supabase.rpc("place_order", { p_user_id: profile.data.id, p_confirmation_id: expiredPreview.confirmation_id }),
    ]);
    const databaseCodes = databaseAttempts.map(({ error }) => error?.message ?? "UNEXPECTED_SUCCESS");
    progress(`deployed SQL expiry responses: expected all CONFIRMATION_EXPIRED; actual ${databaseCodes.join(",")}`);
    check(databaseCodes.every(code => code === "CONFIRMATION_EXPIRED"), `deployed SQL approval/high-value/place functions must reject expiry (actual=${databaseCodes.join(",")})`);

    const { data: finalRow, error: finalReadError } = await supabase.from("order_confirmations")
      .select("initial_approved_at,extra_confirmed_at,consumed_at,order_id")
      .eq("id", expiredPreview.confirmation_id).single();
    check(!finalReadError && !!finalRow?.initial_approved_at && !finalRow.extra_confirmed_at && !finalRow.consumed_at && !finalRow.order_id, "expired retries did not add approval, consume the confirmation, or create an order");
  });

  progress(`fresh-account MCP integration passed ${assertions} assertions; all 12 tools were discovered and exercised.`);
  progress("Four fresh evaluation accounts and their test order records were intentionally retained.");
} catch (error) {
  progress(`runner stopped: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await Promise.all([
    clientA && closeWithDeadline("MCP client A", () => clientA!.close()),
    clientB && closeWithDeadline("MCP client B", () => clientB!.close()),
    clientC && closeWithDeadline("MCP client C", () => clientC!.close()),
  ].filter(Boolean) as Promise<void>[]);
}
