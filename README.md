# Twiggy Genie

AI food discovery and simulated ordering for India AI Open 2026 Round 2. The backend uses Express, Supabase and authenticated MCP tools. No real payment or delivery is performed.

## Backend quick start

1. Install Node.js 20 or later and dependencies in `backend` with `npm ci`.
2. Copy `backend/.env.example` to `backend/.env` and fill in your own Supabase URL, publishable key, secret key and Gemini API key. Keep `.env` private.
3. Apply migrations `001` through `008` in `supabase/migrations` to a dedicated Supabase project, then load the dataset as described in `data/README.md`. Migration 007 creates conversation-scoped restrictions. Migration 008 adds shared group orders. Both are additive and leave existing commerce rows intact.
4. Run `npm run dev` from `backend`. Health: `GET /api/health`.
5. Run `npm test` for build plus isolated food safety, delivery and conversation-safety tests. `npm run build` compiles TypeScript.

The backend also serves the browser app same-origin at `http://localhost:5000/app/`. You can separately serve `frontend` with a static web server; add its exact origin to `CORS_ORIGINS` before making cross-origin API requests. For a remote backend, change the page API target in the browser console with `localStorage.setItem('genie-api', 'https://your-api-host')` before refresh.

Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to comma-separated exact production origins. Keep the Supabase secret and Gemini API key only in the backend runtime. `MCP_SERVER_URL` is the backend’s authenticated Streamable HTTP MCP endpoint; for a same-service deployment use `https://your-service-host/mcp`. Set `GEMINI_MODEL=gemini-3.5-flash-lite`.

## Demo walkthrough

Create a user with `/api/auth/signup`, sign in at `/api/auth/login`, and use the returned bearer token. Save city, delivery address, diet, allergies and budget via `/api/profile`. Discover dishes using `/api/search`; add an exact returned dish ID via `/api/cart/items`; review with `/api/orders/preview`. Show that preview to the user and wait for a new explicit approval action. For totals above ₹2,000, request a distinct second approval and call `/api/orders/confirm-extra` before `/api/orders/place`. Track and cancel only the signed-in user's orders.

## Verification status

- Latest TypeScript build: passing.
- Latest deterministic unit suite: 42/42 passing.
- Configured Gemini connectivity: succeeded in a prior one-request 20-token check.
- All 12 authenticated MCP tools: discovered and exercised in a prior fresh-account integration with 38 assertions.
- Official intents: 40 executed. Strict outcomes supported by saved evidence: 4; safe fallback: 14; unverified: 22. The prior runner’s 40/40 heuristic is not a strict success rate because raw tool results and names were not retained. See `EVALUATION_RESULTS.md` and `EVALUATION_AUDIT.json`.
- Group integration, current expiry/high-value bypass tests, browser suite and deployment smoke tests: prepared, not run in this continuation.
- Corrected evaluation runner is ready, but its current no-call estimate is **$1.2434**, above the configured **$1.20** API cap. It refuses to start, so the corrected batch remains 0/40.

Group ordering: Create a group in the “Shared group order” panel, send the code to participants, and have each participant sign in and join. Each member’s saved diet and allergens are captured for that group. A dish is rejected if any member cannot have it. Members can adjust the shared cart; only the owner can start checkout. The owner’s personal cart must be empty. The group cart and combined restrictions transfer atomically. A database trigger rechecks current cart dishes against every participant before order insertion, and another trigger marks the group consumed with its order ID. Both run in the order transaction before the normal preview, explicit approval and separate over-₹2,000 approval flow can complete.

## Checks and deployment

- `npm test` builds TypeScript and runs 42 deterministic tests.
- `npm run test:integration` requires a running backend and migrations 001–008; it uses fresh evaluation accounts and retains them.
- `npm run eval:audit` audits the saved 40-intent run offline without calling Gemini.
- `npm run verify:remote-mcp` checks all 12 remote tools using `MCP_SERVER_URL` and `MCP_VERIFY_TOKEN`.
- `npm run smoke:public` checks the public app, API health and frontend using `PUBLIC_BASE_URL`.
- `tests/browser-workflow.cjs` is the Playwright browser walkthrough. Local PowerShell setup commands are in `WALKTHROUGH.md`.

The Dockerfile runs the compiled backend and serves the existing frontend from the same service. `render.yaml` is an optional Render blueprint. Deployment has not been performed. See [ARCHITECTURE.md](ARCHITECTURE.md), [WALKTHROUGH.md](WALKTHROUGH.md), and `data/README.md` for details.
