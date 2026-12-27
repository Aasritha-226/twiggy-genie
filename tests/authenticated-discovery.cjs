const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", {
  paths: [path.resolve(__dirname, "..", "backend")],
}));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";
const browserIssues = [];

async function evaluationToken(profile) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json();
  assert.equal(response.status, 200, "synthetic account endpoint must issue an authenticated browser token");
  assert.equal(typeof result.token, "string");
  return result.token;
}

async function openAuthenticatedPage(browser, profile) {
  const token = await evaluationToken(profile);
  const page = await browser.newPage();
  page.on("pageerror", error => browserIssues.push({ type: "pageerror", message: error.message }));
  page.on("console", message => {
    if (message.type() === "error") browserIssues.push({ type: "console", message: message.text() });
  });
  page.on("requestfailed", request => browserIssues.push({ type: "requestfailed", url: request.url(), error: request.failure()?.errorText }));
  page.on("response", response => {
    if (response.status() >= 400) browserIssues.push({ type: "http", status: response.status(), url: response.url() });
  });
  await page.addInitScript((value) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("genie-token", value);
  }, token);
  await page.goto(`${base}/app/?view=genie`);
  await page.waitForFunction(
    (city) => document.querySelector("#city-label")?.textContent.includes(city),
    profile.city,
    { timeout: 20_000 },
  );
  return page;
}

async function searchThroughUI(page, { query, submit = "button", shortcut }) {
  if (query !== undefined) await page.locator("#query").fill(query);
  const responsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/search" && response.request().method() === "POST",
    { timeout: 15_000 },
  );
  if (shortcut) {
    await page.getByRole("button", { name: shortcut, exact: true }).click();
  } else if (submit === "enter") {
    await page.locator("#query").press("Enter");
  } else {
    await page.locator("#search-btn").click();
  }
  const response = await responsePromise;
  const body = await response.json();
  await page.waitForFunction(
    () => !document.querySelector("#status")?.textContent.includes("Finding dishes"),
    null,
    { timeout: 10_000 },
  );
  const visibleCards = await page.locator(".food-card .food-detail strong").allTextContents();
  return {
    status: response.status(),
    request: response.request().postDataJSON(),
    body,
    visibleCards: visibleCards.map((name) => name.trim()),
    statusText: (await page.locator("#status").innerText()).trim(),
  };
}

function assertSafeCards(result, profile, label) {
  assert.equal(result.status, 200, `${label} must return HTTP 200`);
  assert.ok(result.body.results.length > 0, `${label} should find seeded catalog dishes`);
  assert.equal(result.visibleCards.length, result.body.results.length, `${label} response must render every returned dish card`);
  assert.deepEqual(result.visibleCards, result.body.results.map((dish) => dish.dish_name), `${label} visible cards must match the actual response`);
  for (const dish of result.body.results) {
    if (profile.diet === "veg") assert.equal(dish.veg_type, "veg", `${label} must preserve the saved vegetarian restriction`);
    assert.equal(dish.allergens.some((allergen) => allergen.toLowerCase().includes("peanut")), false, `${label} must preserve the saved peanut allergy`);
    assert.ok(dish.price <= profile.budget, `${label} must preserve the saved budget`);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const profile = { diet: "veg", allergens: ["peanut"], city: "Hyderabad", budget: 500 };
  try {
    const page = await openAuthenticatedPage(browser, profile);
    const variants = [
      ["idly", "idli"],
      ["idli", "idli"],
      ["IDLY", "idli"],
      ["biriyani", "biryani"],
      ["biryani", "biryani"],
      ["dosai", "dosa"],
      ["dosa", "dosa"],
      ["panneer", "paneer"],
      ["paneer", "paneer"],
      ["pane", "paneer"],
      ["Biryani", "Biryani"],
    ];
    const searches = [];
    for (let index = 0; index < variants.length; index += 1) {
      const [query, expected] = variants[index];
      const result = await searchThroughUI(page, { query, submit: index % 2 ? "enter" : "button" });
      assertSafeCards(result, profile, `Find food query ${query}`);
      assert.ok(result.visibleCards.some((name) => name.toLowerCase().includes(expected.toLowerCase())), `${query} should visibly match a catalog dish containing ${expected}`);
      if (query === "idly") assert.deepEqual(result.request, { query: "idly", limit: 8 }, "Find food click must send only schema fields and must not spread its MouseEvent");
      searches.push({ query, visibleCards: result.visibleCards.length, firstCard: result.visibleCards[0] });
    }
    const noMatch = await searchThroughUI(page, { query: "lobster", submit: "enter" });
    assert.equal(noMatch.status, 200);
    assert.equal(noMatch.visibleCards.length, 0, "a completed no-result search must clear prior dish cards instead of leaving stale results visible");
    assert.match(noMatch.statusText, /Hyderabad/i);
    assert.match(noMatch.statusText, /saved/i);

    const shortcutExpectations = [
      ["Popular veg", (dish) => dish.veg_type === "veg"],
      ["Something spicy", (dish) => dish.spice_level >= 3],
      ["Under ₹300", (dish) => dish.price <= 300],
      ["Fast delivery", (dish) => dish.eta_minutes <= 30],
    ];
    const shortcuts = [];
    for (const [shortcut, withinLimit] of shortcutExpectations) {
      const result = await searchThroughUI(page, { shortcut });
      assertSafeCards(result, profile, shortcut);
      assert.ok(result.body.results.every(withinLimit), `${shortcut} must retain its structured filter`);
      shortcuts.push({ shortcut, visibleCards: result.visibleCards.length, firstCard: result.visibleCards[0] });
    }

    const restrictiveProfile = { diet: "veg", allergens: ["peanut"], city: "Hyderabad", budget: 1 };
    const restrictivePage = await openAuthenticatedPage(browser, restrictiveProfile);
    const empty = await searchThroughUI(restrictivePage, { query: "idly", submit: "button" });
    assert.equal(empty.status, 200);
    assert.equal(empty.visibleCards.length, 0, "a real budget restriction should not be bypassed to create a result");
    assert.match(empty.statusText, /Hyderabad/i);
    assert.match(empty.statusText, /budget/i);
    assert.match(empty.statusText, /stayed in place/i);
    assert.deepEqual(browserIssues, [], `public Find food browser should have no console, page or network errors: ${JSON.stringify(browserIssues)}`);

    console.log(JSON.stringify({
      status: "passed",
      base,
      authenticated_synthetic_accounts: 2,
      spelling_and_cuisine_searches: searches,
      shortcuts,
      restricted_empty_state: empty.statusText,
      browser_issues: browserIssues.length,
      chat_or_gemini_calls: 0,
    }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
