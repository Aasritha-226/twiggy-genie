const { chromium } = require(require.resolve("playwright", { paths: [require("node:path").resolve(__dirname, "..", "backend")] }));

const base = process.env.TEST_BASE_URL || "http://localhost:5000";
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
if (!email || !password) throw new Error("Set E2E_EMAIL and E2E_PASSWORD to a dedicated test account; never use a customer account.");

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
  const page = await browser.newPage();
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  try {
    await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(`${base}/app/`);
    if (!(await page.locator("#chat-send").isDisabled()) || !(await page.locator("#profile-budget").isDisabled())) throw new Error("Protected controls should be disabled while signed out");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.locator("#auth-email").fill(email);
    await page.locator("#auth-password").fill(password);
    await page.locator("#auth-submit").click();
    await page.waitForFunction(() => !!localStorage.getItem("genie-token"));
    const savedProfile = await page.evaluate(async () => fetch("/api/profile", { headers: { Authorization: `Bearer ${localStorage.getItem("genie-token")}` } }).then(response => response.json()));
    await page.waitForFunction(diet => document.querySelector("#profile-diet")?.value === diet, savedProfile.diet);
    if ((await page.locator("#profile-allergens").inputValue()) !== (savedProfile.allergens || []).join(", ")) throw new Error("Saved allergy preferences did not load into the profile form");
    if ((await page.locator("#profile-budget").inputValue()) !== String(savedProfile.budget ?? "")) throw new Error("Saved budget preference did not load into the profile form");
    await page.locator("#voice-replies").click();
    if (await page.locator("#voice-replies").getAttribute("aria-pressed") !== "true") throw new Error("Voice reply setting did not toggle");
    await page.locator("#voice-replies").click();

    await page.locator("#query").fill("paneer");
    await page.locator("#search-btn").click();
    await page.locator(".food-card").first().waitFor();
    await page.locator(".food-card [data-add]").first().click();
    await page.getByText("Added to your basket.").waitFor();

    await page.locator("#group-create").click();
    await page.locator("#group-state").getByText("Owner").waitFor();
    await page.locator(".food-card [data-group-add]").first().click();
    await page.locator("#group-cart .group-item").first().waitFor();
    const authHeaders = await page.evaluate(() => ({ Authorization: `Bearer ${localStorage.getItem("genie-token")}`, "X-Genie-Conversation-Id": sessionStorage.getItem("genie-conversation-id") }));
    const ownerCart = await page.evaluate(headers => fetch("/api/cart", { headers }).then(response => response.json()), authHeaders);
    for (const item of ownerCart.items || []) {
      const removed = await page.evaluate(({ headers, dishId }) => fetch(`/api/cart/items/${dishId}`, { method: "DELETE", headers }).then(result => result.ok), { headers: authHeaders, dishId: item.dish_id });
      if (!removed) throw new Error("Could not empty the isolated owner's personal cart before group checkout");
    }
    await page.locator("#group-checkout").click();
    await page.locator("#preview").getByText("Order preview").waitFor();

    if (process.env.E2E_CHAT === "1") {
      await page.locator("#chat-input").fill("Find a vegetarian dinner, no peanuts");
      await page.locator("#chat-send").click();
      await page.locator(".genie-bubble").last().waitFor();
      await page.waitForFunction(() => document.querySelector(".genie-bubble:last-child")?.textContent?.length > 0, { timeout: 60_000 });
      await page.locator("#chat-input").fill("make the first one two");
      await page.locator("#chat-send").click();
      await page.waitForFunction(() => !document.querySelector("#chat-send")?.disabled, { timeout: 60_000 });
      if ((await page.locator(".chat-tool-row").count()) === 0) throw new Error("Streaming chat did not show MCP tool activity");
      if ((await page.locator(".user-bubble").count()) < 2) throw new Error("Chat did not render the user's multi-turn message bubbles");
    }

    if (process.env.E2E_ALLOW_ORDERS === "1") {
      const dialogs = [];
      page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
      await page.locator("#preview-btn").click();
      await page.locator("#approve").click();
      await page.getByRole("button", { name: "Track order" }).waitFor({ timeout: 20_000 });
      if (!dialogs.some(text => /approve this simulated order/i.test(text))) throw new Error("Normal order did not request explicit approval");
      await page.getByRole("button", { name: "Track order" }).click();
      await page.getByRole("button", { name: "Cancel order" }).click();
      await page.getByText("CANCELLED").waitFor();
      const highValue = await page.evaluate(async () => {
        const token = localStorage.getItem("genie-token");
        const conversation = sessionStorage.getItem("genie-conversation-id");
        const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Genie-Conversation-Id": conversation };
        const search = await fetch("/api/search", { method: "POST", headers, body: JSON.stringify({ limit: 100, sort_by: "price" }) }).then(response => response.json());
        const item = search.results.find(x => x.price >= 25);
        if (!item) throw new Error("No item is priced high enough for the high-value approval scenario");
        const quantity = Math.ceil(2001 / item.price);
        if (quantity > 99) throw new Error("No available item can reach the high-value threshold within cart quantity limits");
        const result = await fetch("/api/cart/items", { method: "POST", headers, body: JSON.stringify({ dish_id: item.dish_id, quantity }) });
        if (!result.ok) throw new Error("Could not prepare high-value browser test cart");
        return { total: quantity * item.price };
      });
      if (highValue.total <= 2000) throw new Error("High-value test cart did not exceed ₹2,000");
      await page.locator("#refresh-cart").click();
      await page.locator("#preview-btn").click();
      await page.locator("#approve").click();
      await page.getByRole("button", { name: "Track order" }).waitFor({ timeout: 20_000 });
      if (dialogs.filter(text => /approve|confirm/i.test(text)).length < 3) throw new Error("High-value order did not request a separate second approval");
      await page.getByRole("button", { name: "Cancel order" }).click();
      await page.getByText("CANCELLED").waitFor();
    }
    if (failures.length) throw new Error(`Browser errors: ${failures.join("; ")}`);
    console.log(JSON.stringify({ status: "passed", login: true, search: true, add_to_cart: true, group_order: true, streaming_chat: process.env.E2E_CHAT === "1", order_tracking_and_cancel: process.env.E2E_ALLOW_ORDERS === "1" }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
