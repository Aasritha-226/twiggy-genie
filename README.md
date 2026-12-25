# Twiggy Genie

Twiggy Genie is an AI food discovery and simulated ordering demo. It uses an Express backend, Supabase/PostgreSQL, Gemini, and authenticated MCP tools. It does not take payment or arrange real delivery.

## Run locally

1. Install Node.js 20 or later.
2. In `backend`, copy `.env.example` to `.env` and supply a dedicated Supabase project URL, publishable key, server-only secret, and Gemini API key. Keep `.env` private.
3. Apply migrations `001` through `009` in numeric order to a local/dedicated database and load the sample dataset using `data/README.md`. The connected user database has migration 008 applied; migration 009 adds conversation-scoped price ceilings and must be applied before restarting this backend revision.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/`. Health is `http://localhost:5000/api/health`; authenticated MCP is `/mcp`.

Set `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS` to exact comma-separated origins. Keep Supabase secret and Gemini keys in the backend runtime only. For the same-origin Render deployment, set `MCP_SERVER_URL` to the service's public URL ending in `/mcp` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

## Product flows

Sign in, save city/address/diet/allergies/budget, search real dataset dishes, inspect dietary and allergen metadata, add to the cart, and review the actual order preview. The custom approval dialog records explicit approval; orders above ₹2,000 require a separate second approval. Order progress is simulated and comes from the database tracking endpoint.

For shared ordering, create a group and invite participants by code. Each shared dish is validated against all participants. Contributors' quantity shares are displayed. The owner transfers the group cart through standard preview and approval. A database trigger rechecks participant restrictions at final placement.

## Verification

- `npm test` in `backend` runs the TypeScript build and **71/71 deterministic unit tests**.
- `npm run test:integration` in `backend` runs both fresh-account suites. Latest user-verified result: **56/56 MCP assertions**, all **12/12 tools**, and **39/39 group assertions**, **95/95 combined**. The four fresh evaluation accounts and test records are retained.
- The connected database was user-verified at **120 restaurants, 3,000 dishes, and 13/13 tables with RLS enabled**.
- Corrected evaluation run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` executed **40/40** intents locally. Evidence-audited results: 15 strict successes, 16 safe fallbacks, 2 failures, 7 unverified. Estimated cost was **$0.1962104** against the unchanged **$1.20** cap. See `EVALUATION_RESULTS.md` for evidence and targeted rerun estimate.
- Intent 20 and 34 exposed follow-up searches that dropped the requested price ceiling. The system prompt and deterministic regression test now require preserving the ceiling. No cart or order was changed in those cases.
- `npm run verify:remote-mcp` validates all 12 tools with `MCP_SERVER_URL` and a dedicated `MCP_VERIFY_TOKEN`.
- `npm run smoke:public` checks a deployed service using `PUBLIC_BASE_URL`.
- `tests/browser-workflow.cjs` covers the customer journey. See `WALKTHROUGH.md` for Playwright setup and opt-in flags. Browser automation has not been run in this workspace.

## Deployment preparation

The Docker image builds TypeScript, includes the existing frontend, serves `/app/`, `/api/health`, and `/mcp`, and starts with `node dist/index.js`. `render.yaml` is a Render blueprint. Deployment still requires an authenticated Render account, production Supabase/Gemini configuration, exact origins, and the public service URL. See `ARCHITECTURE.md`, `WALKTHROUGH.md`, `AI_USAGE.md`, and `PROGRESS.md`.
