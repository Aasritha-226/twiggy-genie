const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<main id="chat-history"></main><textarea id="chat-input"></textarea><button id="chat-send"></button><button id="voice-btn"></button><div id="chat-state"></div><details id="chat-activity-panel"><summary id="tool-activity-summary"></summary><div id="chat-activity"></div></details><div id="chat-activity-archive"></div><div id="tool-log"></div>`);
    await page.evaluate(() => {
      window.state = { token: "synthetic", conversationId: "synthetic-conversation", chatMessages: [], chatRecommendations: [], chatActiveConfirmationId: null };
      window.$ = id => document.getElementById(id);
      window.apiBase = "http://mock.invalid";
      window.ensureDeliveryLocation = () => true;
      window.event = () => {};
      window.message = () => {};
      window.refreshCart = async () => {};
      window.addedDishId = null;
      window.add = async id => { window.addedDishId = id; };
      window.chatCalls = 0;
      const frame = (name, payload) => `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
      const raw = frame("mcp-start", { tool_name: "search_restaurants", arguments: {} })
        + frame("mcp-execution", { tool_name: "search_restaurants", status: "success", result: { results: [{ dish_id: "D0100", dish_name: "Chicken 65", restaurant_name: "Test Kitchen", price: 184, eta_minutes: 27 }] }, duration_ms: 9 })
        + frame("mcp-start", { tool_name: "add_to_cart", arguments: { dish_id: "D9999" } })
        + frame("mcp-execution", { tool_name: "add_to_cart", status: "error", error_code: "RESTAURANT_CONFLICT", error: "Basket contains a dish from another restaurant.", duration_ms: 4 })
        + frame("text-delta", { text: "Here is your" })
        + frame("text-replace", { text: "**Order preview**:\\n\\1\\. Chicken 65, total ₹184. Please confirm. No order has been placed yet." });
      window.fetch = async () => {
        window.chatCalls += 1;
        const responseBody = window.chatCalls === 1 ? raw : frame("text-delta", { text: "Fresh task." });
        return new Response(responseBody, { status: 200, headers: { "Content-Type": "text/event-stream" } });
      };
    });
    await page.addScriptTag({ path: path.join(__dirname, "../frontend/chat.js") });
    await page.evaluate(() => { document.querySelector("#chat-input").value = "show preview"; });
    await page.evaluate(() => sendChat());
    const assistant = page.locator(".genie-bubble");
    assert.match(await assistant.innerText(), /^Order preview:\n1\. Chicken 65, total ₹184\. Please confirm\. No order has been placed yet\./);
    assert.equal(await assistant.locator("img").count(), 0, "raw HTML remains inert");
    assert.equal(await page.evaluate(() => window.__injected === true), false, "event-handler HTML does not execute");
    assert.equal(await page.locator("#chat-history strong").first().innerText(), "Order preview", "safe Markdown is rendered after replacement");
    assert.doesNotMatch(await assistant.innerText(), /\\n|\\1\\\./, "escaped newline and numbering markers are normalized");
    assert.equal(await page.locator(".chat-recommendation-card").count(), 1, "verified results mentioned by Genie become actionable cards");
    await page.getByRole("button", { name: "Add Chicken 65 to basket" }).click();
    assert.equal(await page.evaluate(() => window.addedDishId), "D0100", "recommendation action uses the verified catalog ID");
    assert.equal(await page.locator("#chat-activity-panel").getAttribute("open"), null, "completed tool activity collapses automatically");
    assert.match(await page.locator(".chat-tool-error").evaluate(node => node.textContent), /RESTAURANT_CONFLICT.*Basket contains/);
    await page.locator("#chat-input").fill("a new question");
    await page.evaluate(() => sendChat());
    assert.equal(await page.locator("#chat-activity .chat-tool-row").count(), 0, "new task starts with a clean current trace");
    assert.match(await page.locator("#chat-activity-archive").evaluate(node => node.textContent), /RESTAURANT_CONFLICT.*Basket contains/s, "genuine tool error remains in the archived trace");
    console.log(JSON.stringify({ result: "PASS", mode: "deterministic browser SSE mock; no API or Gemini", grounded_text_replacement: true, no_visible_escape_sequences: true, raw_html_inert: true }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
