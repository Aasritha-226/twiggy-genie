const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://localhost:5000";

function emptyProfile(overrides = {}) {
  return {
    id: "onboarding-test-user",
    full_name: "Browser Test",
    city: null,
    lat: null,
    lng: null,
    delivery_address: null,
    diet: "nonveg",
    allergens: [],
    budget: 500,
    ...overrides,
  };
}

async function mockApi(page, startingProfile, startingCart = { items: [], item_count: 0, total_amount: 0 }) {
  let profile = structuredClone(startingProfile);
  const cart = structuredClone(startingCart);
  const calls = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ path: url.pathname, method: request.method() });
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/auth/signup" || url.pathname === "/api/auth/login") {
      return json(200, { token: "mock-onboarding-token", user: { id: profile.id } });
    }
    if (url.pathname === "/api/profile" && request.method() === "GET") return json(200, profile);
    if (url.pathname === "/api/profile" && request.method() === "PATCH") {
      const updates = request.postDataJSON();
      profile = { ...profile, ...updates };
      return json(200, { message: "Profile updated successfully", profile });
    }
    if (url.pathname === "/api/search" && request.method() === "POST") return json(200, { count: 0, results: [] });
    if (url.pathname === "/api/cart" && request.method() === "GET") return json(200, cart);
    return json(404, { error: "Unexpected test API request", code: "UNEXPECTED_TEST_REQUEST" });
  });
  return { calls, getProfile: () => profile };
}

