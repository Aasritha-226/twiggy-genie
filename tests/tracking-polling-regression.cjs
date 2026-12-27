const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function syntheticAccount(allergens = []) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "nonveg", allergens, city: "Hyderabad", budget: 1500 }),
  });
  const result = await response.json();
  assert.equal(response.status, 200, "synthetic account token must be available");
  const profileResponse = await fetch(`${base}/api/profile`, { headers: { Authorization: `Bearer ${result.token}` } });
  const profile = await profileResponse.json();
  assert.equal(profileResponse.status, 200);
  return { token: result.token, profile };
}

async function placeThroughBrowser(page) {
  await page.locator("#query").fill("chicken");
  await page.locator("#search-btn").click();
  await page.locator(".food-card [data-add]").first().waitFor();
  await page.locator(".food-card [data-add]").first().click();
  await page.waitForFunction(() => document.querySelector("#cart-count")?.textContent === "1");
  await page.locator("#preview-btn").click();
  await page.locator("#approve").waitFor();
  await page.locator("#approve").click();
  await page.locator("#approval-submit").click();
  await page.waitForFunction(() => document.querySelector(".order-tracking[data-status='PLACED']"), null, { timeout: 20_000 });
  const tracking = page.locator(".order-tracking");
  return tracking.getAttribute("data-order-id");
}

