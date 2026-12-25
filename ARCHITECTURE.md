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

## Order and group safety

A preview creates an expiring confirmation bound to the current cart version. A separate explicit customer action records approval. Totals above ₹2,000 require an additional approval. Database placement checks ownership, expiry, current cart version and preview data inside the transaction.

Conversation restrictions are stored by user and conversation, expire after four hours, and are enforced in discovery and cart/preview paths. Group ordering is in migration 008, which is applied in the verified connected database. Group tables have RLS; service functions use pinned search paths and restricted grants. Participant diet/allergy restrictions are checked on join, item additions and final SQL order insertion. A transferred cart and confirmation are explicitly bound to a group. The owner profile lock and a partial unique index prevent competing active checkouts. Recovery invalidates old confirmations and clears only the group's own transfer.

On failed final group placement, the SQL trigger raises before order insertion. The user-verified allergy case returned HTTP 422 `ALLERGEN_RESTRICTION`; it created no order, consumed no confirmation and retained the bound cart and CHECKOUT group state.

## Verified status and remaining work

The latest user-verified integration baseline passed **56/56 MCP assertions** and **39/39 group-order assertions**, for **95/95 combined**; all **12/12 MCP tools** were exercised. Current local build and unit tests pass at **73/73**, and the mocked onboarding browser suite passes nine scenarios. The integration baseline was not rerun after onboarding changes. The user verified 120 restaurants, 3,000 dishes and 13/13 database tables with RLS enabled. All nine migrations, including 009, are applied.

Conversation restrictions are loaded by authenticated user ID and conversation UUID. Migration 009 adds independent `max_dish_price` and `max_order_total` fields to that scoped row. The per-dish limit is clamped into MCP search and menu queries and checked against cart dish prices. The order-total limit is checked before preview, additional high-value approval, and placement. Explicit user changes replace or clear only the corresponding limit; saved diet and allergen restrictions continue to merge monotonically.

The six demonstration bonus paths are voice input, spoken replies, Hinglish restriction handling, India time/weather context, group ordering, and simulated order tracking/cancellation. Backend tests cover Hinglish safety, groups and tracking. Browser checks for voice/time/weather are prepared but not run. No public service, public URL, or remote MCP endpoint has been verified. Integration-created users and test records are retained by design.
