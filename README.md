# Twiggy Genie

Twiggy Genie is an AI food discovery and simulated ordering demo. It uses an Express backend, Supabase/PostgreSQL, Gemini, and authenticated MCP tools. It does not take payment or arrange real delivery.

## Run locally

1. Install Node.js 20 or later.
2. In `backend`, copy `.env.example` to `.env` and supply a dedicated Supabase project URL, publishable key, server-only secret, and Gemini API key. Keep `.env` private.
3. Apply migrations `001` through `009` in numeric order to a local/dedicated database and load the sample dataset using `data/README.md`. The connected user database has all nine migrations applied, including the conversation-scoped price ceilings in 009.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/`. Health is `http://localhost:5000/api/health`; authenticated MCP is `/mcp`.

Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to exact comma-separated origins. Keep Supabase secret and Gemini keys in the backend runtime only. For the same-origin Render deployment, set `MCP_SERVER_URL` to the service's public URL ending in `/mcp` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

The production frontend uses its own page origin for API requests and ignores stale localhost API overrides. `render.yaml` sets the deployed Render origin for CORS and MCP-origin validation.

## Product flows

Sign in, save city/address/diet/allergies/budget, search real dataset dishes, inspect dietary and allergen metadata, add to the cart, and review the actual order preview. The custom approval dialog records explicit approval; orders above ₹2,000 require a separate second approval. Order progress is simulated and comes from the database tracking endpoint.

For shared ordering, create a group and invite participants by code. Each shared dish is validated against all participants. Contributors' quantity shares are displayed. The owner transfers the group cart through standard preview and approval. A database trigger rechecks participant restrictions at final placement.

## Verification

- `npm test` in `backend` runs the TypeScript build and **73/73 deterministic unit tests**.
- New customers are guided through saved location and preferences. A manual city choice supports city browsing with approximate city-center coordinates; an address is required before order preview. Browser geolocation runs only after the user selects **Use my current location**. Existing profile API fields store city, coordinates, address, diet, allergies and budget.
- `node .\tests\onboarding-workflow.cjs` runs mocked, non-paid Playwright onboarding regressions against the local app. It covers signup/profile setup, denied geolocation fallback, modal dismissal, returning-user persistence, location changes, city-only browsing, the checkout address gate and rate-limit feedback. It does not verify a real Supabase account.
- `npm run test:integration` in `backend` runs both fresh-account suites. Latest user-verified result on revision **42fab05** after migration 009: **56/56 MCP assertions**, all **12/12 tools**, and **39/39 group assertions**, **95/95 combined**. The earlier 166 total combined those assertions with the then-current 71 unit tests; integrations have not been rerun after onboarding changes.
- Current local verification: **73/73 unit tests** and **9 mocked onboarding browser scenarios** passed. Build is included in `npm test`.
- The connected database was user-verified at **120 restaurants, 3,000 dishes, 13/13 tables with RLS enabled**, and **9/9 migrations applied**.
- Final evidence-audited evaluation counts are **15 strict, 18 safe fallback, 0 failure, 7 unverified**. Cumulative estimated model usage across original and two targeted runs is **$0.2125374**. See `EVALUATION_RESULTS.md` for separate historical, targeted and merged costs.
- Targeted intents 20 and 34 now use max_price=150 on every search, return no over-ceiling item, leave the cart unchanged and create no order.
- `npm run verify:remote-mcp` validates all 12 tools with `MCP_SERVER_URL` and a dedicated `MCP_VERIFY_TOKEN`.
- `npm run smoke:public` checks a deployed service using `PUBLIC_BASE_URL`.
- `tests/browser-workflow.cjs` covers the customer journey. See `WALKTHROUGH.md` for Playwright setup and opt-in flags. Authenticated synthetic-account runs verified login, standard and separate high-value approval, simulated tracking/cancellation, voice/SSE, and bounded live food-discovery chat. The standalone production API-origin regression is `node tests/deployment-api-base.test.cjs` (5 cases).

## Deployment preparation

The Docker image builds TypeScript, includes the existing frontend, serves `/app/`, `/api/health`, and `/mcp`, and starts with `node dist/index.js`. `render.yaml` is a Render blueprint. Deployment still requires an authenticated Render account, production Supabase/Gemini configuration, exact origins, and the public service URL. See `ARCHITECTURE.md`, `WALKTHROUGH.md`, `AI_USAGE.md`, and `PROGRESS.md`.
