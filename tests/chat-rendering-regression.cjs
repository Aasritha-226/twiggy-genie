const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<main id="chat-history"></main><textarea id="chat-input"></textarea><button id="chat-send"></button><button id="voice-btn"></button><div id="chat-state"></div><details id="chat-activity-panel"><summary id="tool-activity-summary"></summary><div id="chat-activity"></div></details><div id="tool-log"></div>`);
    await page.evaluate(() => {
      window.state = { token: "synthetic", conversationId: "synthetic-conversation", chatMessages: [], chatRecommendations: [], chatActiveConfirmationId: null };
      window.$ = id => document.getElementById(id);
      window.apiBase = "http://mock.invalid";
      window.ensureDeliveryLocation = () => true;
      window.event = () => {};
      window.message = () => {};
      window.refreshCart = async () => {};
      const frame = (name, payload) => `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
      const raw = frame("text-delta", { text: "**Bold** first\\n\\1\\. numbered \\*safe\\* <img src=x onerror=window.__injected=true>" })
        + frame("text-replace", { text: "**Order preview**:\\n\\1\\. Chicken 65, total ₹184. Please confirm. No order has been placed yet." });
      window.fetch = async () => new Response(raw, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
    await page.addScriptTag({ path: path.join(__dirname, "../frontend/chat.js") });
    await page.evaluate(() => { document.querySelector("#chat-input").value = "show preview"; });
    await page.evaluate(() => sendChat());
    const assistant = page.locator(".genie-bubble");
    assert.equal(await assistant.innerText(), "Order preview:\n1. Chicken 65, total ₹184. Please confirm. No order has been placed yet.");
    assert.equal(await assistant.locator("img").count(), 0, "raw HTML remains inert");
    assert.equal(await page.evaluate(() => window.__injected === true), false, "event-handler HTML does not execute");
    assert.equal(await page.locator("#chat-history strong").innerText(), "Order preview", "safe Markdown is rendered after replacement");
    assert.doesNotMatch(await assistant.innerText(), /\\n|\\1\\\./, "escaped newline and numbering markers are normalized");
    console.log(JSON.stringify({ result: "PASS", mode: "deterministic browser SSE mock; no API or Gemini", grounded_text_replacement: true, no_visible_escape_sequences: true, raw_html_inert: true }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
