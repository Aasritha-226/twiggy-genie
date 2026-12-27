const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
const conversationId = crypto.randomUUID();

async function syntheticToken() {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "nonveg", allergens: ["peanut"], city: "Hyderabad", budget: 1500 }),
  });
  const result = await response.json();
  assert.equal(response.status, 200, "isolated synthetic account must authenticate");
  return result.token;
}

function frame(name, payload) { return `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`; }

(async () => {
  const token = await syntheticToken();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Genie-Conversation-Id": conversationId };
  const searchResponse = await fetch(`${base}/api/search`, {
    method: "POST", headers,
    body: JSON.stringify({ query: "chicken", max_price: 300, max_eta_minutes: 30, limit: 20, sort_by: "rating" }),
  });
  const search = await searchResponse.json();
  assert.equal(searchResponse.status, 200);
  assert.ok(search.results.length > 1, "seeded catalog must offer multiple eligible recommendations");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(({ tokenValue, conversation }) => {
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem("genie-token", tokenValue);
      sessionStorage.setItem("genie-conversation-id", conversation);
    }, { tokenValue: token, conversation: conversationId });
    let chatRequest = 0;
    let activeConfirmationId;
    await page.route("**/api/chat", async route => {
      chatRequest += 1;
      const request = route.request();
      const messages = request.postDataJSON().messages;
      if (chatRequest === 1) {
        const result = { ...search, limit: search.results.length };
        const body = frame("mcp-start", { tool_name: "search_restaurants", arguments: { query: "chicken", max_price: 300, max_eta_minutes: 30 } })
          + frame("mcp-execution", { tool_name: "search_restaurants", arguments: { query: "chicken", max_price: 300, max_eta_minutes: 30 }, status: "success", result, duration_ms: 12 })
          + frame("text-delta", { type: "text-delta", text: "I found **several chicken dishes** under ₹300.\\nwith quick delivery. <img src=x onerror=window.__chatInjected=true> Which would you like?" });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
        return;
      }
      if (chatRequest === 3) {
        const previewResponse = await fetch(`${base}/api/orders/preview`, { method: "POST", headers, body: "{}" });
        const preview = await previewResponse.json();
        assert.equal(previewResponse.status, 200, "chat order preview must be backed by a live secure preview");
        activeConfirmationId = preview.confirmation_id;
        const body = frame("text-delta", { type: "text-delta", text: `Order preview: ${preview.items.map(item => `${item.quantity} × ${item.dish_name}`).join(", ")} from ${preview.restaurant.name}, total ₹${preview.total_amount}, delivered to ${preview.delivery_address}. Please confirm this order preview before I place it.` });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
        return;
      }
      await route.continue();
    });

    await page.goto(`${base}/app/`);
    await page.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20000 });
    await page.locator("#chat-input").fill("I want chicken below ₹300 with quick delivery");
    await page.locator("#chat-send").click();
    await page.getByText("I found several chicken dishes", { exact: false }).waitFor();
    const firstAssistant = page.locator(".chat-bubble.genie-bubble").nth(1);
    assert.equal(await firstAssistant.locator("strong").first().innerText(), "several chicken dishes", "safe Markdown should render bold text");
    assert.equal(await page.locator("img[src='x']").count(), 0, "chat must not execute or render untrusted HTML");
    assert.equal(await page.evaluate(() => window.__chatInjected === true), false, "untrusted event-handler HTML must remain inert");
    assert.match(await firstAssistant.innerText(), /₹300\.\nwith quick delivery\./, "escaped line breaks should render as real line breaks");
    await page.locator("#chat-input").fill("yes the one with the best rating");
    await page.locator("#chat-send").click();
    const ranked = [...search.results].sort((a, b) => (b.restaurant_rating ?? -1) - (a.restaurant_rating ?? -1) || (b.rating ?? -1) - (a.rating ?? -1) || a.eta_minutes - b.eta_minutes || a.price - b.price || a.dish_id.localeCompare(b.dish_id))[0];
    await page.getByText(`I selected ${ranked.dish_name}`, { exact: false }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator("#cart-count").innerText(), "1", "actual contextual selection is added to the authenticated basket");

    await page.locator("#chat-input").fill("yes place the order");
    await page.locator("#chat-send").click();
    await page.getByText("Please confirm this order preview", { exact: false }).waitFor();
    const repeatedPreview = await fetch(`${base}/api/orders/preview`, { method: "POST", headers, body: "{}" }).then(response => response.json());
    assert.equal(repeatedPreview.confirmation_id, activeConfirmationId, "repeated preview for an unchanged basket must preserve its confirmation ID");
    await page.locator("#chat-input").fill("yes");
    const finalResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chat" && response.request().method() === "POST" && response.request().postDataJSON().messages.at(-1)?.content === "yes");
    await page.locator("#chat-send").click();
    const response = await finalResponse;
    assert.equal(response.status(), 200);
    await page.getByText("Your simulated order is placed. Order ID:", { exact: false }).waitFor({ timeout: 20000 });
    const placedText = await page.locator(".chat-bubble.genie-bubble").last().innerText();
    const orderId = placedText.match(/Order ID: ([\da-f-]{36})/i)?.[1];
    assert.ok(orderId, `chat must report only the verified placed order ID (actual=${placedText})`);
    assert.equal(typeof activeConfirmationId, "string");
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "0", null, { timeout: 10000 });
    await page.locator("#chat-input").fill("Confirm Order");
    await page.locator("#chat-send").click();
    await page.getByText("I haven't created another order.", { exact: false }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator(".chat-tool-row[data-tool-name='place_order']").count(), 1, "repeated approval must not replay placement");
    await page.getByRole("button", { name: "Track this order" }).click();
    await page.getByText(orderId, { exact: false }).last().waitFor({ timeout: 10000 });

    const highToken = await syntheticToken();
    const highConversation = crypto.randomUUID();
    const highHeaders = { ...headers, Authorization: `Bearer ${highToken}`, "X-Genie-Conversation-Id": highConversation };
    const highSearch = await fetch(`${base}/api/search`, { method: "POST", headers: highHeaders, body: JSON.stringify({ query: "chicken", max_price: 300, limit: 100 }) }).then(response => response.json());
    const highDish = highSearch.results.find(item => item.price >= 26 && Math.ceil(2001 / item.price) <= 99);
    assert.ok(highDish, "seeded catalog needs an item that can produce a >₹2,000 synthetic test preview");
    const quantity = Math.ceil(2001 / highDish.price);
    const addHigh = await fetch(`${base}/api/cart/items`, { method: "POST", headers: highHeaders, body: JSON.stringify({ dish_id: highDish.dish_id, quantity }) });
    assert.equal(addHigh.status, 200, "high-value synthetic cart setup must pass the real safety and cart APIs");
    const highPreviewResponse = await fetch(`${base}/api/orders/preview`, { method: "POST", headers: highHeaders, body: "{}" });
    const highPreview = await highPreviewResponse.json();
    assert.equal(highPreviewResponse.status, 200);
    assert.equal(highPreview.requires_extra_confirmation, true);
    const highPage = await browser.newPage();
    await highPage.addInitScript(({ tokenValue, conversation }) => {
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem("genie-token", tokenValue);
      sessionStorage.setItem("genie-conversation-id", conversation);
    }, { tokenValue: highToken, conversation: highConversation });
    let highChatRequest = 0;
    await highPage.route("**/api/chat", async route => {
      highChatRequest += 1;
      if (highChatRequest === 1) {
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: frame("text-delta", { type: "text-delta", text: `Order preview total ₹${highPreview.total_amount}. This order is above ₹2,000 and needs separate confirmation. Please confirm this order.` }) });
      } else await route.continue();
    });
    await highPage.goto(`${base}/app/`);
    await highPage.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20000 });
    await highPage.locator("#chat-input").fill("yes place the order");
    await highPage.locator("#chat-send").click();
    await highPage.getByText("needs separate confirmation", { exact: false }).waitFor();
    await highPage.locator("#chat-input").fill("yes");
    await highPage.locator("#chat-send").click();
    await highPage.getByText("The first approval is recorded", { exact: false }).waitFor({ timeout: 15000 });
    await highPage.locator("#chat-input").fill("yes");
    await highPage.locator("#chat-send").click();
    await highPage.getByText("Your simulated order is placed. Order ID:", { exact: false }).waitFor({ timeout: 20000 });
    const highPlacedText = await highPage.locator(".chat-bubble.genie-bubble").last().innerText();
    const highOrderId = highPlacedText.match(/Order ID: ([\da-f-]{36})/i)?.[1];
    assert.ok(highOrderId, "high-value chat must place only after the separate second approval");
    assert.equal(await highPage.locator(".chat-tool-row[data-tool-name='confirm_high_value_order']").count(), 1);
    console.log(JSON.stringify({ result: "PASS", mode: "authenticated browser; initial model turns mocked, backend MCP and order APIs live; no Gemini", normal: { selected: ranked.dish_name, restaurant: ranked.restaurant_name, price_inr: ranked.price, eta_minutes: ranked.eta_minutes, order_id: orderId, repeated_approval_replayed: false, preview_id_reused: true }, high_value: { total_inr: highPreview.total_amount, separate_second_approval: true, order_id: highOrderId } }));
    await highPage.close();
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
