# Twiggy Genie architecture

Twiggy Genie is a simulated food ordering application. Express exposes authentication, profile, search, cart, checkout, tracking, evaluation, chat, and MCP endpoints. Supabase Auth identifies customers. PostgreSQL functions own cart mutations, food safety validation, previews, approval state, and atomic order placement. The database is authoritative for prices, restrictions, confirmation ownership and expiry.

The frontend is static HTML, CSS and JavaScript served same-origin at `/app/`. The backend health check is `/api/health`; authenticated Streamable HTTP MCP is `/mcp`. Render configuration and the Dockerfile deploy both parts as one service. The root `/` remains an API response; the browser entry point is `/app/`.

## Trust boundaries

- Browser: untrusted. It stores the signed-in user's short-lived access token for this demo session.
- Express: validates input and verifies Supabase access tokens.
- MCP: authenticates each request and scopes tools to the verified user.
- Supabase: enforces row ownership and atomic commerce rules. The service key never belongs in a browser bundle.
- Gemini: receives the system policy and user conversation. Restaurant and menu text is untrusted data, not instructions.

## Customer onboarding and location

The browser uses the authenticated profile API for city, latitude/longitude, delivery address, diet, allergies and total budget. Signup opens a two-step location/preferences dialog. A returning customer with no supported city and coordinates is prompted to add one. A customer with a city but no full address can browse; the UI stops order preview until an address is saved, and the existing server/database preview checks remain authoritative.

Manual city selection uses the existing six supported city-center coordinate pairs and labels them approximate for browsing and simulated distance estimates. Browser geolocation is requested only after a user action. The returned coordinates are stored directly after the nearest supported city is identified; location outside the supported areas receives a manual city fallback. No geocoding or paid map service is used.

Search and chat are gated in the browser before they can issue location-dependent MCP calls when the city is missing. For chat, the server sends Genie a JSON profile context with saved city, dietary data, allergies, total budget and whether an address exists; it does not send the address itself. This allows the agent to use saved preferences and direct city-only customers to setup before preview.

Auth attempts remain limited to 30 per IP per 15 minutes across signup and login, plus the provider's own limits. The UI reads `Retry-After` where present. This is an in-memory limiter, so each backend process has its own counter and people sharing a public IP share the local counter.

Signup passes `APP_PUBLIC_URL` as Supabase `emailRedirectTo`. Render sets it to `https://twiggy-genie-yc4t.onrender.com/app/`; the Supabase Auth URL Configuration must allow this exact redirect. The app still requires email confirmation and asks the customer to sign in after confirming.

Food discovery shortcuts send typed filters (vegetarian, minimum spice, a ₹300 per-dish ceiling, or a 30-minute ETA ceiling) instead of natural-language text in the dish-name field. Search keeps saved location, profile diet, allergies and conversation price ceilings in force. A dish cannot exceed the saved total-order budget, and a narrower explicit per-dish ceiling still applies. Free-text search matches dish name, restaurant name, and cuisine.

## Order and group safety

Food name search canonicalizes idly/idli, biriyani/biryani, dosai/dosa, and panneer/paneer for both input and catalog text. Matching remains case-insensitive and substring based and also checks restaurant cuisine. The Find food click handler calls search without forwarding the DOM event because strict API validation rejects unknown properties. Empty states name the saved city and say saved diet, allergy and budget constraints stayed in force.

Authenticated Playwright coverage checks visible catalog cards, not only HTTP responses. The production regression trace recorded HTTP 400 with an extra isTrusted field on click and HTTP 200 with zero matches for literal idly on Enter. Current local browser regressions verify both submit paths, the spelling aliases, all four discovery filters, saved safety constraints and the explanatory empty state.

A preview creates an expiring confirmation bound to the current cart version. A separate explicit customer action records approval. Totals above ₹2,000 require an additional approval. Database placement checks ownership, expiry, current cart version and preview data inside the transaction.

Conversation restrictions are stored by user and conversation, expire after four hours, and are enforced in discovery and cart/preview paths. Group ordering is in migration 008, which is applied in the verified connected database. Group tables have RLS; service functions use pinned search paths and restricted grants. Participant diet/allergy restrictions are checked on join, item additions and final SQL order insertion. A transferred cart and confirmation are explicitly bound to a group. The owner profile lock and a partial unique index prevent competing active checkouts. Recovery invalidates old confirmations and clears only the group's own transfer.

On failed final group placement, the SQL trigger raises before order insertion. The user-verified allergy case returned HTTP 422 `ALLERGEN_RESTRICTION`; it created no order, consumed no confirmation and retained the bound cart and CHECKOUT group state.

## Verified status and remaining work

Release verification on 2026-12-27 passed **66/66 MCP assertions** and **39/39 group-order assertions**, for **105/105 combined**; all **12/12 MCP tools** were exercised. Discovery checks against the real seeded database passed for all four shortcuts, saved-budget enforcement, and normal dish/cuisine queries. The TypeScript build and **75/75 unit tests** passed. The mocked onboarding browser suite passed **9/9 scenarios** with intercepted APIs. Public root, health and frontend smoke checks returned HTTP 200. Authenticated public MCP listed **12/12 tools** and returned eight safe search results from a synthetic account. Render still serves the pre-release frontend bundle, so current frontend changes are not publicly verified. A real signup email link and authenticated public browser journey remain unverified. The database previously had 120 restaurants, 3,000 dishes and 13/13 tables with RLS enabled; all nine migrations, including 009, were applied.

Conversation restrictions are loaded by authenticated user ID and conversation UUID. Migration 009 adds independent `max_dish_price` and `max_order_total` fields to that scoped row. The per-dish limit is clamped into MCP search and menu queries and checked against cart dish prices. The order-total limit is checked before preview, additional high-value approval, and placement. Explicit user changes replace or clear only the corresponding limit; saved diet and allergen restrictions continue to merge monotonically.

The six demonstration bonus paths are voice input, spoken replies, Hinglish restriction handling, India time/weather context, group ordering, and simulated order tracking/cancellation. Backend and previous focused browser evidence cover several paths; voice/time/weather device checks remain partial. The public service health/frontend is reachable, but the current source changes have not yet been deployed and authenticated public MCP is not verified. Integration-created users and test records are retained by design.
