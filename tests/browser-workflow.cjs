const { chromium } = require(require.resolve("playwright", { paths: [require("node:path").resolve(__dirname, "..", "backend")] }));
const path = require("node:path");
const os = require("node:os");

const base = process.env.TEST_BASE_URL || "http://localhost:5000";
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
if (!email || !password) throw new Error("Set E2E_EMAIL and E2E_PASSWORD to a dedicated test account; never use a customer account.");

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
  const page = await browser.newPage();
  const failures = [];
  let workflowStage = "open application";
  page.on("pageerror", error => failures.push(error.message));
  try {
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      window.__genieSpoken = [];
      window.SpeechRecognition = class {
        start() {
          setTimeout(() => this.onresult?.({ results: [[{ transcript: "Find a vegetarian dinner, no peanuts" }]] }), 0);
          this.onend?.();
        }
      };
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window.speechSynthesis, "speak", { configurable: true, value: utterance => window.__genieSpoken.push(utterance.text) });
    });
    await page.goto(`${base}/app/?view=genie`);
    workflowStage = "navigation and skip-link accessibility";
    await page.getByRole("link", { name: "How it works", exact: true }).waitFor();
    const skipLink = page.getByRole("link", { name: "Skip to main content", exact: true });
    await page.keyboard.press("Tab");
    if (!(await skipLink.evaluate(node => node === document.activeElement))) throw new Error("Keyboard navigation did not reach the skip link first");
    workflowStage = "responsive layouts and signed-out controls";
    for (const width of [390, 768, 1365]) {
      await page.setViewportSize({ width, height: 900 });
      const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
      if (dimensions.content > dimensions.viewport + 1) throw new Error(`Responsive layout overflows at ${width}px (${dimensions.content}px content)`);
    }
    await page.setViewportSize({ width: 1365, height: 900 });
    if (!(await page.locator("#chat-send").isDisabled()) || !(await page.locator("#profile-budget").isDisabled())) throw new Error("Protected controls should be disabled while signed out");
    workflowStage = "sign-in and profile verification";
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#auth-email").fill(email);
    await page.locator("#auth-password").fill(password);
    await page.locator("#auth-submit").click();
    await page.waitForFunction(() => !!localStorage.getItem("genie-token"));
    const savedProfile = await page.evaluate(async () => fetch("/api/profile", { headers: { Authorization: `Bearer ${localStorage.getItem("genie-token")}` } }).then(response => response.json()));
    await page.waitForFunction(diet => document.querySelector("#profile-diet")?.value === diet, savedProfile.diet);
    if ((await page.locator("#profile-allergens").inputValue()) !== (savedProfile.allergens || []).join(", ")) throw new Error("Saved allergy preferences did not load into the profile form");
    if ((await page.locator("#profile-budget").inputValue()) !== String(savedProfile.budget ?? "")) throw new Error("Saved budget preference did not load into the profile form");
    await page.locator("#profile-budget").fill(String(savedProfile.budget || 500));
    await page.locator("#save-profile").click();
    await page.getByText("Preferences saved. Recommendations will respect them.", { exact: true }).waitFor();
    const persistedBudget = await page.evaluate(async () => fetch("/api/profile", { headers: { Authorization: `Bearer ${localStorage.getItem("genie-token")}` } }).then(response => response.json()).then(profile => profile.budget));
    if (persistedBudget !== Number(savedProfile.budget || 500)) throw new Error("Budget preference was not saved to the backend profile");
    await page.locator("#voice-replies").click();
    if (await page.locator("#voice-replies").getAttribute("aria-pressed") !== "true") throw new Error("Voice reply setting did not toggle");
    await page.locator("#voice-replies").click();

    if (process.env.E2E_BONUS === "1") {
      workflowStage = "mocked voice input and spoken reply";
      let spokenChatBody;
      let interceptedChatRequests = 0;
      await page.route("**/api/chat", async route => {
        interceptedChatRequests += 1;
        spokenChatBody = route.request().postDataJSON();
        const frames = [
          `event: text-delta\ndata: ${JSON.stringify({ type: "text-delta", text: "A vegetarian option is ready to review." })}\n\n`,
          `event: evaluation-metrics\ndata: ${JSON.stringify({ type: "evaluation-metrics", usage: { inputTokens: 1, outputTokens: 1 } })}\n\n`,
        ].join("");
        await route.fulfill({ status: 200, contentType: "text/event-stream", body: frames });
      });
      await page.locator("#voice-replies").click();
      await page.locator("#voice-btn").click();
      await page.waitForFunction(() => document.querySelector(".genie-bubble:last-child")?.textContent === "A vegetarian option is ready to review.", null, { timeout: 7000 }).catch(() => {
        return page.evaluate(requestCount => ({ voice_button_disabled: document.querySelector("#voice-btn")?.disabled, voice_input: document.querySelector("#chat-input")?.value, chat_send_disabled: document.querySelector("#chat-send")?.disabled, user_bubbles: document.querySelectorAll(".user-bubble").length, genie_bubbles: [...document.querySelectorAll(".genie-bubble")].map(node => node.textContent), intercepted_chat_requests: requestCount, status: document.querySelector("#status")?.textContent, chat_state: document.querySelector("#chat-state")?.textContent }), interceptedChatRequests).then(diagnostic => { throw new Error(JSON.stringify(diagnostic)); });
      });
      if (spokenChatBody?.messages?.at(-1)?.content !== "Find a vegetarian dinner, no peanuts") throw new Error("Voice input did not send the recognized request through chat");
      if (!(await page.evaluate(() => window.__genieSpoken.includes("A vegetarian option is ready to review.")))) throw new Error("Voice reply setting did not speak the streamed response");
      await page.unroute("**/api/chat");
      await page.locator("#voice-replies").click();
    }

    workflowStage = "dish search and cart add";
    await page.locator("#query").fill("paneer");
    await page.locator("#search-btn").click();
    await page.locator(".food-card").first().waitFor();
    if (!(await page.locator(".food-card .meta").first().innerText()).includes("₹") || !(await page.locator(".food-card .food-tag").first().innerText()).trim()) throw new Error("Dish card is missing actual price/ETA or dietary metadata");
    await page.locator(".food-card [data-add]").first().click();
    await page.getByText("Added to your basket.", { exact: true }).waitFor();

    workflowStage = "group creation and contributor display";
    await page.locator("#group-create").click();
    await page.locator("#group-state strong").filter({ hasText: /^Owner\b/ }).waitFor();
    await page.locator(".food-card [data-group-add]").first().click();
    await page.locator("#group-cart .group-item").first().waitFor();
    if (!(await page.locator("#group-cart .group-item small").first().innerText()).includes("contributor")) throw new Error("Shared cart did not show real contributor quantity information");
    const authHeaders = await page.evaluate(() => ({ Authorization: `Bearer ${localStorage.getItem("genie-token")}`, "X-Genie-Conversation-Id": sessionStorage.getItem("genie-conversation-id") }));
    const ownerCart = await page.evaluate(headers => fetch("/api/cart", { headers }).then(response => response.json()), authHeaders);
    for (const item of ownerCart.items || []) {
      const removed = await page.evaluate(({ headers, dishId }) => fetch(`/api/cart/items/${dishId}`, { method: "DELETE", headers }).then(result => result.ok), { headers: authHeaders, dishId: item.dish_id });
      if (!removed) throw new Error("Could not empty the isolated owner's personal cart before group checkout");
    }
    workflowStage = "shared-cart transfer and order preview";
    await page.locator("#group-checkout").click();
    await page.locator("#preview .preview-order").waitFor({ state: "visible" });
    if (!(await page.locator("#preview .preview-items li").count())) throw new Error("Group checkout preview must show the transferred dish items");

    if (process.env.E2E_CHAT === "1") {
      workflowStage = "live streaming, Hinglish restriction and time/weather chat";
      await page.locator("#chat-input").fill("Find a vegetarian dinner, no peanuts");
      await page.locator("#chat-send").click();
      await page.locator(".genie-bubble").last().waitFor();
      await page.waitForFunction(() => document.querySelector(".genie-bubble:last-child")?.textContent?.length > 0, { timeout: 60_000 });
      await page.locator("#chat-input").fill("make the first one two");
      await page.locator("#chat-send").click();
      await page.waitForFunction(() => !document.querySelector("#chat-send")?.disabled, { timeout: 60_000 });
      if ((await page.locator(".chat-tool-row").count()) === 0) throw new Error("Streaming chat did not show MCP tool activity");
      if ((await page.locator(".user-bubble").count()) < 2) throw new Error("Chat did not render the user's multi-turn message bubbles");
      await page.locator("#chat-input").fill("peanut ke bina veg dinner chahiye");
      await page.locator("#chat-send").click();
      await page.waitForFunction(() => !document.querySelector("#chat-send")?.disabled, { timeout: 60_000 });
      const safetyCheck = await page.evaluate(async () => {
        const headers = { Authorization: `Bearer ${localStorage.getItem("genie-token")}`, "Content-Type": "application/json", "X-Genie-Conversation-Id": sessionStorage.getItem("genie-conversation-id") };
        return fetch("/api/search", { method: "POST", headers, body: JSON.stringify({ limit: 100 }) }).then(response => response.json());
      });
      if ((safetyCheck.results || []).some(dish => (dish.allergens || []).some(allergen => /peanut/i.test(allergen)))) throw new Error("Hinglish conversation restriction did not filter peanut-containing dishes");
      await page.locator("#chat-input").fill("What is the current time in India and the weather near my saved city?");
      await page.locator("#chat-send").click();
      await page.waitForFunction(() => !document.querySelector("#chat-send")?.disabled, { timeout: 60_000 });
      const timeWeatherAnswer = (await page.locator(".genie-bubble").last().innerText()).trim();
      if (!/weather|temperature|forecast|rain|unavailable|could not/i.test(timeWeatherAnswer)) throw new Error("India time/weather request did not answer with current weather or an honest unavailable response");
      if (!/india|\bIST\b|\b\d{1,2}:\d{2}\b/i.test(timeWeatherAnswer)) throw new Error("India time context was not reflected in the weather answer");
    }

    if (process.env.E2E_ALLOW_ORDERS === "1") {
      workflowStage = "normal-value order approval and tracking";
      const approvalResponses = [];
      let nextPreviewResponse;
      const previewResponseListener = response => { if (response.url().endsWith("/api/orders/preview")) nextPreviewResponse = response; };
      page.on("response", previewResponseListener);
      const approvalResponseListener = response => { if (response.url().endsWith("/api/approval")) approvalResponses.push({ status: response.status(), body: response.text().catch(() => "") }); };
      page.on("response", approvalResponseListener);
      await page.locator("#preview-btn").click();
      await page.locator("#approve").click();
      if (nextPreviewResponse?.status() !== 200) throw new Error(`fresh preview request failed: ${nextPreviewResponse?.status() ?? "no response"}`);
      await page.locator("#approval-submit").click();
      try {
        await page.getByRole("button", { name: "Track order", exact: true }).waitFor({ timeout: 20_000 });
      } catch {
        const diagnostic = await page.evaluate(() => ({ approvalDialogOpen: document.querySelector("#approval-dialog")?.open, approvalMessage: document.querySelector("#approval-message")?.textContent, approvalButtonText: document.querySelector("#approval-submit")?.textContent, approvalButtonDisabled: document.querySelector("#approval-submit")?.disabled, previewText: document.querySelector("#preview")?.innerText, trackButtons: [...document.querySelectorAll("button")].filter(button => button.textContent.trim() === "Track order").length }));
        const responses = await Promise.all(approvalResponses.map(async response => ({ status: response.status, body: await response.body })));
        throw new Error(JSON.stringify({ ...diagnostic, approvalResponses: responses }));
      } finally {
        page.off("response", approvalResponseListener);
        page.off("response", previewResponseListener);
      }
      if (!(await page.locator("#approval-summary").innerText()).includes("items")) throw new Error("Order approval dialog did not show the reviewed total");
      await page.getByRole("button", { name: "Track order", exact: true }).click();
      await page.locator(".tracking-steps").waitFor();
      page.once("dialog", dialog => dialog.accept());
      await page.getByRole("button", { name: "Cancel simulated order", exact: true }).click();
      await page.getByText("CANCELLED", { exact: true }).waitFor();
      workflowStage = "high-value cart preparation and separate approval";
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
      await page.locator("#approval-submit").click();
      const extraApproval = page.getByRole("button", { name: "Approve high-value order separately", exact: true });
      await extraApproval.waitFor({ state: "visible", timeout: 10_000 });
      const extraPrompt = (await page.locator("#approval-message").innerText()).trim();
      if (!/above ₹2,000/i.test(extraPrompt)) throw new Error(`high-value first approval did not explain the separate approval requirement: ${JSON.stringify(extraPrompt)}`);
      if (await page.getByRole("button", { name: "Track order", exact: true }).count()) throw new Error("high-value order must not be placed before the separate explicit approval");
      const highValueApprovalResponses = [];
      const highValueApprovalListener = response => { if (response.url().endsWith("/api/approval")) highValueApprovalResponses.push(response); };
      page.on("response", highValueApprovalListener);
      await extraApproval.click();
      try {
        await page.getByRole("button", { name: "Track order", exact: true }).waitFor({ timeout: 20_000 });
      } catch {
        const dialog = await page.evaluate(() => ({ open: document.querySelector("#approval-dialog")?.open, message: document.querySelector("#approval-message")?.textContent, button: document.querySelector("#approval-submit")?.textContent }));
        const responses = await Promise.all(highValueApprovalResponses.map(async response => ({ status: response.status(), body: await response.text().catch(() => "") })));
        throw new Error(JSON.stringify({ high_value_approval_dialog: dialog, high_value_approval_responses: responses }));
      } finally {
        page.off("response", highValueApprovalListener);
      }
      if (await page.locator("#approval-dialog").evaluate(dialog => dialog.open)) throw new Error("approval dialog should close after separately approved placement");
      await page.getByRole("button", { name: "Track order", exact: true }).click();
      await page.locator(".tracking-steps").waitFor();
      page.once("dialog", dialog => dialog.accept());
      await page.getByRole("button", { name: "Cancel simulated order", exact: true }).click();
      await page.getByText("CANCELLED", { exact: true }).waitFor();
    }
    if (failures.length) throw new Error(`Browser errors: ${failures.join("; ")}`);
    console.log(JSON.stringify({ status: "passed", login: true, search: true, add_to_cart: true, contributor_attribution: true, group_order: true, voice_controls: process.env.E2E_BONUS === "1", voice_input_and_reply: process.env.E2E_BONUS === "1", streaming_chat: process.env.E2E_CHAT === "1", order_tracking_and_cancel: process.env.E2E_ALLOW_ORDERS === "1" }));
  } catch (error) {
    let screenshotPath = "unavailable";
    try {
      await page.evaluate(() => {
        document.querySelectorAll("input, textarea").forEach(element => {
          element.value = "";
          element.setAttribute("value", "");
        });
        document.querySelectorAll(".location, .profile-card, #status, #tool-log, #group-state, #group-cart, #preview, #approval-dialog, .tracking-steps, .user-bubble, .genie-bubble").forEach(element => {
          element.style.setProperty("visibility", "hidden", "important");
        });
      });
      screenshotPath = path.join(os.tmpdir(), `twiggy-browser-failure-${Date.now()}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: false, animations: "disabled" });
    } catch (screenshotError) {
      screenshotPath = `not saved (${screenshotError.message})`;
    }
    console.error(`[browser-workflow] failed during stage: ${workflowStage}`);
    console.error(`[browser-workflow] sanitized screenshot: ${screenshotPath}`);
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
