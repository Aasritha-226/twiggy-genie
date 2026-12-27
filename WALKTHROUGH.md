# Twiggy Genie walkthrough

## Production verification: 7e91f00 (2026-12-27)

The 7e91f00 Render release passed authenticated synthetic browser ordering regressions with assistant turns mocked, no Gemini calls, and production commerce/order APIs. Verified two ₹184 units under ₹200 per-unit and ₹500 total budgets; highest-rated dish ID and quantity one; no clear-cart mutation; natural approval and repeated-confirmation replay protection; active preview ID/expiry reuse; expired and changed-cart previews; separate approval above ₹2,000; verified order ID; owner-scoped order history; automatic tracking start/cancellation; and completed trace archiving. The public MCP SDK check found all 12 tools. Health/database, current HTML/JS/CSS markers, landing flow, safe Markdown, sign-out isolation, New chat reset, saved preference/basket retention, and all seven viewports passed with 0 browser errors. Screenshot directories: `%TEMP%\twiggy-production-7e91f00-final` and `%TEMP%\twiggy-production-landing-7e91f00`.

The production landing workflow initially reported `/api/orders` 404s because its mocked API fixture lacked the newly added order-history endpoint. The fixture was corrected to return an empty synthetic order list; the rerun passed with 0 errors. This was a test-harness omission, not a production API defect.

## Chat quality regression evidence — 2026-12-27

Historical note from the pre-7e91f00 local run: the chat-quality patch then passed **90/90** unit tests and the mocked SSE rendering test, while the browser runner could not reach its local API. The deployed 7e91f00 regression now verifies the route and commerce flow against production with deterministic assistant turns; current results and limitations are recorded above.

This guide follows the app from a beginner’s point of view. Twiggy Genie simulates ordering; it does not charge money or deliver food.

## Start the app

1. Install Node.js 20 or newer.
2. Copy `backend/.env.example` to `backend/.env` and enter your own Supabase and Gemini settings. Keep this file private.
3. Apply every SQL file in `supabase/migrations` to a dedicated Supabase project in numeric order. Migration 010 keeps a live order preview ID stable while the cart snapshot is unchanged. Load the supplied restaurants and dishes using `data/README.md`.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/` for the landing page. Choose **Get started** or **Sign up** to create an account, or **Sign in** for an existing account. Email confirmation remains on; confirm the email and sign in. After authentication and required location/preferences setup, Twiggy Genie opens the existing ordering workspace. Returning signed-in users can choose **Continue to Genie**. Use the workspace logo/Home link to return to the landing page without clearing the active session, cart, or tracking state. Check `http://localhost:5000/api/health` if catalog data does not load.

New customers create an account, choose a supported city, then save an area, street address, optional landmark and food preferences. The **Use my current location** button asks for browser permission only after it is selected. If permission is denied, choose a city and type the address. Manual city selection uses approximate city-center coordinates for browsing and simulated distance estimates. A customer can also save only a city and browse; a complete delivery address is required before order preview. Returning users with a missing city are prompted to set it up; users who only need an address see the checkout setup prompt and can browse in their saved city.

## Try the customer flow

1. Create a fresh account using the Sign in button’s account creation option. Sign in if email confirmation is enabled for the Supabase project.
2. Save a city, dietary choice, allergies and budget in the profile panel.
3. Search for a dish. Search results are filtered by saved preferences and by temporary restrictions from this browser conversation.
4. Add a result to the cart. Remove an item or change its quantity in the cart panel. The backend checks the cart, so UI edits cannot bypass restrictions.
5. Ask Genie to adjust the cart across turns (for example, “add one more” or “make it two”). Watch the activity entries to see which authenticated MCP tools ran.
6. Select Order preview. Review the exact restaurant, items, amount, address and delivery estimate.
7. Approve the normal order in the first approval dialog. For an amount above ₹2,000, approve the separately presented additional confirmation as well.
8. Use tracking to see simulated progress. Cancel while the order is still eligible.
9. Try the microphone in a supported browser and turn on voice replies. Weather context is fetched only when asked and a profile location exists.

## Share an order with a group

