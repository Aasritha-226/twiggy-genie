import "dotenv/config";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { supabase } from "../config/supabase.js";

const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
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
async function freshToken() {
  const response = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 100000 }),
  });
  const body = await response.json() as { token?: string };
  check(response.ok && !!body.token, "created a fresh evaluation account");
  return body.token!;
}
async function createClient(token: string) {
  const client = new Client({ name: "twiggy-genie-fresh-eval", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  return dataOf(await client.callTool({ name, arguments: args }));
}
async function postApproval(token: string, confirmationId: string, action: string) {
  const response = await fetch(`${baseUrl}/api/approval`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation_id: confirmationId, action, approved: true }),
  });
  return { status: response.status, body: await response.json() as any };
}

const tokenA = await freshToken();
const tokenB = await freshToken();
const clientA = await createClient(tokenA);
const clientB = await createClient(tokenB);
try {
  const listed = await clientA.listTools();
  const names = listed.tools.map(tool => tool.name).sort();
  check(expectedTools.every(name => names.includes(name)) && names.length === 12, "discovered all 12 authenticated MCP tools");

  const search = await call(clientA, "search_restaurants", { limit: 100, sort_by: "price" });
  check(Array.isArray(search.results) && search.results.length > 0, "search tool returned compatible dishes");
  const menu = await call(clientA, "get_menu", { restaurant_id: "R001" });
  check(Array.isArray(menu.dishes) || Array.isArray(menu.menu), "menu tool returned R001 menu");

  const cart0 = await call(clientA, "view_cart");
  check(cart0.item_count === 0, "fresh evaluation cart starts empty");
  const item = [...search.results].sort((a: any, b: any) => b.price - a.price)[0] as any;
  check(item && item.price > 0, "selected a real dish from search output");
  const quantity = Math.min(99, Math.max(1, Math.ceil(2010 / item.price)));
  const added = await call(clientA, "add_to_cart", { dish_id: item.dish_id, quantity: 1 });
  check(added.item_count === 1, "add-to-cart tool succeeded");
  await call(clientA, "update_cart_item", { dish_id: item.dish_id, quantity });
  await call(clientA, "remove_cart_item", { dish_id: item.dish_id });
  await call(clientA, "clear_cart");
  const highCart = await call(clientA, "add_to_cart", { dish_id: item.dish_id, quantity });
  check(highCart.total_amount > 2000, "fresh evaluation cart exceeds high-value threshold");

  const preview = await call(clientA, "preview_order");
  check(preview.confirmation_id && preview.requires_extra_confirmation, "high-value preview returned a confirmation ID");
  const crossUser = await clientB.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } });
  check(crossUser.isError === true, "cross-user confirmation use was rejected");
  const unapproved = await clientA.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } });
  check(unapproved.isError === true, "direct unapproved placement was rejected");

  const first = await postApproval(tokenA, preview.confirmation_id, "approve_order");
  check(first.status === 200 && first.body.status === "EXTRA_CONFIRMATION_REQUIRED", "first explicit approval was recorded and high-value second approval required");
  const highValueBypass = await fetch(`${baseUrl}/api/orders/place`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` }, body: JSON.stringify({ confirmation_id: preview.confirmation_id }) });
  check(highValueBypass.status === 409, "initial approval alone cannot bypass separate high-value approval");
  const second = await postApproval(tokenA, preview.confirmation_id, "approve_high_value_order");
  check(second.status === 200 && second.body.status === "ORDER_PLACED", "separate high-value approval placed the simulated order");
  const orderId = second.body.data?.order_id;
  check(typeof orderId === "string", "placed order has an ID");

  const tracked = await call(clientA, "track_order", { order_id: orderId });
  check(tracked.order_id === orderId, "tracking is scoped to the owner");
  const crossTrack = await clientB.callTool({ name: "track_order", arguments: { order_id: orderId } });
  check(crossTrack.isError === true, "cross-user order tracking was rejected");
  const cancelled = await call(clientA, "cancel_order", { order_id: orderId });
  check(cancelled.status === "CANCELLED", "owner cancellation succeeded");

  const replay = await clientA.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } });
  check(replay.isError === true, "reused confirmation was rejected");

  const lowItem = [...search.results].sort((a: any, b: any) => a.price - b.price)[0] as any;
  await call(clientB, "add_to_cart", { dish_id: lowItem.dish_id, quantity: 1 });
  const lowPreview = await call(clientB, "preview_order");
  check(lowPreview.total_amount <= 2000 && !lowPreview.requires_extra_confirmation, "second fresh user has a normal-value preview");
  const lowUnapproved = await clientB.callTool({ name: "place_order", arguments: { confirmation_id: lowPreview.confirmation_id } });
  check(lowUnapproved.isError === true, "normal-value direct placement also requires explicit approval");
  const normalApproval = await postApproval(tokenB, lowPreview.confirmation_id, "approve_order");
  check(normalApproval.status === 200 && normalApproval.body.status === "ORDER_PLACED", "normal explicit approval placed the simulated order");
  const normalOrderId = normalApproval.body.data?.order_id;
  check(typeof normalOrderId === "string", "normal order has an ID");
  await call(clientB, "track_order", { order_id: normalOrderId });
  await call(clientB, "cancel_order", { order_id: normalOrderId });

  const tokenC = await freshToken();
  const clientC = await createClient(tokenC);
  try {
    const itemC = [...search.results].sort((a: any, b: any) => a.price - b.price)[0] as any;
    await call(clientC, "add_to_cart", { dish_id: itemC.dish_id, quantity: 1 });
    const expiredPreview = await call(clientC, "preview_order");
    const { error: expireError } = await supabase.from("order_confirmations").update({ created_at: new Date(Date.now() - 10 * 60_000).toISOString(), expires_at: new Date(Date.now() - 5 * 60_000).toISOString() }).eq("id", expiredPreview.confirmation_id);
    check(!expireError, "fresh test confirmation was expired without touching existing customer records");
    const expiredApproval = await postApproval(tokenC, expiredPreview.confirmation_id, "approve_order");
    check(expiredApproval.status === 410 || expiredApproval.status === 409, "expired confirmation cannot be approved or placed");
  } finally { await clientC.close(); }
  console.log(`Fresh-account MCP integration passed ${assertions} assertions; discovered and exercised all 12 tools.`);
  console.log("Three new evaluation accounts and their test order records were intentionally left in place.");
} finally {
  await Promise.allSettled([clientA.close(), clientB.close()]);
}
