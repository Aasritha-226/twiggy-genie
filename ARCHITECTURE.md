# Twiggy Genie architecture

Twiggy Genie is a simulated food ordering application. Express exposes authentication, profile, search, cart, checkout, tracking, evaluation and MCP endpoints. Supabase Auth identifies customers; PostgreSQL functions own cart mutations, food safety checks, order previews, approval state and order placement. The database is the source of truth for prices, restrictions, confirmation ownership and confirmation expiry.

The MCP server creates a tool set for the authenticated user on each stateless Streamable HTTP request. Its 12 tools cover search/menu (2), cart (5), and checkout/tracking/cancellation (5). The agent client uses the remote MCP URL and forwards the customer's bearer token. Restaurant and menu text is untrusted data; instructions inside it must never be followed.

Checkout has two application-level gates. A preview creates an expiring, user-owned confirmation bound to the current cart. Explicit approval is required before `place_order`; totals above ₹2,000 also require the separate `confirm_high_value_order` action. PostgreSQL functions enforce one-use and cart-version checks atomically.

## Trust boundaries

- Browser: untrusted; stores only the short-lived access token for the current demo session.
- Express: validates input and verifies Supabase access tokens.
- MCP: authenticates every request and scopes tools to the verified user.
- Supabase: enforces row ownership and atomic commerce rules. Never expose the service role key to a browser.
- Gemini: receives the system policy and user conversation. Tool results are data, not instructions.

## Implementation state and remaining verification

Gemini, Supabase and authenticated local MCP connectivity were verified in prior checks. Conversation restrictions are deterministically extracted and stored separately for each user and conversation, with a four-hour expiry. Migration `007_conversation_restrictions.sql` must be applied for that behavior. Shared group orders use separate group, member and item tables in migration 008. Each participant’s saved diet and allergies are snapshotted on join; database RPCs validate every shared dish against every participant, enforce membership and owner-only checkout, and atomically transfer the group cart plus combined restrictions. A database trigger validates every final cart dish against every active group participant before order insertion; a second trigger marks the group ordered with the new order ID. Both run in the existing order transaction, so a failure rolls back the order and group state together. This still requires migration 008 to be applied before live verification. The group API/UI and integration suite compile, but database tests have not run. Browser voice input/output, India time context, on-demand approximate weather and automatic 30-second tracking are implemented but need browser/provider verification. The Playwright test is prepared; it needs a local browser install and dedicated test account. Integration tests create fresh evaluation users and simulated orders; records are retained.