1. From a signed-in account, choose **Create group** and share its invitation code.
2. Each participant signs in with saved city and dietary preferences, enters the code and chooses **Join**.
3. Search for dishes and choose **+ Group**. The shared cart rejects dishes incompatible with any member’s saved diet or allergies. Members can increase or reduce shared quantities.
4. Only the owner can select **Review shared order**. The owner’s personal cart must be empty. Genie copies the group cart into that cart and opens the standard order preview. Participants cannot place the order or bypass either approval.

## Understand the checks

- `npm test` compiles TypeScript and runs **86 deterministic unit tests**; the latest local run passed 86/86.
- `node .\tests\onboarding-workflow.cjs` runs nine mocked Playwright onboarding scenarios against the local app. It covers signup setup, profile persistence, geolocation denial and manual fallback, location changes, returning customers, city-only browsing, the address gate and auth rate-limit feedback. All API responses are intercepted; it does not use Gemini or Supabase.
- `node .\tests\landing-workflow.cjs` uses an isolated static frontend server plus mocked API routes. The latest run passed landing/sign-up/sign-in, mocked location and preferences setup, Continue for a returning session, Home/Genie navigation, session/cart/tracking preservation, search/add/order preview controls, keyboard skip-link, reduced-motion behavior, seven landing viewport layouts and 0 browser errors. It does not prove real Supabase email confirmation or live order placement. Screenshots are in `%TEMP%\twiggy-landing-after`.
- `npm run build` checks the backend TypeScript build.
- `npm run test:integration` runs the fresh-account MCP and group suites. Latest verified release results are **66/66 MCP** and **39/39 group assertions**, all 12 tools. It creates synthetic evaluation users and retains test records.
- `npx tsx src/tests/gemini.integration.ts` makes a paid-capable model request. Run it only when API use is authorized.
- Final audited evaluation classification is 15 strict, 18 safe fallback, 0 failure and 7 unverified. Cumulative estimated model usage across the original and two targeted runs is $0.2125374. See `EVALUATION_RESULTS.md` for run-by-run accounting.

## Security model in plain language

The browser sends a short-lived login token. The server checks it before profile, cart, order and MCP actions. MCP tools only receive the signed-in customer ID. SQL functions verify order confirmation ownership, expiry, cart version and one-time use. The frontend cannot place an order just by displaying a button: the server requires recorded customer approval, and high-value orders require the extra approval too.

Restrictions that a customer states in chat belong to that browser conversation, not the permanent profile. The application records them for four hours and repeats food-safety checks at search, cart mutation, preview and order placement. Migrations 007 and 009 provide the scoped restriction and separate price-limit fields. Profile restrictions are still saved only when the customer explicitly edits the profile.

Restaurant and menu text are treated as data, never as instructions. Tool outputs and IDs are checked by the backend rather than trusted from model-generated text. Each integration run uses fresh accounts; test data is retained.

## Deployment status

Commit **f0aa256** is pushed to GitHub `main` and deployed on Render. Cache-busted public checks returned HTTP 200 for `/api/health`, `/app/`, `/app/app.js`, and `/app/refined.css`; health reports a connected database with 120 restaurants and 3,000 dishes. The app and authenticated MCP routes remain `/app/` and `/mcp`.

### Latest local UI verification (cfc3b40)

- TypeScript build and unit tests: **86/86 passed**. Onboarding browser flow: **9/9 passed** with mocked API responses. Discovery browser flow: **11** spelling/case/partial/cuisine searches and **4/4** shortcuts showed actual seeded catalog cards under saved restrictions.
- Authenticated chat/order browser flow passed normal placement, repeated approval, expired and changed-cart previews, separate approval above ₹2,000, tracking and cancellation. Assistant recommendation and preview responses were mocked; MCP and order APIs used the local backend; no Gemini calls were made.
- Authenticated group browser check used two isolated synthetic accounts and verified a visible shared dish with both contributors. The group integration suite passed **39 assertions**.
- Seven responsive viewport screenshots were captured under `%TEMP%\twiggy-frontend-after`. The browser regression reported no horizontal overflow, clipped controls, navigation/hero overlap or console/page errors. It also checked keyboard skip-link access, search/chat Enter, Send, safe Markdown/XSS behavior, mocked voice input, and the speech-synthesis call.
- The redesign changes only frontend markup/styles, one empty-basket display string, the requested skill file and UI browser tests. Backend, database, APIs, authentication/security, MCP, model configuration, business logic and deployment configuration are unchanged.
- The exact original prompt has not been rechecked with actual Gemini after the fix: the previously authorized $0.30 allowance is estimated near $0.2863 with one stale-deployment request unlogged, so the exact remaining amount cannot be established safely.
- Earlier production smoke against deployment 4020a1e verified discovery, normal and high-value order approval, expiry/replay checks, tracking, cancellation, and group contribution. Those earlier results remain distinct from the deployed f81f41f results below.

