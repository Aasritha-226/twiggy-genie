const assert = require("node:assert/strict");
const path = require("node:path");
require(require.resolve("dotenv", { paths: [path.resolve(__dirname, "..", "backend")] })).config({ path: path.resolve(__dirname, "../backend/.env"), quiet: true });
const { createClient } = require(require.resolve("@supabase/supabase-js", { paths: [path.resolve(__dirname, "..", "backend")] }));
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
const conversationId = crypto.randomUUID();
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const browserIssues = [];

function monitorBrowser(page) {
  page.on("pageerror", error => browserIssues.push({ type: "pageerror", message: error.message }));
  page.on("console", message => {
    if (message.type() === "error") browserIssues.push({ type: "console", message: message.text() });
  });
  page.on("requestfailed", request => {
    const error = request.failure()?.errorText;
    const expectedTrackingAbort = error === "net::ERR_ABORTED" && /\/api\/orders\/[\da-f-]+\/track(?:\?|$)/i.test(request.url());
    if (!expectedTrackingAbort) browserIssues.push({ type: "requestfailed", url: request.url(), error });
  });
  page.on("response", response => {
    if (response.status() >= 400) browserIssues.push({ type: "http", status: response.status(), url: response.url() });
  });
  return page;
}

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

async function createSyntheticPreview() {
  const token = await syntheticToken();
  const conversation = crypto.randomUUID();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Genie-Conversation-Id": conversation };
  const search = await fetch(`${base}/api/search`, { method: "POST", headers, body: JSON.stringify({ query: "chicken", max_price: 300, limit: 100 }) }).then(response => response.json());
  const dish = search.results[0];
  assert.ok(dish, "seeded catalog must provide a synthetic preview dish");
  const added = await fetch(`${base}/api/cart/items`, { method: "POST", headers, body: JSON.stringify({ dish_id: dish.dish_id, quantity: 1 }) });
  assert.equal(added.status, 200);
  const previewResponse = await fetch(`${base}/api/orders/preview`, { method: "POST", headers, body: "{}" });
  const preview = await previewResponse.json();
  assert.equal(previewResponse.status, 200);
  return { token, conversation, headers, preview, dish };
}

async function runInvalidPreviewBrowserCase(browser, record, action, expectedText) {
  const page = monitorBrowser(await browser.newPage());
  await page.addInitScript(({ tokenValue, conversation, apiOrigin }) => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("genie-token", tokenValue);
    localStorage.setItem("genie-api", apiOrigin);
    sessionStorage.setItem("genie-conversation-id", conversation);
  }, { tokenValue: record.token, conversation: record.conversation, apiOrigin: base });
  let calls = 0;
  await page.route("**/api/chat", async route => {
    calls += 1;
    if (calls === 1) {
      const events = frame("mcp-start", { tool_name: "preview_order", arguments: {} })
        + frame("mcp-execution", { tool_name: "preview_order", arguments: {}, status: "success", result: record.preview, duration_ms: 5 })
        + frame("text-delta", { type: "text-delta", text: "Please confirm this order preview." });
      await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: events });
    } else await route.continue();
  });
  await page.goto(`${base}/app/?view=genie`);
  await page.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20000 });
  await page.locator("#chat-input").fill("show my preview");
  await page.locator("#chat-send").click();
  await page.getByText("Please confirm this order preview", { exact: false }).waitFor();
  await action();
  await page.locator("#chat-input").fill("yes");
  await page.locator("#chat-send").click();
  await page.getByText(expectedText, { exact: false }).waitFor({ timeout: 15000 });
  assert.equal(await page.locator(".chat-tool-row[data-tool-name='place_order']").count(), 0, "invalid preview must never reach placement");
  await page.close();
}