async function setAuthState(page, token = null) {
  await page.addInitScript(value => {
    localStorage.clear();
    sessionStorage.clear();
    if (value) localStorage.setItem("genie-token", value);
  }, token);
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
  let stage = "launch";
  try {
    const context = await browser.newContext();

    stage = "signup onboarding, authentication close, and denied-location fallback";
    const signupPage = await context.newPage();
    const signupMock = await mockApi(signupPage, emptyProfile());
    await setAuthState(signupPage);
    await signupPage.addInitScript(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition(_success, failure) { setTimeout(() => failure({ code: 1 }), 0); } },
      });
    });
    await signupPage.goto(`${base}/app/?view=genie`);
    assert.equal(await signupPage.locator("#preview-btn").isDisabled(), true, "an empty basket keeps order review disabled");
    await signupPage.getByRole("button", { name: "Sign in", exact: true }).click();
    await signupPage.getByRole("button", { name: "Close sign in dialog", exact: true }).click();
    await signupPage.locator("#auth-dialog").waitFor({ state: "hidden" });
    await signupPage.getByRole("button", { name: "Sign in", exact: true }).click();
    await signupPage.getByRole("button", { name: "New here? Create an account", exact: true }).click();
    await signupPage.locator("#auth-name").fill("Browser Test");
    await signupPage.locator("#auth-email").fill("onboarding@example.invalid");
    await signupPage.locator("#auth-password").fill("not-a-real-password-123");
    await signupPage.locator("#auth-submit").click();
    await signupPage.locator("#onboarding-dialog").waitFor({ state: "visible" });
    assert.deepEqual(await signupPage.locator(".onboarding-progress li").allTextContents(), ["Account", "Location", "Preferences", "Genie"]);
    assert.equal(await signupPage.locator("#onboarding-city").evaluate(node => node === document.activeElement), true, "location dialog should focus the city field");
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 360, height: 640 }]) {
      await signupPage.setViewportSize(viewport);
      const bounds = await signupPage.locator("#onboarding-dialog").evaluate(dialog => {
        const rect = dialog.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: window.innerWidth, height: window.innerHeight, scrollable: dialog.scrollHeight > dialog.clientHeight };
      });
      assert.ok(bounds.left >= 0 && bounds.right <= bounds.width, `modal must fit viewport ${viewport.width}x${viewport.height}`);
      assert.ok(bounds.top >= 0 && bounds.bottom <= bounds.height, `modal must fit viewport ${viewport.width}x${viewport.height}`);
      assert.equal(await signupPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `modal must not cause horizontal overflow at ${viewport.width}px`);
      if (viewport.height <= 720) assert.equal(bounds.scrollable, true, `modal must scroll internally at ${viewport.width}x${viewport.height}`);
      await signupPage.locator("#save-city-browse").scrollIntoViewIfNeeded();
      const browseButtonVisible = await signupPage.locator("#save-city-browse").evaluate(button => {
        const dialog = document.querySelector("#onboarding-dialog").getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return rect.top >= dialog.top && rect.bottom <= dialog.bottom && rect.left >= dialog.left && rect.right <= dialog.right;
      });
      assert.equal(browseButtonVisible, true, `city browsing button must be reachable inside the modal at ${viewport.width}x${viewport.height}`);
    }
    await signupPage.setViewportSize({ width: 1280, height: 720 });
    if (process.env.ONBOARDING_SCREENSHOT_PATH) {
      await signupPage.screenshot({ path: process.env.ONBOARDING_SCREENSHOT_PATH, fullPage: false, animations: "disabled" });
    }
    assert.equal(await signupPage.locator("#onboarding-location-step").isVisible(), true);
    await signupPage.locator("#use-current-location").click();
    await signupPage.getByText("Location permission was denied.", { exact: false }).waitFor();
    await signupPage.locator("#onboarding-city").selectOption("Pune");
    await signupPage.locator("#onboarding-area").fill("Koregaon Park");
    await signupPage.locator("#onboarding-house").fill("Flat 4, Lane 6");
    await signupPage.locator("#onboarding-landmark").fill("Near the garden");
    await signupPage.locator("#save-location").click();
    await signupPage.locator("#onboarding-preferences-step").waitFor({ state: "visible" });
    assert.equal(signupMock.getProfile().lat, 18.5204);
    assert.match(signupMock.getProfile().delivery_address, /Flat 4, Lane 6, Koregaon Park, near Near the garden, Pune/);
    await signupPage.locator("#onboarding-diet").selectOption("jain");
    await signupPage.locator("#onboarding-allergens").fill("peanut, dairy");
    await signupPage.locator("#onboarding-budget").fill("850");
    await signupPage.locator("#save-preferences-continue").click();
    await signupPage.locator("#onboarding-dialog").waitFor({ state: "hidden" });
    assert.equal(signupMock.getProfile().diet, "jain");
    assert.deepEqual(signupMock.getProfile().allergens, ["peanut", "dairy"]);
    assert.equal(signupMock.getProfile().budget, 850);
    assert.match(await signupPage.locator("#city-label").innerText(), /Pune.*Koregaon Park/);

    stage = "returning-customer persistence and location change with browser coordinates";
    const returningPage = await context.newPage();
    const returningMock = await mockApi(returningPage, emptyProfile({
      city: "Bengaluru", lat: 12.9716, lng: 77.5946,
      delivery_address: "Old House, Jayanagar, Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1200,
    }));
    await setAuthState(returningPage, "mock-returning-token");
    await returningPage.addInitScript(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition(success) { setTimeout(() => success({ coords: { latitude: 12.9352, longitude: 77.6245 } }), 0); } },
      });
    });
    await returningPage.goto(`${base}/app/?view=genie`);
    await returningPage.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Old House"));
    assert.equal(await returningPage.locator("#onboarding-dialog").isVisible(), false);
    assert.equal(await returningPage.locator("#profile-diet").inputValue(), "veg");
    assert.equal(await returningPage.locator("#profile-allergens").inputValue(), "peanut");
    assert.equal(await returningPage.locator("#profile-budget").inputValue(), "1200");
    await returningPage.getByRole("button", { name: "Change", exact: true }).click();
    await returningPage.locator("#use-current-location").click();
    await returningPage.getByText("Current location received.", { exact: false }).waitFor();
    await returningPage.locator("#onboarding-area").fill("Indiranagar");
    await returningPage.locator("#onboarding-house").fill("12 100 Feet Road");
    await returningPage.locator("#save-location").click();
    await returningPage.locator("#onboarding-dialog").waitFor({ state: "hidden" });
    assert.equal(returningMock.getProfile().lat, 12.9352);
    assert.equal(returningMock.getProfile().lng, 77.6245);
    assert.match(returningMock.getProfile().delivery_address, /12 100 Feet Road, Indiranagar, Bengaluru/);

    stage = "city-only browsing and delivery-address checkout guard";
    const cityPage = await context.newPage();
    const cityMock = await mockApi(cityPage, emptyProfile({ city: "Mumbai", lat: 19.076, lng: 72.8777 }), { items: [{ dish_id: "D-test", dish_name: "Mock dosa", quantity: 1, unit_price: 120, line_total: 120 }], item_count: 1, total_amount: 120 });
    await setAuthState(cityPage, "mock-city-only-token");
    await cityPage.goto(`${base}/app/?view=genie`);
    await cityPage.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Add address before checkout"));
    assert.equal(await cityPage.locator("#onboarding-dialog").isVisible(), false);
    assert.equal(await cityPage.locator("#preview-btn").isDisabled(), false, "a nonempty mocked basket enables order review");
    await cityPage.locator("#query").fill("vegetarian food");
    await cityPage.locator("#search-btn").click();
    await cityPage.waitForFunction(() => document.querySelector("#status")?.textContent.includes("No matching dishes"));
    assert.equal(cityMock.calls.some(call => call.path === "/api/search"), true);
    await cityPage.locator("#preview-btn").click();
    await cityPage.locator("#onboarding-dialog").waitFor({ state: "visible" });
    assert.equal(cityMock.calls.some(call => call.path === "/api/orders/preview"), false);

    stage = "missing-location dismissal and search/chat guard";
    const incompletePage = await context.newPage();
    const incompleteMock = await mockApi(incompletePage, emptyProfile());
    await setAuthState(incompletePage, "mock-incomplete-token");
    await incompletePage.goto(`${base}/app/?view=genie`);
    await incompletePage.locator("#onboarding-dialog").waitFor({ state: "visible" });
    await incompletePage.getByRole("button", { name: "Close setup", exact: true }).click();
    await incompletePage.locator("#onboarding-dialog").waitFor({ state: "hidden" });
    await incompletePage.locator("#query").fill("vegetarian food below 200");
    await incompletePage.locator("#search-btn").click();
    await incompletePage.locator("#onboarding-dialog").waitFor({ state: "visible" });
    await incompletePage.locator("#onboarding-close").click();
    await incompletePage.locator("#chat-input").fill("Order vegetarian food below 200");
    await incompletePage.locator("#chat-send").click();
    assert.equal(incompleteMock.calls.some(call => call.path === "/api/search" || call.path === "/api/chat"), false);

    stage = "actionable authentication rate-limit response";
    const ratePage = await context.newPage();
    await mockApi(ratePage, emptyProfile());
    let rateLimitRequestSeen = false;
    await ratePage.route("**/api/auth/login", route => {
      rateLimitRequestSeen = true;
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "60", "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Account access is temporarily rate-limited.", code: "AUTH_RATE_LIMITED" }),
      });
    });
    await setAuthState(ratePage);
    await ratePage.goto(`${base}/app/?view=genie`);
    await ratePage.getByRole("button", { name: "Sign in", exact: true }).click();
    await ratePage.locator("#auth-email").fill("onboarding@example.invalid");
    await ratePage.locator("#auth-password").fill("not-a-real-password-123");
    const loginResponse = ratePage.waitForResponse(response => response.url().endsWith("/api/auth/login"));
    await ratePage.locator("#auth-submit").click();
    const mockedRateResponse = await loginResponse;
    assert.equal(mockedRateResponse.status(), 429);
    assert.equal(mockedRateResponse.headers()["retry-after"], "60");
    await ratePage.waitForFunction(() => !!document.querySelector("#auth-message")?.textContent.trim(), undefined, { timeout: 5000 });
    const rateLimitMessage = (await ratePage.locator("#auth-message").innerText()).trim();
    assert.equal(rateLimitRequestSeen, true, "the login endpoint must receive the mocked 429 response");
    assert.equal(rateLimitMessage, "Too many account requests right now. Try again in about 1 minute(s). Please wait before trying again.", `unexpected rendered rate-limit message: ${JSON.stringify(rateLimitMessage)}`);

    console.log(JSON.stringify({
      status: "passed",
      scenarios: ["signup location and preferences", "auth modal dismissal", "denied geolocation fallback", "manual location persistence", "returning customer persistence", "location change saves browser coordinates", "city-only browsing and checkout address gate", "missing-location search/chat gate", "actionable authentication rate limit"],
      api: "mocked; no Gemini or database calls",
      rendered_rate_limit_message: rateLimitMessage,
    }));
    await context.close();
  } catch (error) {
    console.error(`[onboarding-workflow] failed during stage: ${stage}`);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