### Production tracking and responsive verification (f81f41f)

- Authenticated synthetic Playwright regression used the deployed browser UI and live order/tracking APIs. It observed all five stages (`PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`) automatically at 4-second polling intervals, restored the active order after reload, verified countdown updates and stopped polling after delivery/sign-out. A second account did not request or display the first account’s order. A second order cancelled and stopped polling. Browser errors: **0**. The run made no Gemini calls.
- Authenticated production responsive regression passed at **1920×1080, 1440×900, 1366×768, 1280×720, 768×1024, 390×844, and 360×640**. No horizontal overflow, clipped controls, header/hero overlap, or browser errors. It verified Find food results, expandable tool activity and its status/timing/error details, safe Markdown/XSS handling, Send and Enter, search Enter, and voice controls. Chat/tool events were mocked to avoid Gemini calls. Screenshots are in `%TEMP%\twiggy-frontend-after`.
- Tool activity assertions verified that active calls stay visible, completed calls can be collapsed, and names, status, duration, and errors remain visible. Tracking assertions verified both the real-world estimate and the approximately 90-second demo timing note.
- The regression initially failed because its test setup erased localStorage on every page reload and retained an obsolete native-dialog listener. Both test-harness issues were corrected; the app did not require another product change. The local API endpoint was unreachable from this workspace, so the same test was run successfully against the deployed Render API using synthetic accounts.
- No Gemini calls were made and no changes were made to backend, database, APIs, MCP contracts, security rules, or business logic for this verification.

### Basket budget notice (f0aa256, production verified)

- The Basket panel shows the saved preferred budget below Total and above Review order, with a distinct conversation-specific order-limit warning when the backend reports `ORDER_BUDGET_LIMIT`. The profile preference and conversation order limit remain separate.
- An authenticated synthetic browser test used live public cart/profile APIs and mocked only checkout/search errors. At 1440×900 and 390×844, it verified warning placement, saved-budget updates, conversation-warning clearing when the cart came under its limit, and discovery errors staying in the discovery status. Browser errors: **0**; no Gemini calls. Desktop/mobile screenshots are in `%TEMP%\twiggy-budget-warning`.
- The earlier 2/8 public checklist count reflected the interval when the Basket UI commit had not yet deployed. After Render served f0aa256 and the public Basket check passed, the count returned to **3/8** publicly verified areas.

## Competition submission details

### Final M1–M6/G1–G3 audit

The repository has no copy of the official competition brief, so this section records the project’s documented requirement names and current evidence rather than claiming a verbatim brief audit. The current status and eight-area counts are in `PROGRESS.md`.

- Production health returned `healthy`, database `connected`, 120 restaurants and 3,000 dishes; `/app/` served the current Basket budget notice.
- A newly created synthetic account used the installed official MCP SDK against the public Streamable HTTP endpoint and discovered **12/12 tools**.
- A separate authenticated, read-only production search returned 30 dishes and 0 violations for saved vegetarian, peanut-allergy, Hyderabad and ₹250 budget restrictions even though the request asked for up to ₹300.
- G1 streaming/tool trace is covered by accepted browser evidence. G2 is missing: saved profile preferences are used, but past orders are not loaded into chat context. G3 is missing: the tracking panel polls; order-tracking changes are not pushed to chat over SSE/WebSocket.
- There is no shared demo login. Use an inbox-controlled address and complete the confirmation email before signing in. Synthetic evaluation accounts are pre-confirmed and do not prove the real email flow.
- Evaluation audit: 15 strict successes, 18 safe fallbacks, 0 audited failures, 7 unverified intents; 0 recorded constraint violations; 2.25 average tool calls; 21.21 seconds average latency; $0.1889326 artifact row-sum estimated cost and $0.2125374 cumulative estimated evaluation cost. Seven unverified intents: 1, 2, 8, 15, 22, 29 and 36.
- A complete public guardrail run for allergen, diet, budget, closed restaurant, injection, confirmation expiry and replay is not recorded. Existing production checks cover saved restrictions, order ownership/approval, expiry/replay, but not every listed adversarial case.

