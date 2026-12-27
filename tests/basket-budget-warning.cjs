const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
const screenshotDir = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), "twiggy-budget-warning");

async function json(pathname, token, options = {}) {
  const response = await fetch(`${base}${pathname}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  return { response, body: await response.json().catch(() => ({})) };
}

(async () => {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const account = await json("/api/eval/token", null, {
    method: "POST",
    body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 300 }),
  });
  assert.equal(account.response.status, 200, "synthetic account should be available");
  const token = account.body.token;
  const search = await json("/api/search", token, { method: "POST", body: JSON.stringify({ query: "chicken", limit: 8 }) });
  assert.equal(search.response.status, 200);
  const dish = search.body.results.find(item => item.price > 0 && item.price <= 300);
  assert.ok(dish, "seeded search should return a dish within the saved preferred budget");
  const quantity = Math.min(99, Math.floor(500 / dish.price) + 1);
  assert.ok(quantity * dish.price > 300, "basket quantity should exceed the saved preference for warning coverage");
  const added = await json("/api/cart/items", token, { method: "POST", body: JSON.stringify({ dish_id: dish.dish_id, quantity }) });
  assert.equal(added.response.status, 200);
  assert.equal(added.body.over_budget, true);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const browserErrors = [];
  const expectedMockResponseLogs = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", msg => {
    if (msg.type() !== "error") return;
    if (/status of 409 \(Conflict\)|status of 503 \(Service Unavailable\)/.test(msg.text())) expectedMockResponseLogs.push(msg.text());
    else browserErrors.push(msg.text());
  });
  try {
    await page.addInitScript(value => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("genie-token", value);
    }, token);
    await page.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#profile-location-summary")?.textContent.includes("Hyderabad"));
    await page.locator("#refresh-cart").click();
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent !== "0");
    assert.match(await page.locator("#basket-preferred-budget").innerText(), /Saved preferred budget · ₹300/);
    assert.match(await page.locator("#basket-budget-warnings").innerText(), /above your saved preferred budget of ₹300/);
    assert.equal(await page.locator("#status").innerText(), "Sign in to get recommendations matched to your preferences.", "cart warning must not replace discovery status");

    await page.route("**/api/orders/preview", route => route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ code: "ORDER_BUDGET_LIMIT", error: "The cart total exceeds the conversation's ₹350 order limit. Remove items or explicitly change the limit before previewing or placing the order." }),
    }));
    await page.locator("#preview-btn").click();
    await page.locator("#basket-budget-warnings").getByText(/conversation’s order limit of ₹350/).waitFor();
    assert.equal(await page.locator("#status").innerText(), "Sign in to get recommendations matched to your preferences.", "checkout budget warning belongs in Basket");

    async function assertPlacement(viewport) {
      await page.setViewportSize(viewport);
      const layout = await page.evaluate(() => {
        const total = document.querySelector(".cart-total").getBoundingClientRect();
        const notice = document.querySelector("#basket-budget-notice").getBoundingClientRect();
        const button = document.querySelector("#preview-btn").getBoundingClientRect();
        return {
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          belowTotal: notice.top >= total.bottom,
          aboveReview: notice.bottom <= button.top,
          warningText: document.querySelector("#basket-budget-notice").innerText,
        };
      });
      assert.equal(layout.documentWidth, layout.viewportWidth, `${viewport.width}px must not overflow horizontally`);
      assert.equal(layout.belowTotal, true, `${viewport.width}px notice should follow Total`);
      assert.equal(layout.aboveReview, true, `${viewport.width}px notice should precede Review order`);
      assert.match(layout.warningText, /Saved preferred budget · ₹300/);
      assert.match(layout.warningText, /conversation’s order limit of ₹350/);
      if (viewport.width < 600) await page.locator(".cart-panel").scrollIntoViewIfNeeded();
      layout.screenshot = path.join(screenshotDir, `${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: layout.screenshot, animations: "disabled" });
      return layout;
    }
    const desktop = await assertPlacement({ width: 1440, height: 900 });
    const mobile = await assertPlacement({ width: 390, height: 844 });

    const updatedProfile = await json("/api/profile", token, { method: "PATCH", body: JSON.stringify({ budget: 1000 }) });
    assert.equal(updatedProfile.response.status, 200);
    await page.locator("#refresh-cart").click();
    await page.waitForFunction(() => document.querySelector("#basket-preferred-budget")?.textContent.includes("₹1,000"));
    assert.doesNotMatch(await page.locator("#basket-budget-warnings").innerText(), /saved preferred budget/);
    assert.match(await page.locator("#basket-budget-warnings").innerText(), /conversation’s order limit of ₹350/, "the conversation limit remains separate from the saved preference");

    const cleared = await json(`/api/cart/items/${dish.dish_id}`, token, { method: "DELETE" });
    assert.equal(cleared.response.status, 200);
    await page.locator("#refresh-cart").click();
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "0");
    assert.equal(await page.locator("#basket-budget-warnings").innerText(), "", "resolved conversation limit warning should disappear when the cart is under the limit");
    assert.match(await page.locator("#basket-preferred-budget").innerText(), /₹1,000/, "saved preference remains visible after the warning clears");

    await page.route("**/api/search", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Discovery test error" }) }));
    await page.locator("#query").fill("chicken");
    await page.locator("#search-btn").click();
    await page.locator("#status").getByText("Discovery test error").waitFor();
    assert.equal(await page.locator("#basket-budget-warnings").innerText(), "", "discovery errors remain in the discovery section");
    assert.deepEqual(browserErrors, [], `browser should have no errors: ${JSON.stringify(browserErrors)}`);
    assert.equal(expectedMockResponseLogs.length, 2, "the only console errors should be the two intentionally mocked API errors");
    console.log(JSON.stringify({ status: "passed", mode: `authenticated synthetic browser and live ${new URL(base).host} cart/profile APIs; mocked checkout/search errors; no Gemini`, desktop, mobile, saved_budget_warning: true, conversation_limit_warning: true, warning_clears_after_cart_change: true, warning_updates_after_saved_preference_change: true, discovery_error_scoped_to_discovery: true, browser_errors: browserErrors.length, expected_mock_response_logs: expectedMockResponseLogs.length }));
  } finally {
    await browser.close();
    await json(`/api/cart/items/${dish.dish_id}`, token, { method: "DELETE" }).catch(() => {});
  }
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
