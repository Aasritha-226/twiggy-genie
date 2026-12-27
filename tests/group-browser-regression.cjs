const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(require.resolve("playwright", { paths: [path.resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:5000";

async function evaluationToken(profile) {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json();
  assert.equal(response.status, 200, "isolated synthetic account must be created");
  assert.equal(typeof result.token, "string");
  return result.token;
}

async function openAuthenticatedPage(browser, token) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(value => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("genie-token", value);
  }, token);
  await page.goto(`${base}/app/?view=genie`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#city-label")?.textContent.includes("Hyderabad"));
  return { page, errors };
}

(async () => {
  const ownerToken = await evaluationToken({ diet: "veg", allergens: [], city: "Hyderabad", budget: 1000 });
  const contributorToken = await evaluationToken({ diet: "veg", allergens: ["peanut"], city: "Hyderabad", budget: 1000 });
  const browser = await chromium.launch({ headless: true });
  const issues = [];
  try {
    const owner = await openAuthenticatedPage(browser, ownerToken);
    const contributor = await openAuthenticatedPage(browser, contributorToken);
    issues.push(...owner.errors, ...contributor.errors);

    await owner.page.locator("#group-create").click();
    await owner.page.locator("#group-state strong").filter({ hasText: /^Owner · 1 people$/ }).waitFor();
    const inviteCode = await owner.page.locator("#group-state b").innerText();
    await owner.page.locator("#query").fill("idli");
    await owner.page.locator("#search-btn").click();
    await owner.page.locator(".food-card").first().waitFor();
    await owner.page.locator(".food-card [data-group-add]").first().click();
    await owner.page.locator("#group-cart .group-item").first().waitFor();

    await contributor.page.locator("#group-code").fill(inviteCode);
    await contributor.page.locator("#group-join").click();
    await contributor.page.locator("#group-state strong").filter({ hasText: /^Participant · 2 people$/ }).waitFor();
    await contributor.page.locator("#query").fill("idli");
    await contributor.page.locator("#search-btn").click();
    await contributor.page.locator(".food-card").first().waitFor();
    await contributor.page.locator(".food-card [data-group-add]").first().click();
    await contributor.page.locator("#group-cart .group-item small").filter({ hasText: "2 contributors" }).waitFor();
    assert.match(await contributor.page.locator("#group-cart").innerText(), /shares 1 \+ 1/);
    assert.deepEqual(issues, [], "group browser pages must not produce JavaScript errors");
    console.log(JSON.stringify({ status: "passed", mode: "authenticated browser; two isolated evaluation accounts; live group/search APIs; no Gemini", owner_created: true, contributor_joined: true, visible_shared_dish: await contributor.page.locator("#group-cart .group-item").first().innerText(), contributor_attribution: "2 contributors · shares 1 + 1", browser_errors: issues.length }));
    await owner.page.close();
    await contributor.page.close();
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