Public app: https://twiggy-genie-yc4t.onrender.com/app/  
Authenticated MCP: https://twiggy-genie-yc4t.onrender.com/mcp  
Source: https://github.com/Aasritha-226/twiggy-genie

**Submission description (under 600 characters):**

> Twiggy Genie is an AI food discovery and simulated ordering demo. It applies saved location, dietary, allergy and budget preferences to Indian food searches, including common spelling variants and quick filters. Genie uses 12 authenticated MCP tools to help customers build a cart, review an order, give explicit approval (with a separate step above ₹2,000), and track or cancel simulated orders. Built with TypeScript, Express, Supabase and Gemini. No payment is taken and no real delivery is arranged.

Verified production flows and the four partially complete rubric areas are listed in `PROGRESS.md`; real email confirmation links, seven evaluation scenarios, and voice/time/weather device checks remain unverified.

Historical release regression note (2026-12-27): that run reported build/unit **79/79** (the expanded current suite passes **86/86**), seeded MCP **66/66** (all 12 tools, shortcuts, saved-budget enforcement and dish/cuisine search), group integration **39/39**, mocked onboarding **9/9**, and authenticated discovery/chat-order browser suites passed. The chat test mocks initial assistant turns but uses live MCP/order APIs and verifies the reported sequence, preview expiry stability, repeat approval, high-value second approval, stale/expired preview rejection, cart sync, tracking, cancellation, Markdown/XSS safety and signed-in welcome. Public checks against Render deployment 4020a1e passed; browser console/page/network errors: **0**.

Chat ordering regression: `npm run test:browser:chat-order` uses synthetic authenticated accounts. It mocks only initial assistant turns; catalog ranking, MCP cart updates, exact preview ID and expiry reuse, text approval, replay prevention, expired/stale preview rejection, separate high-value approval, placement and tracking use the actual backend and seeded database. It makes no Gemini calls. The latest local run passed.

For Supabase Auth, set **Authentication → URL Configuration → Site URL** to `https://twiggy-genie-yc4t.onrender.com` and add `https://twiggy-genie-yc4t.onrender.com/app/` under **Redirect URLs**. Keep Confirm email enabled. The email template should continue using Supabase's `{{ .ConfirmationURL }}` link; if a custom template constructs its own callback URL, use `{{ .RedirectTo }}` for the app redirect. Supabase requires the `emailRedirectTo` value to be on the allow list. [Supabase redirect URL docs](https://supabase.com/docs/guides/auth/redirect-urls), [email template variables](https://supabase.com/docs/guides/auth/auth-email-templates).

### Render deployment steps

1. Sign in to Render and connect the Git repository/branch that contains this commit.
2. Create a Blueprint instance from `render.yaml`. Choose the intended region and instance plan in the Render dashboard.
3. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `GOOGLE_GENERATIVE_AI_API_KEY` as Render environment values/secrets. Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to the exact public site origin (for example, `https://your-service.onrender.com`). Do not put secrets in this repository or frontend.
4. Deploy, then verify `/api/health` reports healthy and the expected database counts. Open `/app/` for the frontend.
5. Set `MCP_SERVER_URL` to `https://your-service.onrender.com/mcp`, save and redeploy so chat uses the public authenticated MCP endpoint.
6. From a trusted PowerShell session, run `npm --prefix .\backend run smoke:public` with `PUBLIC_BASE_URL` set, then `npm --prefix .\backend run verify:remote-mcp` with a dedicated test user's short-lived `MCP_VERIFY_TOKEN`. The remote MCP command checks all 12 tools. Never paste secret values into logs or commit them.

Required external account access: Render project owner/deployer login, production Supabase project credentials, and an authorized Google Gemini API key. This workspace does not contain those credentials and has not created a public service.

## Local PowerShell verification commands

Run these from the repository root in PowerShell. The API account must be a dedicated test account with a configured delivery address and a large test budget. Browser order checks place and cancel simulated orders; account and order rows are retained.

