# Twiggy Genie

Twiggy Genie is an AI food discovery and simulated ordering demo. It uses an Express backend, Supabase/PostgreSQL, Gemini, and authenticated MCP tools. It does not take payment or arrange real delivery.

## Run locally

1. Install Node.js 20 or later.
2. In `backend`, copy `.env.example` to `.env` and supply a dedicated Supabase project URL, publishable key, server-only secret, and Gemini API key. Keep `.env` private.
3. Apply migrations `001` through `008` in numeric order to a local/dedicated database and load the sample dataset using `data/README.md`. The connected user database has migration 008 applied; no migration 009 is required.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/`. Health is `http://localhost:5000/api/health`; authenticated MCP is `/mcp`.

Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to exact comma-separated origins. Keep Supabase secret and Gemini keys in the backend runtime only. For the same-origin Render deployment, set `MCP_SERVER_URL` to the service's public URL ending in `/mcp` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

## Product flows

Sign in, save city/address/diet/allergies/budget, search real dataset dishes, inspect dietary and allergen metadata, add to the cart, and review the actual order preview. The custom approval dialog records explicit approval; orders above ₹2,000 require a separate second approval. Order progress is simulated and comes from the database tracking endpoint.

For shared ordering, create a group and invite participants by code. Each shared dish is validated against all participants. Contributors' quantity shares are displayed. The owner transfers the group cart through standard preview and approval. A database trigger rechecks participant restrictions at final placement.

## Verification

- `npm test` in `backend` runs the TypeScript build and **59/59 deterministic unit tests**.
- `npm run test:integration` in `backend` runs both fresh-account suites. Latest user-verified result: **56/56 MCP assertions**, all **12/12 tools**, and **39/39 group assertions**, **95/95 combined**. The four fresh evaluation accounts and test records are retained.
- The connected database was user-verified at **120 restaurants, 3,000 dishes, and 13/13 tables with RLS enabled**.
- The official historical 40-intent evaluator's heuristic 40/40 is not a strict score. Retained evidence supports 4 strict successes, 14 safe fallbacks, 0 failures, and 22 unverified. See `EVALUATION_RESULTS.md` and `EVALUATION_AUDIT.json`.
- `npm run eval:estimate` makes no model requests. Its current empirical fourfold reserve is **$0.9182**, below the unchanged **$1.20** cap. The corrected v2 run remains **0/40**; it was deliberately not executed because this task prohibits additional paid spending.
- `npm run verify:remote-mcp` validates all 12 tools with `MCP_SERVER_URL` and a dedicated `MCP_VERIFY_TOKEN`.
- `npm run smoke:public` checks a deployed service using `PUBLIC_BASE_URL`.
- `tests/browser-workflow.cjs` covers the customer journey. See `WALKTHROUGH.md` for Playwright setup and opt-in flags. Browser automation has not been run in this workspace.

## Deployment preparation

The Docker image builds TypeScript, includes the existing frontend, serves `/app/`, `/api/health`, and `/mcp`, and starts with `node dist/index.js`. `render.yaml` is a Render blueprint. Deployment still requires an authenticated Render account, production Supabase/Gemini configuration, exact origins, and the public service URL. See `ARCHITECTURE.md`, `WALKTHROUGH.md`, `AI_USAGE.md`, and `PROGRESS.md`.
