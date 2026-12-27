const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const screenshotDir = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), "twiggy-landing-after");
const frontendRoot = path.resolve(__dirname, "..", "frontend");
let staticServer;
let base;
const viewports = [
  { width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1366, height: 768 },
  { width: 1280, height: 720 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 360, height: 640 },
];

function cart() {
  return { cart_id: "cart-1", version: 1, items: [{ dish_id: "D0184", dish_name: "Idli Sambar", quantity: 1, unit_price: 184, line_total: 184 }], item_count: 1, subtotal: 184, delivery_fee: 0, total_amount: 184, budget: 500, over_budget: false, requires_extra_confirmation: false };
}

(async () => {
  fs.mkdirSync(screenshotDir, { recursive: true });
  if (process.env.TEST_BASE_URL) base = process.env.TEST_BASE_URL.replace(/\/$/, "");
  else {
    staticServer = http.createServer((request, response) => {
      const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
      const relative = pathname === "/app" || pathname === "/app/" ? "index.html" : pathname.replace(/^\/app\//, "");
      const target = path.resolve(frontendRoot, relative);
      if (!pathname.startsWith("/app") || path.relative(frontendRoot, target).startsWith("..")) { response.writeHead(404).end(); return; }
      const contentType = target.endsWith(".html") ? "text/html; charset=utf-8" : target.endsWith(".css") ? "text/css; charset=utf-8" : target.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/octet-stream";
      fs.readFile(target, (error, body) => {
        if (error) { response.writeHead(404).end(); return; }
        response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" }).end(body);
      });
    });
    await new Promise(resolve => staticServer.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${staticServer.address().port}`;
  }
  const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
  const page = await browser.newPage({ viewport: viewports[0] });
  const errors = [];
  const apiCalls = [];
  let profile = { id: "landing-user", full_name: "Landing Test", city: null, lat: null, lng: null, delivery_address: null, diet: "veg", allergens: [], budget: 500 };
  let basket = cart();
  page.on("pageerror", error => errors.push({ type: "pageerror", message: error.message }));
  page.on("console", message => { if (message.type() === "error") errors.push({ type: "console", message: message.text() }); });
  page.on("requestfailed", request => errors.push({ type: "requestfailed", url: request.url(), error: request.failure()?.errorText }));
  page.on("response", response => { if (response.status() >= 400) errors.push({ type: "http", status: response.status(), url: response.url() }); });
  await page.addInitScript(() => localStorage.setItem("genie-active-order:landing-user", "ORDER-LANDING-1"));
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    apiCalls.push(`${request.method()} ${url.pathname}`);
    const json = (status, data) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    if (url.pathname === "/api/health") return json(200, { status: "healthy", database: "connected", restaurants: 120, dishes: 3000 });
    if (url.pathname === "/api/auth/signup" || url.pathname === "/api/auth/login") return json(200, { token: "landing-synthetic-token", user: { id: profile.id } });
    if (url.pathname === "/api/profile" && request.method() === "GET") return json(200, profile);
    if (url.pathname === "/api/profile" && request.method() === "PATCH") {
      profile = { ...profile, ...request.postDataJSON() };
      return json(200, { message: "Profile updated successfully", profile });
    }
    if (url.pathname === "/api/cart" && request.method() === "GET") return json(200, basket);
    if (url.pathname === "/api/orders" && request.method() === "GET") return json(200, { orders: [] });
    if (url.pathname === "/api/search" && request.method() === "POST") return json(200, { count: 1, applied_filters: { city: profile.city }, results: [{ dish_id: "D0184", dish_name: "Idli Sambar", restaurant_name: "Test Cafe", cuisine: "South Indian", price: 184, eta_minutes: 24, restaurant_rating: 4.5, veg_type: "veg", allergens: [], jain_friendly: false }] });
    if (url.pathname === "/api/cart/items" && request.method() === "POST") {
      basket = { ...basket, item_count: 2, subtotal: 368, total_amount: 368, items: [{ dish_id: "D0184", dish_name: "Idli Sambar", quantity: 2, unit_price: 184, line_total: 368 }] };
      return json(200, basket);
    }
    if (url.pathname === "/api/orders/preview" && request.method() === "POST") return json(200, { confirmation_id: "00000000-0000-4000-8000-000000000001", expires_at: new Date(Date.now() + 300000).toISOString(), restaurant: { name: "Test Cafe", city: "Hyderabad" }, items: [{ dish_name: "Idli Sambar", quantity: 2, line_total: 368, allergens: [] }], item_count: 2, subtotal: 368, delivery_fee: 0, total_amount: 368, delivery_address: "12 Olive Road, Banjara Hills, Hyderabad", estimated_delivery_minutes: 24, requires_extra_confirmation: false });
    if (url.pathname === "/api/orders/ORDER-LANDING-1/track") return json(200, { order_id: "ORDER-LANDING-1", status: "PREPARING", message: "The kitchen is preparing your simulated order.", estimated_delivery_minutes: 22, remaining_simulation_seconds: 41, can_cancel: true });
    return json(404, { error: `Unexpected API request: ${request.method()} ${url.pathname}` });
  });

  try {
    await page.goto(`${base}/app/`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForFunction(() => document.querySelector("#landing-dish-count")?.textContent === "3,000");
    assert.equal(await page.locator("#landing-page").isVisible(), true, "unauthenticated visitors see the landing page first");
    assert.equal(await page.locator("#genie-workspace").isVisible(), false, "workspace is initially hidden from unauthenticated visitors");
    assert.equal(await page.locator("#landing-restaurant-count").innerText(), "120");
    assert.equal(await page.locator("#landing-continue").isVisible(), false);
    for (const name of ["Home", "How it works", "Features"]) assert.equal(await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name, exact: true }).count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("landing-skip")), true, "keyboard users reach the landing skip link first");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "How it works" }).click();
    assert.equal(new URL(page.url()).hash, "#how-it-works", "How it works navigation uses the in-page section");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Features" }).click();
    assert.equal(new URL(page.url()).hash, "#landing-features", "Features navigation uses the in-page section");
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.ok(await page.locator(".landing-copy").evaluate(element => Number.parseFloat(getComputedStyle(element).animationDuration) <= 0.001), "entrance motion respects reduced-motion preference");

    const screenshots = [];
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(40);
      const layout = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1, clipped: [...document.querySelectorAll("#landing-page button, #landing-page a")].filter(el => { const rect = el.getBoundingClientRect(); return rect.width && (rect.left < -1 || rect.right > innerWidth + 1); }).map(el => el.id || el.textContent.trim().slice(0, 35)) }));
      assert.equal(layout.overflow, false, `${viewport.width}px landing has no horizontal overflow: ${JSON.stringify(layout)}`);
      assert.deepEqual(layout.clipped, [], `${viewport.width}px landing controls are not clipped`);
      const file = path.join(screenshotDir, `${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
      screenshots.push(file);
    }

    await page.getByRole("button", { name: /Get started/ }).first().click();
    await page.locator("#auth-dialog").waitFor({ state: "visible" });
    assert.equal(await page.locator("#auth-title").innerText(), "Create your account");
    await page.locator("#auth-close").click();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    assert.equal(await page.locator("#auth-title").innerText(), "Sign in");
    await page.locator("#auth-mode").click();
    assert.equal(await page.locator("#auth-title").innerText(), "Create your account");
    await page.locator("#auth-name").fill("Landing Test");
    await page.locator("#auth-email").fill("landing-test@example.invalid");
    await page.locator("#auth-password").fill("synthetic-password-123");
    await page.locator("#auth-submit").click();
    await page.locator("#onboarding-dialog").waitFor({ state: "visible" });
    await page.locator("#onboarding-city").selectOption("Hyderabad");
    await page.locator("#onboarding-area").fill("Banjara Hills");
    await page.locator("#onboarding-house").fill("12 Olive Road");
    await page.locator("#save-location").click();
    await page.locator("#onboarding-preferences-step").waitFor({ state: "visible" });
    await page.locator("#onboarding-diet").selectOption("veg");
    await page.locator("#onboarding-allergens").fill("peanut");
    await page.locator("#onboarding-budget").fill("500");
    await page.locator("#save-preferences-continue").click();
    await page.locator("#genie-workspace").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "1");
    await page.locator(".order-tracking").waitFor({ state: "visible" });
    assert.equal(await page.evaluate(() => localStorage.getItem("genie-token")), "landing-synthetic-token");
    assert.equal(await page.locator("#profile-budget").inputValue(), "500");
    assert.equal(await page.locator("#profile-allergens").inputValue(), "peanut");

    await page.locator("#query").fill("idli");
    await page.locator("#search-btn").click();
    await page.getByRole("article").filter({ hasText: "Idli Sambar" }).getByRole("button", { name: "+ Add" }).click();
    assert.equal(await page.locator("#cart-count").innerText(), "2", "existing dish-add and basket update remain functional");
    await page.locator("#preview-btn").click();
    await page.locator("#approve").waitFor({ state: "visible" });
    assert.match(await page.locator("#preview").innerText(), /Test Cafe[\s\S]*₹368[\s\S]*Review and approve/);

    await page.locator("#workspace-home").click();
    assert.equal(await page.locator("#landing-page").isVisible(), true);
    assert.equal(await page.locator("#landing-continue").isVisible(), true);
    assert.equal(await page.evaluate(() => localStorage.getItem("genie-token")), "landing-synthetic-token", "home navigation preserves the session");
    assert.equal(await page.evaluate(() => localStorage.getItem("genie-active-order:landing-user")), "ORDER-LANDING-1", "home navigation preserves the active tracking key");
    await page.locator("#landing-continue").click();
    assert.equal(await page.locator("#genie-workspace").isVisible(), true);
    assert.equal(await page.locator("#cart-count").innerText(), "2", "home/Genie navigation preserves the rendered basket");
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("#landing-page").isVisible(), true, "returning authenticated user receives the homepage with a Continue action");
    assert.equal(await page.locator("#landing-continue").isVisible(), true);
    assert.equal(await page.locator("#auth-dialog").isVisible(), false, "returning user is not forced to sign in");
    await page.locator("#landing-continue").click();
    await page.locator(".order-tracking[data-order-id='ORDER-LANDING-1']").waitFor({ state: "visible" });
    assert.equal(await page.locator("#cart-count").innerText(), "2", "returning session restores the basket");
    await page.locator("#auth-toggle").click();
    assert.equal(await page.locator("#landing-page").isVisible(), true, "sign out returns to the landing page");
    assert.equal(await page.locator("#landing-sign-in").isVisible(), true);

    await page.locator("#landing-sign-in").click();
    await page.locator("#auth-email").fill("landing-test@example.invalid");
    await page.locator("#auth-password").fill("synthetic-password-123");
    await page.locator("#auth-submit").click();
    await page.locator("#genie-workspace").waitFor({ state: "visible" });
    assert.ok(apiCalls.includes("POST /api/auth/signup") && apiCalls.includes("POST /api/auth/login"));
    assert.deepEqual(errors, [], `no browser errors: ${JSON.stringify(errors)}`);
    console.log(JSON.stringify({ status: "passed", mode: "mocked auth/profile/search/cart/preview/tracking; no Gemini", unauthenticated_landing: true, signup_and_profile_setup: true, login: true, catalog_search_and_add: true, order_preview: true, authenticated_home_continue: true, session_preserved: true, cart_preserved: true, tracking_restored: true, screenshots, browser_errors: errors.length }));
  } finally {
    await browser.close();
    if (staticServer) await new Promise(resolve => staticServer.close(resolve));
  }
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