(async () => {
  const owner = await syntheticAccount();
  const other = await syntheticAccount(["peanut"]);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const page = await context.newPage();
  const browserErrors = [];
  const trackEvents = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.pathname.includes("/api/orders/") && url.pathname.endsWith("/track")) {
      void response.json().then(body => trackEvents.push({ order_id: body.order_id, status: body.status, at: Date.now() })).catch(() => {});
    }
  });
  try {
    await page.addInitScript(token => {
      if (!sessionStorage.getItem("tracking-regression-initialized")) {
        localStorage.clear();
        sessionStorage.clear();
        sessionStorage.setItem("tracking-regression-initialized", "1");
      }
      localStorage.setItem("genie-token", token);
    }, owner.token);
    await page.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#profile-location-summary")?.textContent.includes("Hyderabad"));

    const firstOrderId = await placeThroughBrowser(page);
    assert.ok(firstOrderId);
    assert.match(await page.locator(".tracking-estimate").innerText(), /Estimated real-world delivery: about \d+ minutes/);
    assert.match(await page.locator(".tracking-demo").innerText(), /Demo delivery progresses in approximately 90 seconds/);
    const storageKey = `genie-active-order:${owner.profile.id}`;
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), firstOrderId, "active order ID must be scoped to the authenticated profile");
    const firstRemaining = await page.locator(".tracking-demo").innerText();

    // A second authenticated account in the same origin must not restore the first account's order.
    const otherPage = await context.newPage();
    let otherAccountTrackRequests = 0;
    otherPage.on("request", request => {
      if (new URL(request.url()).pathname === `/api/orders/${firstOrderId}/track`) otherAccountTrackRequests += 1;
    });
    otherPage.on("pageerror", error => browserErrors.push(error.message));
    await otherPage.addInitScript(token => localStorage.setItem("genie-token", token), other.token);
    await otherPage.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded" });
    await otherPage.waitForFunction(() => document.querySelector("#profile-location-summary")?.textContent.includes("Hyderabad"));
    assert.equal(await otherPage.locator(".order-tracking").count(), 0, "another account must not restore or display this order");
    assert.equal(otherAccountTrackRequests, 0, "other account must not request the owner’s tracking endpoint");
    await otherPage.close();

    // Sign out stops the active timer; signing back in restores the stored active order.
    await page.locator("#auth-toggle").click();
    const afterSignOut = trackEvents.filter(event => event.order_id === firstOrderId).length;
    await wait(5200);
    assert.equal(trackEvents.filter(event => event.order_id === firstOrderId).length, afterSignOut, "polling must stop after sign-out");
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), firstOrderId, "active order must remain saved after sign-out");
    await page.evaluate(token => localStorage.setItem("genie-token", token), owner.token);
    await page.reload({ waitUntil: "domcontentloaded" });
    try { await page.waitForFunction(() => document.querySelector(".order-tracking"), null, { timeout: 20_000 }); } catch (error) { console.log(JSON.stringify({ restore_debug: { token_present: await page.evaluate(() => !!localStorage.getItem("genie-token")), saved_order: await page.evaluate(key => localStorage.getItem(key), storageKey), profile: await page.locator("#profile-location-summary").innerText(), status: await page.locator("#chat-state").innerText(), preview: await page.locator("#preview").innerText(), track_events: trackEvents.filter(event => event.order_id === firstOrderId) } })); throw error; }
    assert.equal(await page.locator(".order-tracking").getAttribute("data-order-id"), firstOrderId, "refresh must restore the owner’s active order");
    const initialRemainingSeconds = Number(firstRemaining.match(/Demo time remaining: (\d+) seconds/)?.[1]);
    assert.ok(Number.isFinite(initialRemainingSeconds));
    await page.waitForFunction(initial => {
      const seconds = Number(document.querySelector(".tracking-demo")?.textContent.match(/Demo time remaining: (\d+) seconds/)?.[1]);
      return Number.isFinite(seconds) && seconds < initial;
    }, initialRemainingSeconds, { timeout: 12_000 });

    await page.waitForFunction(() => document.querySelector(".order-tracking[data-status='DELIVERED']"), null, { timeout: 115_000 });
    await wait(100);
    const timelineStatuses = [...new Set(trackEvents.filter(event => event.order_id === firstOrderId).map(event => event.status))];
    for (const status of ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
      assert.ok(timelineStatuses.includes(status), `auto-polling should observe ${status}; got ${timelineStatuses.join(",")}`);
    }
    assert.equal(await page.locator(".tracking-step.is-current").innerText(), "Delivered");
    assert.equal(await page.locator(".tracking-title .food-tag").innerText(), "DELIVERED");
    assert.equal(await page.locator(".tracking-demo").innerText(), "Demo delivery progresses in approximately 90 seconds. Demo time remaining: 0 seconds.");
    const deliveredRemainingText = await page.locator(".tracking-demo").innerText();
    assert.equal(await page.locator("#track-cancel").count(), 0, "delivered orders cannot be cancelled");
    assert.equal(await page.evaluate(() => document.body.classList.contains("has-active-tracking")), false, "terminal order should restore normal basket layout");
    const terminalCount = trackEvents.filter(event => event.order_id === firstOrderId).length;
    await wait(5200);
    assert.equal(trackEvents.filter(event => event.order_id === firstOrderId).length, terminalCount, "polling must stop after delivery");
    assert.equal(await page.evaluate(() => document.body.classList.contains("has-active-tracking")), false, "terminal order should restore normal basket layout");

    const cancelledOrderId = await placeThroughBrowser(page);
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#track-cancel").click();
    await page.waitForFunction(() => document.querySelector(".order-tracking[data-status='CANCELLED']"), null, { timeout: 10_000 });
    assert.equal(await page.locator(".tracking-title .food-tag").innerText(), "CANCELLED");
    const cancelledCount = trackEvents.filter(event => event.order_id === cancelledOrderId).length;
    await wait(5200);
    assert.equal(trackEvents.filter(event => event.order_id === cancelledOrderId).length, cancelledCount, "polling must stop after cancellation");
    assert.deepEqual(browserErrors, [], `browser must have no page or console errors: ${JSON.stringify(browserErrors)}`);
    console.log(JSON.stringify({ status: "passed", mode: "authenticated synthetic browser; live order and tracking APIs; no Gemini", first_order: { order_id: firstOrderId, statuses_seen: timelineStatuses, refresh_restored: true, countdown_updated: true, signout_stopped_polling: true, terminal_stopped_polling: true, remaining_text: deliveredRemainingText }, cancellation: { order_id: cancelledOrderId, stopped_polling: true }, session_isolation: true, browser_errors: browserErrors.length }));
  } finally {
    await context.close();
    await browser.close();
  }
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
