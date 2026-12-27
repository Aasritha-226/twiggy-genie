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

Open the [Twiggy Genie app](https://twiggy-genie-yc4t.onrender.com/app/) and create an account or sign in. Email confirmation remains enabled; follow the confirmation email and then sign in. Save a supported city, delivery address and preferences before reviewing an order. Orders are simulated; no payment or real delivery occurs. The [authenticated MCP endpoint](https://twiggy-genie-yc4t.onrender.com/mcp) requires a valid bearer token.

## Product flows

Sign in, save city/address/diet/allergies/budget, search real dataset dishes, inspect dietary and allergen metadata, add to the cart, and review the actual order preview. The custom approval dialog records explicit approval; orders above ₹2,000 require a separate second approval. Order progress is simulated and comes from the database tracking endpoint.

For shared ordering, create a group and invite participants by code. Each shared dish is validated against all participants. Contributors' quantity shares are displayed. The owner transfers the group cart through standard preview and approval. A database trigger rechecks participant restrictions at final placement.

## Verification

- `npm test` in `backend` runs the TypeScript build and **86/86 deterministic unit tests** (latest recorded release run).
- New customers are guided through saved location and preferences. A manual city choice supports city browsing with approximate city-center coordinates; an address is required before order preview. Browser geolocation runs only after the user selects **Use my current location**. Existing profile API fields store city, coordinates, address, diet, allergies and budget.
- `node .\tests\onboarding-workflow.cjs` runs mocked, non-paid Playwright onboarding regressions against the local app. It covers signup/profile setup, denied geolocation fallback, modal dismissal, returning-user persistence, location changes, city-only browsing, the checkout address gate and rate-limit feedback. It does not verify a real Supabase account.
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

The current public Render deployment is f0aa256 at `https://twiggy-genie-yc4t.onrender.com`. The Docker image builds TypeScript, includes the existing frontend, serves `/app/`, `/api/health`, and `/mcp`, and starts with `node dist/index.js`. `render.yaml` can recreate the service but requires an authenticated Render account, production Supabase/Gemini configuration, exact origins, and the public service URL. See `ARCHITECTURE.md`, `WALKTHROUGH.md`, `AI_USAGE.md`, and `PROGRESS.md`.
