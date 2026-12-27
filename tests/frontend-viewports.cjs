const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://localhost:5000";
const screenshotDir = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), "twiggy-frontend-after");
const viewports = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 640 },
];

async function main() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const authResponse = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Hyderabad", budget: 500 }),
    signal: AbortSignal.timeout(20_000),
  });
  const auth = await authResponse.json();
  assert.equal(authResponse.status, 200, "synthetic authenticated profile must be available");
  assert.equal(typeof auth.token, "string");

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: viewports[0] });
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push({ type: "pageerror", message: error.message }));
  page.on("console", message => {
    if (message.type() === "error") browserErrors.push({ type: "console", message: message.text() });
  });
  page.on("requestfailed", request => browserErrors.push({ type: "requestfailed", url: request.url(), error: request.failure()?.errorText }));

  try {
    await page.addInitScript(({ token, apiOrigin }) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("genie-token", token);
      localStorage.setItem("genie-api", apiOrigin);
      window.SpeechRecognition = class {
        start() {
          window.__mockRecognition = this;
          this.onstart?.();
          setTimeout(() => {
            this.onresult?.({ results: [[{ transcript: "mock voice input check" }]] });
            this.onend?.();
          }, 0);
        }
      };
      window.__viewportSpoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window.speechSynthesis, "speak", {
        configurable: true,
        value: utterance => window.__viewportSpoken.push(utterance.text),
      });
    }, { token: auth.token, apiOrigin: base });
    await page.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"), null, { timeout: 20_000 });
    const searchResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/search" && response.request().method() === "POST", { timeout: 15_000 });
    await page.locator("#query").fill("idli");
    await page.locator("#search-btn").click();
    assert.equal((await searchResponse).status(), 200);
    await page.locator(".food-card").first().waitFor({ timeout: 10_000 });

    const results = [];
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(80);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const layout = await page.evaluate(() => {
        const clipped = [...document.querySelectorAll("button, input, select, textarea")]
          .filter(element => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && (rect.left < -1 || rect.right > innerWidth + 1);
          })
          .map(element => ({ id: element.id || null, label: element.getAttribute("aria-label") || element.textContent.trim().slice(0, 40) }));
        const headerBottom = document.querySelector(".topbar").getBoundingClientRect().bottom;
        const heroTop = document.querySelector(".hero").getBoundingClientRect().top;
        return { width: innerWidth, document_width: document.documentElement.scrollWidth, horizontal_overflow: document.documentElement.scrollWidth > innerWidth + 1, clipped, header_hero_overlap: heroTop < headerBottom - 1 };
      });
      const screenshot = path.join(screenshotDir, `${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: screenshot, animations: "disabled" });
      results.push({ ...viewport, ...layout, screenshot });
    }
    let mockedChatCalls = 0;
    await page.route("**/api/chat", async route => {
      mockedChatCalls += 1;
      const frame = (name, payload) => `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
      let body = "";
      if (mockedChatCalls === 1) {
        body += frame("mcp-start", { tool_name: "search_restaurants", arguments: {} });
        body += frame("mcp-execution", { tool_name: "search_restaurants", status: "success", duration_ms: 12, result: {} });
      } else if (mockedChatCalls === 2) {
        body += frame("mcp-start", { tool_name: "search_restaurants", arguments: {} });
        body += frame("mcp-execution", { tool_name: "search_restaurants", status: "error", error_code: "MOCK_SEARCH_ERROR", error: "Mock search failed safely", duration_ms: 7 });
      } else if (mockedChatCalls === 3) {
        body += frame("text-delta", { type: "text-delta", text: "Here is your" });
        body += frame("text-replace", { type: "text-replace", text: "Your order preview: 1 × Chicken 65. Total ₹184. Please confirm this preview. No order has been placed yet." });
      }
      body += frame("text-delta", { type: "text-delta", text: "**Browser check** first\\nsecond\\n\\1\\. numbered \\*safe\\* <img src=x onerror=window.__viewportInjected=true>" });
      await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body });
    });
    await page.locator("#chat-input").fill("mocked send button check");
    await page.locator("#chat-send").click();
    const markdownResponse = page.locator(".chat-bubble.genie-bubble").last();
    await markdownResponse.locator("strong").filter({ hasText: "Browser check" }).waitFor();
    assert.match(await markdownResponse.innerText(), /first\nsecond/);
    assert.match(await markdownResponse.innerText(), /numbered safe/);
    assert.doesNotMatch(await markdownResponse.innerText(), /\\n|\\1\\\./);
    assert.equal(await markdownResponse.locator("em").innerText(), "safe", "escaped emphasis should render without visible backslashes");
    assert.equal(await markdownResponse.locator("img").count(), 0, "streamed HTML must remain inert");
    assert.equal(await page.evaluate(() => window.__viewportInjected === true), false, "streamed HTML must not execute event handlers");
    const activityPanel = page.locator("#chat-activity-panel");
    assert.equal(await activityPanel.getAttribute("open"), null, "completed tool calls should collapse automatically");
    assert.match(await activityPanel.locator(".chat-tool-row").evaluate(node => node.textContent), /Complete.*12 ms/s);
    await activityPanel.locator("summary").click();
    assert.equal(await activityPanel.getAttribute("open"), "", "completed trace remains expandable for inspection");
    await activityPanel.locator("summary").click();
    await page.locator("#chat-input").fill("mocked Enter key check");
    await page.locator("#chat-input").press("Enter");
    await page.getByText("Browser check", { exact: true }).last().waitFor();
    assert.equal(await page.locator(".chat-bubble.user-bubble").count(), 2, "chat Send and Enter should submit once each");
    assert.match(await activityPanel.locator(".chat-tool-error").evaluate(node => node.textContent), /MOCK_SEARCH_ERROR.*Mock search failed safely/s);
    await page.evaluate(() => {
      const row = addToolActivity("active_probe", "running");
      pendingToolRows.set("active_probe", [row]);
    });
    assert.equal(await activityPanel.getAttribute("open"), "", "active tool calls should remain visible");
    assert.match(await activityPanel.locator(".chat-tool-row").last().innerText(), /active probe[\s\S]*Running/);
    await page.evaluate(() => completeToolActivity({ tool_name: "active_probe", status: "success", duration_ms: 23 }));
    assert.match(await activityPanel.locator(".chat-tool-row").last().evaluate(node => node.textContent), /Complete.*23 ms/s);
    assert.equal(await activityPanel.getAttribute("open"), null, "panel collapses when the last active call finishes");
    await page.locator("#voice-replies").click();
    assert.equal(await page.locator("#voice-replies").getAttribute("aria-pressed"), "true", "spoken reply control should toggle on");
    await page.locator("#voice-btn").click();
    await page.getByText("mock voice input check", { exact: true }).waitFor();
    assert.equal(await page.locator(".chat-bubble.user-bubble").count(), 3, "voice input should submit through the chat flow");
    await page.evaluate(() => window.__mockRecognition.onerror?.({ error: "not-allowed" }));
    assert.match(await page.locator("#status").innerText(), /Allow microphone access/);
    const replacedResponse = page.locator(".chat-bubble.genie-bubble").last();
    await replacedResponse.getByText("Your order preview", { exact: false }).waitFor();
    assert.doesNotMatch(await replacedResponse.innerText(), /Here is your/, "grounded replacement must remove streamed fragment instead of appending to it");
    assert.match(await replacedResponse.innerText(), /Chicken 65.*₹184.*confirm.*No order has been placed yet/s);
    await page.waitForFunction(() => window.__viewportSpoken?.some(text => text.includes("Browser check")));
    await page.locator("#voice-replies").click();
    assert.equal(await page.locator("#voice-replies").getAttribute("aria-pressed"), "false", "spoken reply control should toggle off");
    const enterSearchResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/search" && response.request().method() === "POST");
    await page.locator("#query").fill("dosa");
    await page.locator("#query").press("Enter");
    assert.equal((await enterSearchResponse).status(), 200, "search Enter should submit the catalog query");
    await page.locator(".food-card").first().waitFor();
    const accessibilityPage = await browser.newPage();
    accessibilityPage.on("pageerror", error => browserErrors.push({ type: "pageerror", message: error.message }));
    accessibilityPage.on("console", message => {
      if (message.type() === "error") browserErrors.push({ type: "console", message: message.text() });
    });
    await accessibilityPage.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded" });
    await accessibilityPage.keyboard.press("Tab");
    assert.equal(await accessibilityPage.evaluate(() => document.activeElement?.classList.contains("skip-link")), true, "keyboard navigation should reach the skip link first");
    await accessibilityPage.close();
    const firstUserId = await page.evaluate(() => state.profile.id);
    const addButton = page.locator(".food-card [data-add]").first();
    await addButton.click();
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "1", null, { timeout: 10000 });
    const oldConversationId = await page.evaluate(() => state.conversationId);
    const savedPreferencesBeforeNewChat = await page.evaluate(() => ({ diet: state.profile.diet, allergens: [...(state.profile.allergens || [])], budget: state.profile.budget }));
    await page.locator("#new-chat-btn").click();
    await page.waitForFunction(previous => state.conversationId !== previous && document.querySelector("#cart-count")?.textContent === "1", oldConversationId);
    assert.equal(await page.evaluate(() => state.chatMessages.length), 0, "New chat clears prior turns");
    assert.equal(await page.evaluate(() => state.chatRecommendations.length), 0, "New chat clears pending recommendation selection");
    assert.deepEqual(await page.evaluate(() => ({ diet: state.profile.diet, allergens: [...(state.profile.allergens || [])], budget: state.profile.budget })), savedPreferencesBeforeNewChat, "New chat preserves saved profile restrictions and budget");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("genie-conversation-id") === state.conversationId), true, "New chat persists a fresh restriction scope");
    assert.equal(await page.locator("#chat-activity .chat-tool-row").count(), 0, "New chat begins with a clean active trace");
    await page.locator("#auth-toggle").click();
    assert.equal(await page.evaluate(() => localStorage.getItem("genie-token")), null, "sign-out removes the session token");
    assert.equal(await page.locator("#chat-activity-archive details").count(), 0, "sign-out clears account-specific archived activity");
    assert.equal(await page.locator(".food-card").count(), 0, "sign-out clears account-specific results");
    assert.equal(await page.locator("#cart-count").textContent(), "0", "sign-out clears the previous basket view");
    const secondAuthResponse = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Hyderabad", budget: 500 }) });
    const secondAuth = await secondAuthResponse.json();
    assert.equal(secondAuthResponse.status, 200);
    await page.evaluate(token => { state.token = token; localStorage.setItem("genie-token", token); setAuth(); }, secondAuth.token);
    await page.waitForFunction(firstId => state.profileReady && state.profile.id !== firstId, firstUserId, { timeout: 15000 });
    assert.equal(await page.locator("#cart-count").textContent(), "0", "a different synthetic user never sees the prior basket");
    assert.deepEqual(browserErrors, [], `browser must be free of console/page/network errors: ${JSON.stringify(browserErrors)}`);
    if (process.env.BASELINE_MODE !== "1") {
      for (const result of results) {
        assert.equal(result.horizontal_overflow, false, `${result.width}px viewport has horizontal overflow`);
        assert.deepEqual(result.clipped, [], `${result.width}px viewport clips interactive controls`);
        assert.equal(result.header_hero_overlap, false, `${result.width}px viewport overlaps the navigation and hero`);
      }
    }
    console.log(JSON.stringify({ status: "passed", mode: process.env.BASELINE_MODE === "1" ? "baseline capture" : "responsive regression", base, screenshotDir, rendered_search_cards: results.length, mocked_markdown_xss_check: true, chat_send_and_enter: true, voice_controls: true, search_enter: true, new_chat_reset: true, basket_preserved: true, signout_cleanup: true, account_isolation: true, keyboard_skip_link: true, browser_errors: browserErrors.length, viewports: results }));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
