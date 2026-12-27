# Twiggy Genie

Twiggy Genie is an AI food discovery and simulated ordering demo. It uses an Express backend, Supabase/PostgreSQL, Gemini, and authenticated MCP tools. It does not take payment or arrange real delivery.

## Run locally

1. Install Node.js 20 or later.
2. In `backend`, copy `.env.example` to `.env` and supply a dedicated Supabase project URL, publishable key, server-only secret, and Gemini API key. Keep `.env` private.
3. Apply migrations `001` through `010` in numeric order to a local/dedicated database and load the sample dataset using `data/README.md`. Migration 010 makes repeated previews idempotent for an unchanged cart; apply it before testing chat text approvals.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/`. Health is `http://localhost:5000/api/health`; authenticated MCP is `/mcp`.

Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to exact comma-separated origins. Keep Supabase secret and Gemini keys in the backend runtime only. For the same-origin Render deployment, set `MCP_SERVER_URL` to the service's public URL ending in `/mcp` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

The production frontend uses its own page origin for API requests and ignores stale localhost API overrides. `render.yaml` sets the deployed Render origin for CORS and MCP-origin validation. Signup confirmation uses `APP_PUBLIC_URL` (`https://twiggy-genie-yc4t.onrender.com/app/` in Render); keep that exact URL in Supabase Auth's allowed Redirect URLs.

## Public demo