(async () => {
  const token = await syntheticToken();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Genie-Conversation-Id": conversationId };
  const searchResponse = await fetch(`${base}/api/search`, {
    method: "POST", headers,
    body: JSON.stringify({ query: "chicken", max_price: 200, max_eta_minutes: 30, limit: 20, sort_by: "rating" }),
  });
  const search = await searchResponse.json();
  assert.equal(searchResponse.status, 200);
  assert.ok(search.results.length > 1, "seeded catalog must offer multiple eligible recommendations");

  const budgetToken = await syntheticToken();
  const budgetUser = await admin.auth.getUser(budgetToken);
  assert.equal(budgetUser.error, null);
  const budgetConversation = crypto.randomUUID();
  const budgetHeaders = { ...headers, Authorization: `Bearer ${budgetToken}`, "X-Genie-Conversation-Id": budgetConversation };
  const savedRestrictions = await admin.from("conversation_restrictions").upsert({ user_id: budgetUser.data.user.id, conversation_id: budgetConversation, allergens: [], diet: null, max_dish_price: 200, max_order_total: 500, expires_at: new Date(Date.now() + 60 * 60_000).toISOString() }, { onConflict: "user_id,conversation_id" });
  assert.equal(savedRestrictions.error, null, "synthetic budget fixture is conversation scoped");
  const budgetSearch = await fetch(`${base}/api/search`, { method: "POST", headers: budgetHeaders, body: JSON.stringify({ query: "chicken", max_price: 200, max_eta_minutes: 30, limit: 20 }) }).then(response => response.json());
  const twoUnitDish = budgetSearch.results.find(item => item.price === 184);
  assert.ok(twoUnitDish, "seeded chicken catalog has the reported Rs 184 option");
  const twoUnitAdd = await fetch(`${base}/api/cart/items`, { method: "POST", headers: budgetHeaders, body: JSON.stringify({ dish_id: twoUnitDish.dish_id, quantity: 2 }) });
  assert.equal(twoUnitAdd.status, 200, "two Rs 184 units pass the Rs 200 per-dish ceiling");
  const twoUnitPreviewResponse = await fetch(`${base}/api/orders/preview`, { method: "POST", headers: budgetHeaders, body: "{}" });
  const twoUnitPreview = await twoUnitPreviewResponse.json();
  assert.equal(twoUnitPreviewResponse.status, 200, "two units fit the separately raised Rs 500 total budget");
  assert.equal(twoUnitPreview.items[0].quantity, 2);
  assert.ok(twoUnitPreview.total_amount <= 500);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = monitorBrowser(await browser.newPage());
    await page.addInitScript(({ tokenValue, conversation, apiOrigin }) => {
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem("genie-token", tokenValue);
      localStorage.setItem("genie-api", apiOrigin);
      sessionStorage.setItem("genie-conversation-id", conversation);
    }, { tokenValue: token, conversation: conversationId, apiOrigin: base });
    let chatRequest = 0;
    let activeConfirmationId;
    let activeExpiresAt;
    let sentRecommendationContext;
    let sentMessages;
    await page.route("**/api/chat", async route => {
      chatRequest += 1;
      const request = route.request();
      if (chatRequest === 2) { sentRecommendationContext = request.postDataJSON().recommendations; sentMessages = request.postDataJSON().messages; }
      const messages = request.postDataJSON().messages;
      if (chatRequest === 1) {
        const result = { ...search, limit: search.results.length };
        const body = frame("mcp-start", { tool_name: "search_restaurants", arguments: { query: "chicken", max_price: 200, max_eta_minutes: 30 } })
          + frame("mcp-execution", { tool_name: "search_restaurants", arguments: { query: "chicken", max_price: 200, max_eta_minutes: 30 }, status: "success", result, duration_ms: 12 })
          + frame("text-delta", { type: "text-delta", text: "I found **several chicken dishes** under ₹200.\\nwith quick delivery. <img src=x onerror=window.__chatInjected=true> Which would you like?" });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
        return;
      }
      if (chatRequest === 2) {
        const ranked = [...search.results].sort((a, b) => (b.restaurant_rating ?? -1) - (a.restaurant_rating ?? -1) || (b.rating ?? -1) - (a.rating ?? -1) || a.eta_minutes - b.eta_minutes || a.price - b.price || a.dish_id.localeCompare(b.dish_id))[0];
        const addedResponse = await fetch(`${base}/api/cart/items`, { method: "POST", headers, body: JSON.stringify({ dish_id: ranked.dish_id, quantity: 1 }) });
        const added = await addedResponse.json();
        assert.equal(addedResponse.status, 200, "deterministic best-rated fixture uses the live authenticated cart API");
        const body = frame("mcp-start", { tool_name: "add_to_cart", arguments: { dish_id: ranked.dish_id, quantity: 1 } })
          + frame("mcp-execution", { tool_name: "add_to_cart", arguments: { dish_id: ranked.dish_id, quantity: 1 }, status: "success", result: added, duration_ms: 12 })
          + frame("text-delta", { type: "text-delta", text: `I selected ${ranked.dish_name}, the highest-rated eligible option, and added one unit at ₹${ranked.price}.` });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
        return;
      }
      if (chatRequest === 3) {
        const previewResponse = await fetch(`${base}/api/orders/preview`, { method: "POST", headers, body: "{}" });
        const preview = await previewResponse.json();
        assert.equal(previewResponse.status, 200, "chat order preview must be backed by a live secure preview");
        activeConfirmationId = preview.confirmation_id;
        activeExpiresAt = preview.expires_at;
        const body = frame("mcp-start", { tool_name: "preview_order", arguments: {} })
          + frame("mcp-execution", { tool_name: "preview_order", arguments: {}, status: "success", result: preview, duration_ms: 12 })
          + frame("text-delta", { type: "text-delta", text: `Order preview: ${preview.items.map(item => `${item.quantity} × ${item.dish_name}`).join(", ")} from ${preview.restaurant.name}, total ₹${preview.total_amount}, delivered to ${preview.delivery_address}. Please confirm this order preview before I place it.` });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
        return;
      }
      await route.continue();
    });

    await page.goto(`${base}/app/?view=genie`);
    await page.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20000 });
    await page.getByText("You’re signed in. Ask Genie to find food, review your basket, or track an order.", { exact: true }).waitFor();
    assert.doesNotMatch(await page.locator("#chat-history").innerText(), /Sign in to start a private conversation/, "authenticated welcome must not show the signed-out copy");
    await page.locator("#chat-input").fill("I want chicken below ₹200 with quick delivery");
    await page.locator("#chat-send").click();
    await page.getByText("I found several chicken dishes", { exact: false }).waitFor();
    const firstAssistant = page.locator(".chat-bubble.genie-bubble").nth(1);
    assert.equal(await firstAssistant.locator("strong").first().innerText(), "several chicken dishes", "safe Markdown should render bold text");
    assert.equal(await page.locator("img[src='x']").count(), 0, "chat must not execute or render untrusted HTML");
    assert.equal(await page.evaluate(() => window.__chatInjected === true), false, "untrusted event-handler HTML must remain inert");
    assert.match(await firstAssistant.innerText(), /₹200\.\nwith quick delivery\./, "escaped line breaks should render as real line breaks");
    await page.locator("#chat-input").fill("yes the one with the best rating");
    await page.locator("#chat-send").click();
    const ranked = [...search.results].sort((a, b) => (b.restaurant_rating ?? -1) - (a.restaurant_rating ?? -1) || (b.rating ?? -1) - (a.rating ?? -1) || a.eta_minutes - b.eta_minutes || a.price - b.price || a.dish_id.localeCompare(b.dish_id))[0];
    try { await page.getByText(`I selected ${ranked.dish_name}`, { exact: false }).waitFor({ timeout: 15000 }); }
    catch { throw new Error(JSON.stringify({ expected_selection: ranked, sent_recommendations: sentRecommendationContext, sent_messages: sentMessages, chat: await page.locator(".chat-bubble").allTextContents(), tools: await page.locator(".chat-tool-row").evaluateAll(rows => rows.map(row => ({ name: row.dataset.toolName, status: row.innerText }))), status: await page.locator("#status").innerText() })); }
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "1", null, { timeout: 10000 });
    const selectedCart = await fetch(`${base}/api/cart`, { headers }).then(response => response.json());
    assert.equal(selectedCart.items.length, 1, "explicit selection must add only one dish variant");
    assert.equal(selectedCart.items[0].dish_id, ranked.dish_id, "the selected catalog dish must not be silently substituted");
    assert.equal(selectedCart.items[0].quantity, 1, "the selected quantity must remain one without a quantity-change request");
    assert.ok(selectedCart.items[0].unit_price <= 200, "each selected unit must honor the Rs 200 dish ceiling");
    assert.equal(await page.locator(".chat-tool-row[data-tool-name='clear_cart']").count(), 0, "the basket must not be cleared during dish selection or approval");

    await page.locator("#chat-input").fill("yes place the order");
    await page.locator("#chat-send").click();
    await page.getByText("Please confirm this order preview", { exact: false }).waitFor();
    const repeatedPreview = await fetch(`${base}/api/orders/preview`, { method: "POST", headers, body: "{}" }).then(response => response.json());
    assert.equal(repeatedPreview.confirmation_id, activeConfirmationId, "repeated preview for an unchanged basket must preserve its confirmation ID");
    assert.equal(repeatedPreview.expires_at, activeExpiresAt, "repeated preview must not extend its original expiry");
    await page.locator("#chat-input").fill("yes I approve");
    const finalResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chat" && response.request().method() === "POST" && response.request().postDataJSON().messages.at(-1)?.content === "yes I approve");
    await page.locator("#chat-send").click();
    const response = await finalResponse;
    assert.equal(response.status(), 200);
    try { await page.getByText("Your simulated order is placed. Order ID:", { exact: false }).waitFor({ timeout: 20000 }); }
    catch { throw new Error(JSON.stringify({ chat: await page.locator(".chat-bubble").allTextContents(), tools: await page.locator(".chat-tool-row").evaluateAll(rows => rows.map(row => ({ name: row.dataset.toolName, text: row.innerText }))), confirmation_id: activeConfirmationId, sent: await page.evaluate(() => state.chatMessages) })); }
    const placedText = await page.locator(".chat-bubble.genie-bubble").last().innerText();
    const orderId = placedText.match(/Order ID: ([\da-f-]{36})/i)?.[1];
    assert.ok(orderId, `chat must report only the verified placed order ID (actual=${placedText})`);
    await page.waitForFunction(id => [...document.querySelectorAll("#chat-activity-archive details summary")].some(node => node.textContent.includes(id)), orderId, { timeout: 10000 });
    assert.equal(typeof activeConfirmationId, "string");
    await page.locator(`.order-history-card[data-order-id="${orderId}"]`).waitFor({ timeout: 10000 });
    const ownHistory = await fetch(`${base}/api/orders`, { headers }).then(response => response.json());
    assert.ok(ownHistory.orders.some(order => order.id === orderId), "history reflects only verified placed orders");
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "0", null, { timeout: 10000 });
    await page.locator("#chat-input").fill("I confirm");
    await page.locator("#chat-send").click();
    await page.getByText("I haven't created another order.", { exact: false }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator(".chat-tool-row[data-tool-name='place_order']").count(), 1, "repeated approval must not replay placement");
    await page.locator(`.order-tracking[data-order-id="${orderId}"]`).waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole("button", { name: "Track this order" }).count(), 0, "tracking starts automatically after verified placement");
    await page.getByRole("button", { name: "Cancel simulated order" }).waitFor({ timeout: 10000 });
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Cancel simulated order" }).click();
    await page.getByText("CANCELLED", { exact: true }).waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole("button", { name: "Cancel simulated order" }).count(), 0, "cancelled order must stop offering cancellation");
    const priorConversationId = await page.evaluate(() => state.conversationId);
    await page.locator("#new-chat-btn").click();
    await page.waitForFunction(previous => state.conversationId !== previous, priorConversationId);
    await page.locator(`.order-history-card[data-order-id="${orderId}"]`).waitFor({ timeout: 10000 });
    assert.equal(await page.locator("#chat-activity .chat-tool-row").count(), 0, "New chat clears the active task trace");

    const clarificationToken = await syntheticToken();
    const clarificationConversation = crypto.randomUUID();
    const clarificationPage = monitorBrowser(await browser.newPage());
    await clarificationPage.addInitScript(({ tokenValue, conversation, apiOrigin }) => {
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem("genie-token", tokenValue);
      localStorage.setItem("genie-api", apiOrigin);
      sessionStorage.setItem("genie-conversation-id", conversation);
    }, { tokenValue: clarificationToken, conversation: clarificationConversation, apiOrigin: base });
    await clarificationPage.goto(`${base}/app/?view=genie`);
    await clarificationPage.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20000 });
    await clarificationPage.evaluate(() => {
      const assistantText = "I found two eligible chicken dishes priced at ₹184. Which would you like?";
      state.chatMessages = [{ role: "user", content: "Find chicken" }, { role: "assistant", content: assistantText }];
      state.chatRecommendations = [{ arguments: { query: "chicken", max_price: 200 }, dish_ids: ["D0001", "D0002"] }];
      addChatBubble("I found two eligible chicken dishes priced at ₹184. Which would you like?", "genie");
    });
    await clarificationPage.locator("#chat-input").fill("yes");
    await clarificationPage.locator("#chat-send").click();
    await clarificationPage.getByText("Which dish would you like me to add?", { exact: false }).waitFor({ timeout: 10000 });
    assert.equal(await clarificationPage.evaluate(() => window.genieLastChatMetrics?.tool_calls), 0, "ambiguous yes must call no tools and make no cart mutation");
    assert.equal(await clarificationPage.locator(".chat-tool-row").count(), 0);
    const otherUserHistory = await fetch(`${base}/api/orders`, { headers: { ...headers, Authorization: `Bearer ${clarificationToken}`, "X-Genie-Conversation-Id": clarificationConversation } }).then(response => response.json());
    assert.equal(otherUserHistory.orders.some(order => order.id === orderId), false, "order history is scoped to the authenticated owner");
    await clarificationPage.close();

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
    const highPage = monitorBrowser(await browser.newPage());
    await highPage.addInitScript(({ tokenValue, conversation, apiOrigin }) => {
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem("genie-token", tokenValue);
      localStorage.setItem("genie-api", apiOrigin);
      sessionStorage.setItem("genie-conversation-id", conversation);
    }, { tokenValue: highToken, conversation: highConversation, apiOrigin: base });
    let highChatRequest = 0;
    await highPage.route("**/api/chat", async route => {
      highChatRequest += 1;
      if (highChatRequest === 1) {
        const previewEvents = frame("mcp-start", { tool_name: "preview_order", arguments: {} })
          + frame("mcp-execution", { tool_name: "preview_order", arguments: {}, status: "success", result: highPreview, duration_ms: 12 })
          + frame("text-delta", { type: "text-delta", text: `Order preview total ₹${highPreview.total_amount}. This order is above ₹2,000 and needs separate confirmation. Please confirm this order.` });
        await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: previewEvents });
      } else await route.continue();
    });
    await highPage.goto(`${base}/app/?view=genie`);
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

    const expired = await createSyntheticPreview();
    const expiredCreatedAt = new Date(Date.now() - 120_000).toISOString();
    const expiredAt = new Date(Date.now() - 60_000).toISOString();
    const expiredUpdate = await admin.from("order_confirmations").update({ created_at: expiredCreatedAt, expires_at: expiredAt }).eq("id", expired.preview.confirmation_id).eq("user_id", (await admin.auth.getUser(expired.token)).data.user.id).select("id,expires_at").single();
    assert.equal(expiredUpdate.error, null, "only the synthetic account's preview should be expired for the browser regression");
    await runInvalidPreviewBrowserCase(browser, expired, async () => {}, "order preview expired");

    const changed = await createSyntheticPreview();
    const changedCart = await fetch(`${base}/api/cart/items`, { method: "POST", headers: changed.headers, body: JSON.stringify({ dish_id: changed.dish.dish_id, quantity: 1 }) });
    assert.equal(changedCart.status, 200, "synthetic cart edit must succeed before stale-preview approval test");
    await runInvalidPreviewBrowserCase(browser, changed, async () => {}, "basket changed after that preview");
    assert.deepEqual(browserIssues, [], `public browser should have no console, page or network errors: ${JSON.stringify(browserIssues)}`);
    console.log(JSON.stringify({ result: "PASS", mode: "authenticated browser; initial model turns mocked, backend MCP and order APIs live; no Gemini", browser_issues: browserIssues.length, normal: { selected: ranked.dish_name, restaurant: ranked.restaurant_name, price_inr: ranked.price, eta_minutes: ranked.eta_minutes, order_id: orderId, repeated_approval_replayed: false, preview_id_reused: true, tracked: true, cancelled: true }, high_value: { total_inr: highPreview.total_amount, separate_second_approval: true, order_id: highOrderId } }));
    await highPage.close();
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