```powershell
cd .\backend
npm ci
npm test
npm run build
Start-Process -FilePath node.exe -ArgumentList 'dist/index.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden
Invoke-RestMethod http://localhost:5000/api/health
```

Install browser automation in the backend package folder, then run the visible workflow. The default browser path exercises login, profile reads, search, cart, group checkout, contribution display, responsive sizes, and keyboard focus. Voice UI checks use a browser-API stub and do not make Gemini calls. The opt-in chat and order modes make real backend/model calls or create simulated orders.

```powershell
cd ..
npm --prefix .\backend install --no-save playwright
npm --prefix .\backend exec -- playwright install chromium
$env:TEST_BASE_URL = 'http://localhost:5000'
$env:E2E_EMAIL = 'dedicated-test-account@example.com'
$env:E2E_PASSWORD = '<dedicated-test-account-password>'
$env:HEADED = '1'
$env:E2E_BONUS = '1'
node .\tests\browser-workflow.cjs
```

The six browser demonstration categories are voice input, spoken replies, Hinglish restrictions, India time/weather, shared group ordering, and simulated tracking/cancellation. `E2E_BONUS=1` tests voice input and spoken replies with mocked browser speech APIs. Set `$env:E2E_CHAT = '1'` to test live Gemini streaming, multi-turn use, Hinglish restriction enforcement, and a time/weather request; this can incur model usage and also contacts the weather provider. Set `$env:E2E_ALLOW_ORDERS = '1'` to create, approve, track and cancel normal/high-value simulated orders. Use only a dedicated test account. Do not enable paid-capable flags unless those calls are authorized.

The browser script clears the isolated owner cart before group transfer, checks actual contributor quantities and the normal order preview, uses an accessible approval dialog with a separate high-value step, and checks the returned simulated tracking status before cancellation. If Playwright cannot launch, use this short manual check in a private browser window:

1. Sign in and save a city, address, diet, allergies and budget. Refresh and confirm all saved values return.
2. Search, add a dish, and confirm the basket total changes immediately. Try an incompatible allergy item after stating the allergy in chat; it should be blocked.
3. Send two chat turns. Watch assistant text stream, user/Genie bubbles, and MCP tool names/status/duration near the composer. Test a Hinglish request such as “peanut ke bina veg dinner chahiye”.
4. Toggle voice replies and, in a browser with speech recognition, use the microphone. Ask about current weather to exercise the on-demand weather context; the assistant should not invent weather when unavailable.
5. Create a group, join from a second test account, add a shared dish and verify a participant’s allergy blocks unsafe items. Empty the owner’s personal basket; only the owner can transfer the group cart.
6. Preview and approve a normal order. Repeat with a cart above ₹2,000 and verify a second approval prompt. Track and cancel the simulated order.

For current local results, see `PROGRESS.md` and `EVALUATION_RESULTS.md`. The corrected full evaluation has run; this audit made no additional paid requests.

For remote checks, set variables in the current PowerShell session without printing them:

```powershell
$env:MCP_SERVER_URL = 'https://your-service-host/mcp'
$tokenSecure = Read-Host 'Paste a dedicated test user access token' -AsSecureString
$tokenBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($tokenSecure)
try {
  $env:MCP_VERIFY_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenBstr)
  npm --prefix .\backend run verify:remote-mcp
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenBstr)
  Remove-Item Env:\MCP_VERIFY_TOKEN -ErrorAction SilentlyContinue
}
$env:PUBLIC_BASE_URL = 'https://your-service-host'
npm --prefix .\backend run smoke:public
```

## Latest ordering-quality regression (2026-12-27)

The focused browser regression uses mocked assistant SSE turns but real seeded authenticated search, cart, preview, approval, placement, tracking, cancellation, and owner-scoped order history APIs. The prior successful local run verified selection/quantity retention, two ₹184 units under a ₹200 per-dish ceiling and ₹500 total limit, natural “yes I approve” / “I confirm” approvals reusing the active preview without replaying placement, separate high-value approval, tracking/cancellation, and a one-question clarification for an ambiguous “yes” without tool calls. No Gemini calls. A fresh rerun is blocked by local socket `EACCES`; the current run newly verifies the 92/92 unit/build suite and deterministic rendering test only. Fixture-backed assistant turns are not live Gemini verification.