Open the [Twiggy Genie app](https://twiggy-genie-yc4t.onrender.com/app/) to see the public landing page. **Get started** or **Sign up** opens registration; **Sign in** opens login. After authentication and any required location/preferences setup, Genie opens the existing ordering workspace. Returning signed-in users can use **Continue to Genie**. The workspace Home link returns to the landing page without clearing the current browser session, basket, or active tracking state. Email confirmation remains enabled; follow the confirmation email and then sign in. Save a supported city, delivery address and preferences before reviewing an order. Orders are simulated; no payment or real delivery occurs. The [authenticated MCP endpoint](https://twiggy-genie-yc4t.onrender.com/mcp) requires a valid bearer token.

There are no shared demo credentials. Use an email inbox you can access to complete signup confirmation. Automated evaluation tokens are synthetic, pre-confirmed accounts and do not demonstrate the email-confirmation flow.

## Competition contract audit

The repository does not contain the original competition brief file. This status is based on the M1–M6 and G1–G3 requirements recorded in the project evidence and current source; it should not be read as a verbatim copy of the external brief.

| Requirement | Current evidence and status |
|---|---|
| M1 — Authentication and profile | Signup/login, profile persistence, onboarding, and redirect configuration are implemented. Mocked onboarding passed 9/9; synthetic authenticated public flows passed. Real email confirmation followed by login is **implemented but unverified**. |
| M2 — Commerce API | Discovery, cart, preview, approvals, simulated placement, tracking, cancellation, and group commerce are implemented. Public synthetic browser evidence covers normal/high-value approval, expiry/replay, tracking/cancellation, discovery, and groups. |
| M3 — MCP server | Public authenticated Streamable HTTP MCP was checked with the installed official MCP SDK client: **12/12 tools discovered**. Prior integration evidence has 66/66 MCP assertions. |
| M4 — Multi-turn Genie | Streaming chat, edits, preview, approval, and safe order placement are implemented. The corrected 40-intent artifact has 15 strict successes, 18 safe fallbacks, 0 audited constraint violations, and 7 intents without complete verification. |
| M5 — Guardrails | Diet, allergy, price, ownership, expiry, replay, high-value approval, and untrusted catalog-data protections exist. A fresh production profile search checked saved vegetarian, peanut-allergy, Hyderabad, and ₹250 budget restrictions across 30 dishes with 0 violations. Prior public order evidence covers approval, expiry/replay and ownership. A complete public adversarial run including closed-restaurant cart rejection and model injection is not recorded. |
| M6 — Evaluation | Evaluation artifacts report task classifications, constraint violations, tool calls, latency, and estimated cost. See the measured summary below; seven multi-turn intents remain unverified. |
| G1 — Streaming and tool activity | Chat uses SSE and the public responsive regression checked streamed output and visible MCP activity. **Publicly verified.** |
| G2 — Preference memory from past orders | Chat receives saved profile preferences, but the chat route does not load past orders as preference memory. **Missing.** |
| G3 — Tracking pushed into chat over SSE/WebSocket | Active order status uses 4-second API polling in the tracking panel. The chat SSE stream does not push tracking updates. **Missing as specified; polling is not G3 completion.** |

### Evaluation metrics

The preserved corrected 40-intent artifact has 15 strict successes, 16 raw safe fallbacks, 2 raw failures, and 7 unverified rows. The evidence audit reclassified the two saved allergy refusals as safe fallbacks, yielding **15 strict successes, 18 safe fallbacks, 0 audited failures, and 7 unverified**. That is 33/40 safety-verified outcomes; it is not 40/40 strict task success. The artifact records **0 constraint violations**, **2.25 average tool calls**, **21,210 ms average latency** (about 21.2 seconds), and **$0.1889326 row-sum estimated cost**. Cumulative estimated cost for the original run and the two targeted reruns is **$0.2125374**. The seven unverified multi-turn intents are 1, 2, 8, 15, 22, 29, and 36. Values are evaluation estimates, not provider billing. See [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md) for accounting and evidence boundaries.

## Product flows

Sign in, save city/address/diet/allergies/budget, search real dataset dishes, inspect dietary and allergen metadata, add to the cart, and review the actual order preview. The custom approval dialog records explicit approval; orders above ₹2,000 require a separate second approval. Order progress is simulated and comes from the database tracking endpoint.

For shared ordering, create a group and invite participants by code. Each shared dish is validated against all participants. Contributors' quantity shares are displayed. The owner transfers the group cart through standard preview and approval. A database trigger rechecks participant restrictions at final placement.

## Verification

- `npm test` in `backend` runs the TypeScript build and **86/86 deterministic unit tests** (latest recorded release run).
- New customers are guided through saved location and preferences. A manual city choice supports city browsing with approximate city-center coordinates; an address is required before order preview. Browser geolocation runs only after the user selects **Use my current location**. Existing profile API fields store city, coordinates, address, diet, allergies and budget.
- `node .\tests\onboarding-workflow.cjs` runs mocked, non-paid Playwright onboarding regressions against the local app. It covers signup/profile setup, denied geolocation fallback, modal dismissal, returning-user persistence, location changes, city-only browsing, the checkout address gate and rate-limit feedback. It does not verify a real Supabase account.
- `node .\tests\landing-workflow.cjs` runs the landing, signup/login, onboarding, returning-user navigation and preserved basket/tracking regression with mocked auth/profile/order APIs and no Gemini calls. It captures all seven landing viewport screenshots in `%TEMP%\twiggy-landing-after`; latest run passed with 0 browser errors.
- `npm run test:integration` in `backend` runs both fresh-account suites against the seeded database. Release verification on 2026-12-27: **66/66 MCP assertions**, all **12/12 tools**, and **39/39 group assertions**, **105/105 combined**. MCP integration exercises all four structured discovery filters, saved-budget narrowing, and normal dish-name/cuisine searches. It creates and retains synthetic accounts and test orders; no customer rows are deleted.
- `npm run test:browser:discovery` in `backend` runs authenticated Playwright discovery checks against the real seeded database. It uses synthetic evaluation tokens and requires Playwright to be installed; it asserts visible dish cards, click and Enter submission, spelling variants, shortcuts, safety filters and restricted empty state. It does not call Gemini.
- `npm run test:browser:chat-order` in `backend` runs authenticated browser order regression coverage. It mocks only the initial recommendation/preview assistant turns; best-rated selection, live MCP search/cart calls, exact active preview ID and expiry reuse, text approval, replay prevention, expired/stale preview handling, high-value second approval, placement, tracking and cancellation hit the actual backend and database. It asserts zero browser console, page and network errors and makes no Gemini calls. Against the public Render app, the latest run passed with synthetic accounts.
- `node .\tests\tracking-polling-regression.cjs` checks automatic tracking, restore, cancellation, account isolation and poll cleanup with synthetic accounts and live APIs; it does not call Gemini. `node .\tests\basket-budget-warning.cjs` checks saved-budget and conversation-limit warning placement/clearing at desktop and mobile sizes. It uses live profile/cart APIs and mocks only checkout/discovery errors; it does not call Gemini.
- Previous release verification: **9/9 mocked onboarding browser scenarios** passed against the public frontend with API calls intercepted; this is not a real-account auth check. `tests/authenticated-discovery.cjs` verifies actual visible cards with dedicated synthetic accounts against the local seeded database.
- The connected database was user-verified at **120 restaurants, 3,000 dishes, 13/13 tables with RLS enabled**, and **9/9 migrations applied**.
- Final evidence-audited evaluation counts are **15 strict, 18 safe fallback, 0 failure, 7 unverified**. Cumulative estimated model usage across original and two targeted runs is **$0.2125374**. See `EVALUATION_RESULTS.md` for separate historical, targeted and merged costs.
- Targeted intents 20 and 34 now use max_price=150 on every search, return no over-ceiling item, leave the cart unchanged and create no order.
- `npm run verify:remote-mcp` validates all 12 tools with `MCP_SERVER_URL` and a dedicated `MCP_VERIFY_TOKEN`. Release smoke authenticated with a synthetic evaluation token, discovered 12/12 public tools, and ran a safe search returning 8 results within price/ETA filters.
- `npm run smoke:public` checks a deployed service using `PUBLIC_BASE_URL`. After Render deployed f0aa256, cache-busted `/`, `/api/health`, and `/app/` returned HTTP 200; the frontend HTML/JS/CSS bundle contains the current Basket budget notice. Authenticated public MCP previously verified all 12 tools, and accepted f81f41f browser regressions cover tracking and all seven viewports.
- `tests/browser-workflow.cjs` covers the customer journey. See `WALKTHROUGH.md` for Playwright setup and opt-in flags. Authenticated synthetic-account runs verified login, standard and separate high-value approval, simulated tracking/cancellation, voice/SSE, and bounded live food-discovery chat. The standalone production API-origin regression is `node tests/deployment-api-base.test.cjs` (5 cases).

## Deployment preparation

The current public Render deployment is 7e91f00 at `https://twiggy-genie-yc4t.onrender.com`. Public verification on 2026-12-27 confirmed healthy API/database, current landing/workspace assets, authenticated synthetic commerce/order flows, and 12/12 MCP tools. See `PROGRESS.md` for tested cases and limitations. The Docker image builds TypeScript, includes the existing frontend, serves `/app/`, `/api/health`, and `/mcp`, and starts with `node dist/index.js`. `render.yaml` can recreate the service but requires an authenticated Render account, production Supabase/Gemini configuration, exact origins, and the public service URL. See `ARCHITECTURE.md`, `WALKTHROUGH.md`, `AI_USAGE.md`, and `PROGRESS.md`.
