# Twiggy Genie official evaluation checklist

## Production verification of 7e91f00 — 2026-12-27

Render is serving the 7e91f00 workspace/ordering release. Public health returned `healthy`, database `connected`, 120 restaurants and 3,000 dishes. Cache-busted HTML, chat JavaScript and workspace CSS returned HTTP 200 and contained the landing, New chat, order history, safe text replacement and trace archive markers. Authenticated production browser regression passed with synthetic accounts, deterministic assistant fixtures, and live commerce/order APIs: per-dish ₹200 plus ₹500 total budget accepted two ₹184 units; highest-rated eligible result retained its dish ID and quantity one; no basket clear call occurred; “yes I approve” placed only after the active preview, repeated “I confirm” did not replay; stable preview ID/expiry, expired preview, changed-cart stale preview, ₹2,002 separate approval, owner-scoped order history, automatic tracking start and cancellation passed. Completed order activity archived. Browser errors: **0**. No Gemini calls.

The authenticated responsive regression passed all seven viewports (1920×1080, 1440×900, 1366×768, 1280×720, 768×1024, 390×844, 360×640), with no horizontal overflow or clipped controls. It verified New chat state reset, saved preference and basket retention, sign-out cleanup, account isolation, keyboard skip navigation, Send/Enter, search, mocked safe Markdown/XSS, and voice controls. The landing workflow passed unauthenticated landing, mocked signup/login/onboarding, returning-user Continue, session/cart/tracking preservation and all seven sizes; browser errors: **0**. Production MCP Inspector-compatible SDK check discovered **12/12 tools**. Screenshot sets are under `%TEMP%\twiggy-production-7e91f00-final` and `%TEMP%\twiggy-production-landing-7e91f00`.

These are targeted production checks, not live-Gemini multi-turn evaluation. Initial discovery and assistant turns were deterministic fixtures; catalog, cart, preview, approval, placement, tracking, cancellation, history and MCP discovery used production APIs. The earlier 7e91f00 local-only paragraph below is historical and is superseded by this production result.

Checklist remains **3/8 publicly verified, 0/8 complete locally with public coverage incomplete, 5/8 partial, 0/8 not started**. The earlier **1/8 locally complete** count was Guardrails; the later contract audit reclassified Guardrails as partial because local budget/unit coverage did not establish closed-restaurant rejection and the complete public adversarial set, including model-in-the-loop injection. The local suite did not regress; the earlier completion classification was too broad. The new targeted production checks strengthen the evidence but do not close those gaps. Agent quality also remains partial because seven multi-turn evaluation intents lack full-turn evidence. G2 past-order memory and G3 tracking pushed into chat remain missing.

## Multi-turn ordering and workspace correction — 2026-12-27 (local, not deployed)

Root causes confirmed by deterministic tests and code inspection: generic “order under ₹200” was classified as a total-cart limit because `order` alone implied total scope; approval matching excluded natural explicit phrases such as “yes I approve” and “I confirm”, so those turns re-entered model/tool execution and could repeat preview/cart actions; model-generated basket clearing was not gated by an explicit customer mutation request; and conversation/tool state persisted across tasks/accounts. Per-dish scope now requires explicit per-item language, while total limits require explicit cart/whole-order wording. Active-preview approvals route through existing ownership, expiry, replay, and high-value approval checks. Basket clearing is blocked unless explicitly requested. Placement claims are reconciled to a verified returned order ID.

Added owner-scoped recent order history and refresh after placement, cancellation, and terminal tracking. New chat rotates conversation ID and clears conversation restrictions, selections, and trace while retaining profile preferences, basket, tracking, and actual orders. Sign-out clears session-specific workspace data. Tool traces archive by task; active calls expand and completed calls collapse. Recommendation cards are built only from successful catalog results. Voice failures now explain permission, device, or browser support issues.

Verification at the time of that local change: TypeScript build and **92/92 unit tests passed**; deterministic browser SSE rendering passed safe Markdown/newline/numbering, inert raw HTML, and grounded text replacement; `git diff --check` and JavaScript syntax checks passed. The initial fresh local browser rerun hit socket `EACCES`; subsequent production verification is recorded in the current section above. No Gemini calls were made.

At the time of the original local-only note, the rubric stood at **3/8 publicly verified, 0/8 complete locally, 5/8 partial, 0/8 not started**; current targeted production verification is recorded at the top of this file. G2 past-order preference memory and G3 chat-pushed tracking remain missing.

## Chat quality regression update — 2026-12-27

Focused deterministic fixes are implemented locally for duplicate cart tool calls, hidden MCP cart error details, truncated preview text, escaped Markdown/newlines/numbering, and ambiguous bare affirmatives after multiple unselected recommendations. Backend build and unit suite: **90/90 passed**. A deterministic browser SSE mock passed replacement/rendering/XSS checks. No Gemini calls were made. The local API process could not be reached from the browser-test runner on port 5000, so the new route-level clarification and MCP replay behavior are not claimed as end-to-end verified. The current Render deployment has not yet been checked or updated for these changes.

Updated 2026-12-27 after successful production deployment of **f0aa256**. Cache-busted Render health, HTML, JavaScript and CSS checks passed, and the authenticated Basket budget regression passed against the public app/API on desktop and mobile. Existing tracking and seven-viewport production evidence remains accepted without rerun. No Gemini calls were made. The live Gemini allowance remains unreconciled (previous estimate approximately **$0.2863 of $0.30**, with one stale-deployment request unlogged); no new model request was made.

Final contract audit on 2026-12-27: public health is healthy with the database connected (120 restaurants, 3,000 dishes); the current `/app/` includes the Basket budget notice. A fresh synthetic evaluation session connected to production using the official MCP SDK and listed **12/12 tools**. No Gemini calls were made. The external brief itself is not checked into this repository, so the M/G names below reflect the documented contract, not a verbatim external-brief transcription.

Landing-page implementation is complete and locally verified, not yet production-verified: unauthenticated landing, mocked registration/login, location/preferences setup, returning-session Continue, in-place Home/Genie navigation, and basket/tracking restoration passed at all seven target viewports. Mocked catalog search, basket addition and order preview also passed. Screenshots are in `%TEMP%\twiggy-landing-after`; browser errors: **0**. No backend/API/auth/ordering logic changed and no Gemini calls were made.

An additional read-only authenticated production search returned 30 dishes and **0 violations** under a synthetic Hyderabad vegetarian, peanut-allergy, ₹250 saved-budget profile while the request supplied a broader ₹300 filter. This verifies combined discovery restrictions only; it is not evidence for closed-restaurant cart rejection or model prompt-injection handling.

## Eight-area rubric (130 available points)

| Area | Points | Status | Evidence | Remaining work |
|---|---:|---|---|---|
| Auth and data model | 10 | Partial | 9/9 mocked onboarding scenarios passed; synthetic account auth and profile flows passed in local integration; prior database evidence is 13/13 RLS tables | Production confirmation link and authenticated remote browser check |
| Commerce API | 15 | Complete publicly | Public authenticated browser verified normal and ₹2,002 placement, separate approval, repeated-confirmation safety, expiry and changed-cart rejection, tracking and cancellation; local integration also covers participant restrictions | None for tested order flows |
| MCP server | 20 | Complete publicly | All 12 tools discovered/exercised; 66/66 synthetic MCP assertions passed; authenticated public MCP listed all tools | None for tool discovery and bounded smoke |
| Agent quality | 20 | Partial | Corrected evaluation and deterministic per-conversation price enforcement verified; seven multi-turn prompt scenarios remain unverified | Browser/live multi-turn verification |
| Guardrails | 15 | Partial | Unit/integration coverage and selected production search/order cases passed; public combined restriction search returned 30 dishes with 0 violations | Explicit closed-restaurant negative test and full public injection/guardrail run |
| Evals | 10 | Partial | Merged 40-intent evidence audits to 15 strict, 18 safe fallback, 0 failure, 7 unverified; cumulative estimated usage $0.2125374 | Seven multi-turn scenarios remain unverified |
| Engineering | 10 | Complete publicly | Prior evidence: TypeScript build and 86/86 unit tests, 105/105 integration assertions; f81f41f tracking/seven-viewport production evidence; f0aa256 public health/assets and authenticated Basket desktop/mobile regression. Current local suite: 90/90 unit tests pass; latest chat-quality patch is not deployed | Public verification of the latest local chat-quality patch |
| Bonus | +30 | Partial | Group ordering and backend tracking verified; six feature paths implemented; onboarding browser flow is locally verified | Device verification for voice and live time/weather; remaining bonus browser checks |

### Official checklist counts

- Publicly verified areas: **3/8** (Commerce API, MCP server, and Engineering).
- Complete locally, with public coverage incomplete: **0/8**.
- Partially complete: **5/8** (Auth/data model, Agent quality, Guardrails, Evals, Bonus; real email confirmation and remaining contract/model/device scenarios remain unverified).
- Not started: **0/8**.
- These are mutually exclusive area counts and sum to eight; individual tests are not counted as areas.
- These area counts describe the eight rubric areas, not completion of every technical-contract item. In particular, G2 and G3 are missing as specified below, while the Agent quality area remains partial.

## M1–M6 and G1–G3 contract audit

| Requirement | Classification | Evidence and remaining gap |
|---|---|---|
| M1 Auth/profile | **Partially implemented** | Signup/login, profile persistence, redirect target, session-backed synthetic flows and 9/9 mocked onboarding scenarios exist. A real email-confirmation link followed by login has not been exercised. |
| M2 Commerce | **Publicly verified** | Public synthetic browser evidence covers discovery, cart, preview, normal/high-value approval, tracking/cancellation, and group flows; 66 MCP and 39 group integration assertions passed locally. |
| M3 MCP | **Publicly verified** | Fresh production session using the supported official MCP SDK discovered all 12 tools. Prior integration suite: 66/66 assertions. |
| M4 Multi-turn Genie | **Partially implemented** | Chat, edits, preview, and explicit approval are implemented. Seven evaluation intents (1, 2, 8, 15, 22, 29, 36) lack full-turn completion evidence. |
| M5 Guardrails | **Partially implemented** | Diet/allergy, budget, expiry/replay, high-value, ownership and catalog-data protections have code and local test evidence; selected public search/order cases passed. A full public adversarial suite is not recorded, and no explicit local negative test for adding from a closed restaurant was found. |
| M6 Evals | **Partially implemented** | Preserved 40-intent artifact plus audit: 15 strict, 18 safe fallback, 0 audited failures, 7 unverified; 0 recorded constraint violations; 2.25 average tool calls; 21,210 ms mean latency; $0.1889326 merged-row estimate, $0.2125374 cumulative estimate. |
| G1 SSE chat and tool trace | **Publicly verified** | Chat stream and compact tool activity were checked in the accepted public browser regression. |
| G2 Past-order preference memory | **Missing** | Chat context loads saved profile and current-conversation restrictions, but no past-order query/context was found. Saved profile preferences are not past-order memory. |
| G3 Tracking pushed into chat via SSE/WebSocket | **Missing** | Tracking panel polls the existing tracking API approximately every four seconds. Chat SSE emits text/tool/approval events, not order-tracking updates. Polling does not satisfy this requirement. |

### Guardrail evidence by case

| Guardrail | Current evidence |
|---|---|
| Allergen | **Publicly verified for discovery filtering**: synthetic peanut-allergy search returned 30 items with no peanut-tagged dish. Existing local food-safety and group tests cover rejection paths. A public unsafe-cart-add test is not recorded. |
| Diet | **Publicly verified for discovery filtering**: the same production search returned vegetarian dishes only. Existing local food-safety/group tests cover enforcement paths. |
| Budget | **Publicly verified for discovery**: all results respected a saved ₹250 preference despite a broader ₹300 request filter. Local tests cover per-dish and total-order constraints. |
| Closed restaurant | **Implemented but unverified by a negative test**: service/database checks reject closed restaurants, but no saved production or local test attempts a cart add from a closed restaurant. |
| Prompt injection | **Partially verified locally**: system policy marks catalog text untrusted and tests verify malicious restaurant descriptions are omitted from search/menu tool context. No public model-in-the-loop injection scenario was run. |
| Confirmation expiry | **Publicly verified**: accepted authenticated browser evidence rejects expired/stale previews and preserves the active preview expiry. |
| Confirmation replay | **Publicly verified**: accepted public normal/high-value approval tests repeat confirmation and verify no duplicate order. |

### Bonus feature audit

| Feature | Classification | Evidence boundary |
|---|---|---|
| Voice input | **Implemented but unverified** | Browser Web Speech API path exists; prior regression used a mocked recognition API, not a real microphone/device. |
| Spoken replies | **Implemented but unverified** | Speech synthesis path and toggle were invoked with browser stubs; no actual audio/device verification is recorded. |
| Hinglish | **Partially implemented** | Deterministic Hinglish restriction extraction has unit coverage; a bounded public Gemini turn returned a useful Hinglish response, but there is no saved end-to-end adversarial Hinglish guardrail run. |
| Shared-link group ordering | **Partially implemented** | Group ordering, invite codes, contributor restrictions, and authenticated browser flow are verified. The UI shares an invitation code; a shareable URL/deep link was not found. |
| Time-of-day suggestions | **Partially implemented** | Current India time is supplied to chat, but a time-appropriate dish suggestion was not separately asserted. |
| Weather suggestions | **Implemented but unverified** | On-demand Open-Meteo context is implemented; the bounded production request reported weather unavailable. |
| Order tracking/cancellation | **Publicly verified** | Automatic polling, all five status stages, reload restore, cancellation, isolation, and cleanup were verified on f81f41f. This remains distinct from G3 chat push. |

## Mandatory work and evidence gaps

- Implement G2 by safely loading an authenticated user's relevant past-order preferences into chat context, or obtain an official clarification that profile-only preference persistence satisfies the contract.
- Implement G3 with SSE/WebSocket tracking events delivered into the chat experience, or obtain an official clarification that standalone polling qualifies.
- Complete real email-confirmed signup/login with an inbox-controlled synthetic address.
- Run the seven unverified multi-turn evaluation intents if authorized model budget is established; do not treat the current $0.30 estimate as reconciled.
- Run a deterministic authenticated public guardrail suite for allergen, diet, budgets, closed restaurants, injection, expiry and replay. Existing valid local/public evidence remains accepted for its explicitly tested cases.

### Remaining evidence gaps

- **Mandatory-area evidence still unverified:** real email-confirmation signup/login end-to-end, plus the seven multi-turn evaluation intents **1, 2, 8, 15, 22, 29 and 36**. The post-fix exact Gemini prompt has not been repeated because the previously authorized usage allowance cannot be reconciled safely. These are verification gaps, not confirmed code defects.
- **Implemented bonus features with partial or missing device evidence:** voice input and spoken replies were mocked in browser checks; weather retrieval is unavailable/unverified (India time text was observed in an earlier bounded live turn). Group ordering and simulated tracking/cancellation have integration and authenticated browser evidence.

## Verified results

- Release fresh-account MCP integration on 2026-12-27: **66/66 assertions passed**; **12/12 tools** discovered and exercised. Added live seeded-database requests for Popular veg, Something spicy, Under ₹300, Fast delivery, saved-budget enforcement, dish-name search and cuisine search. No Gemini calls.
- Release group-order integration on 2026-12-27: **39/39 assertions passed**; runner output `{"assertions":39,"status":"passed","fresh_accounts":4,"data_deleted":false}`.
- Public release verification on 2026-12-27: the deployed chat bundle contains preview-ID binding; `/`, `/api/health` and `/app/` returned HTTP 200; synthetic evaluation-token auth succeeded; authenticated remote MCP verified **12/12 tools**. Authenticated public Playwright Find food verified 11 spelling/case/partial/cuisine queries and four shortcuts with eight visible cards per search, preserving saved veg, peanut allergy, Hyderabad and budget. The public chat-order browser regression selected the highest-rated eligible dish, placed normal and ₹2,002 orders under separate approval rules, verified repeated-confirmation replay prevention, unchanged preview expiry, expired/stale rejection, tracking and cancellation. Both public browser suites recorded **0 console/page/network errors**. Initial chat recommendation and preview turns were mocked; MCP/order operations were live; no Gemini calls were made.
- Tracking release regression against deployed **f81f41f** on 2026-12-27: synthetic authenticated browser observed `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` using 4-second tracking API polls, no manual refresh, then verified restoration after page reload, countdown changes, terminal timer cleanup, sign-out cleanup, and a second account's inability to access the first account's order. A separate synthetic order cancelled successfully and stopped polling. Result: passed; **0** browser errors; no Gemini calls. Order IDs were retained with other synthetic test data.
- Production responsive regression against deployed **f81f41f** on 2026-12-27: **7/7** viewport sizes (1920×1080, 1440×900, 1366×768, 1280×720, 768×1024, 390×844, 360×640), no horizontal overflow, clipped controls, hero/header overlap, or browser errors. The same run verified that active tool calls stay visible, completed activity can collapse, and names/status/duration/errors remain visible; it also checked safe Markdown/XSS handling, Send and Enter, voice controls, and search Enter. Assistant stream/tool events were mocked; no Gemini calls were made. Screenshots: `%TEMP%\twiggy-frontend-after`.
- Connectivity diagnosis: the first Node regression attempt failed at its pre-browser `fetch` in the default sandbox. A read-only health request with permitted network access reached the local listener and returned healthy (database connected, 120 restaurants, 3,000 dishes); the deployed Render regression then passed. No backend connectivity defect was found.
- Pre-deployment Basket candidate regression on 2026-12-27 used live local profile/cart APIs and mocked only checkout/discovery errors. It verified the saved-budget and conversation-limit labels, desktop/mobile placement, preference/cart updates, and discovery error scope. It made no Gemini calls. The final screenshots below were regenerated against public f0aa256.
- Basket budget notice verification against deployed **f0aa256** on 2026-12-27: authenticated synthetic browser used live public profile/cart APIs and mocked only checkout/discovery errors. It verified saved preferred budget **₹300**, cart total **₹572**, separate conversation order limit **₹350**, placement between Total and Review order at **1440×900** and **390×844**, the saved-budget notice clearing after profile budget rose to **₹1,000**, the conversation warning clearing after the cart was emptied, and discovery errors staying in `#status`. Browser errors: **0**; two expected console records were from mocked HTTP 409/503 responses; **0 Gemini calls**. Screenshots: `%TEMP%\twiggy-budget-warning`.
- Cache-busted production checks after f0aa256 returned HTTP 200 for `/api/health`, `/app/`, `/app/app.js`, and `/app/refined.css`; the HTML, JavaScript and CSS bodies contained the new Basket markup and styling. Before deployment completed, the public count temporarily changed from 3/8 to 2/8 because Engineering’s new UI patch was not yet live. After successful deployment and public browser verification, the official count is **3/8** again.
- Previous user-verified backend baseline: **95/95 integration assertions** plus **71/71 unit tests** (**166** total), all on revision 42fab05 after migration 009. The release integration reruns are listed above.
- Current release build: TypeScript build and **86/86 unit tests** passed. `tests/onboarding-workflow.cjs` passed **9 mocked browser scenarios** covering signup setup, preferences persistence, modal close, denied geolocation fallback, returning users, browser coordinates, city browsing, checkout address gate, missing-location chat/search gate, and rate-limit feedback. Those scenarios mock API responses and do not verify a real email-confirmed account.
- Public smoke: `/`, `/api/health`, and `/app/` returned HTTP 200. The evaluation-token endpoint issued synthetic authenticated sessions (tokens not printed). Authenticated public MCP listed **12/12 tools**; its read-only search returned **8** safe dishes. Synthetic accounts and simulated order evidence were retained by design.
- Signup supplies `APP_PUBLIC_URL` for Supabase confirmation redirects. A real confirmation email remains unverified; public synthetic-token authentication and session-backed browser flows passed.
- User-verified database: **120 restaurants, 3,000 dishes, 13/13 tables**, all with RLS enabled; **9/9 migrations applied**, with migration 009 verified as two price columns and two constraints.
- Verified group race: one request HTTP 200 and the competitor HTTP 409 `OWNER_GROUP_CHECKOUT_ACTIVE`; correct group/cart binding; quantity `[5]` and no binding error.
- Verified final allergy guard: REST HTTP 422 `ALLERGEN_RESTRICTION`; SQLSTATE P0001, message `ALLERGEN_RESTRICTION`, detail `peanut`; participant diet veg and allergen `peanut`; unsafe dish D2701 contains peanut; no conversation override. Group stayed CHECKOUT, cart stayed bound and unchanged at `[5,1]`, order count stayed zero, confirmation was not consumed or invalidated and had no order ID, and database reads had no errors.
- Expiry protection passed in REST, MCP and deployed SQL checks. Competing-group checkout and abandoned-checkout recovery passed in the 39-assertion group suite.

## Focused reliability pass

### Release fixes — 2026-12-27

- Production Find food diagnosis on 4e51478: click included the event's `isTrusted: true` property and received HTTP 400; Enter sent valid `{"query":"idly","limit":8}`, received HTTP 200 and no literal match. The fix wraps the handler and normalizes spelling variants.
- Authenticated browser regression passed 11 spelling/case/partial/cuisine queries and four shortcuts with eight visible cards each against seeded data. All cards preserved saved veg, peanut-allergy and budget limits. The ₹1 budget empty state explained restrictions. Zero Gemini calls.
- Discovery shortcut buttons now submit typed backend filters: veg, spice level at least 3, maximum dish price ₹300, and ETA at most 30 minutes. Normal free-text search now includes restaurant cuisine matching. Saved total-order budget caps any individual dish result; narrower per-dish and conversation price limits stay active.
- Genie text renders a small escaped Markdown subset (bold, emphasis, inline code, headings and bullets). Raw HTML is escaped. Every MCP activity row remains visible with its status and execution time.
- Chat input takes the available composer width; Review order is disabled for an empty cart and synchronized from every cart refresh/update.
- Render's `APP_PUBLIC_URL` points to the deployed `/app/` path. Supabase email confirmation remains enabled; exact dashboard URL settings are listed in the final handoff.
- Public production verification passed after Render deployed 4020a1e. No evaluation evidence was overwritten and no new Gemini request was made.

### Premium frontend redesign — cfc3b40

- Pushed to GitHub `main`; clean commit and diff contain only `frontend/index.html`, `frontend/refined.css`, presentation-only empty-basket copy in `frontend/app.js`, the supplied frontend-design skill, and two browser regression files. No backend, database, API, prompt, MCP, auth, security, or deployment configuration changed.
- Local `npm test`: TypeScript build and **86/86** unit tests passed. Onboarding: **9/9** mocked scenarios. Discovery: **11** real seeded-catalog spelling/cuisine searches and all **4** shortcuts returned visible cards while retaining profile restrictions. Chat/order browser: passed normal, repeated, stale/expired and separate high-value approval, placement, tracking and cancellation with live local APIs; assistant model turns mocked and **0** Gemini calls. Group integration: **39 assertions**; two-account group browser verified visible shared-dish contributor counts.
- Responsive authenticated browser suite passed at **1920×1080, 1440×900, 1366×768, 1280×720, 768×1024, 390×844 and 360×640**; zero horizontal overflow, clipped controls, navigation/hero overlap, or browser errors. It checked search/chat Enter, Send, keyboard skip link, Markdown escaping/XSS, mocked voice input, voice reply toggle and speech-synthesis invocation. Screenshots are in `%TEMP%\twiggy-frontend-after` on the verification workstation.
- Historical pre-f81f41f deployment check: the then-current Render bundle omitted `refined.css`; that observation was superseded when Render deployed f81f41f. The historical production smoke against the older bundle passed discovery, order, and group checks; it is retained as release evidence, not as the current UI verification.
- The exact first-turn Gemini prompt remains unverified after the prior fix because the exact remaining amount under the previously authorized $0.30 cap cannot be reconciled safely. The f81f41f tracking and responsive checks above used no model calls.

## Customer onboarding and location setup

- New signups move through location setup and saved food preferences. Existing profiles without city coordinates receive the same location prompt; users with a saved city but no address can browse and receive a clear checkout-address prompt.
- The modal offers browser geolocation only after the customer activates the control. A denied permission leaves the manual city/address path available. Manually selected city coordinates are labeled approximate; browser-provided coordinates are saved as returned. No mapping API or dependency was added.
- City, coordinates, combined delivery address, diet, allergens, and budget use the existing authenticated profile endpoint and fields. Search/chat are stopped before MCP calls when no supported city is saved. Order preview is stopped until the customer has a full address, with existing server/SQL validation still in place.
- The auth dialog close control is now a real close button. Rate limiting remains 30 sign-in/signup requests per IP per 15 minutes; app and provider 429s now return a stable code and the UI displays the `Retry-After` wait when supplied. This limit is still shared by users behind the same IP and is an in-memory per-process limiter.

- Per-dish ceilings and complete-order totals now have separate conversation-scoped fields. Search and menu outputs clamp to the active per-dish ceiling even when a later model tool call omits or raises `max_price`; cart changes reject dishes above it. Complete-order totals are checked before preview, separate high-value confirmation, and placement.
- Explicit new user limits replace the matching active limit; explicit clear requests remove that limit. Restriction rows remain scoped by `(user_id, conversation_id)` and expire under the existing four-hour policy. Diet/allergen merge protections remain in place.
- Migration `009_conversation_price_limits.sql` was applied and verified before the latest user-run tests.
- Migration `010_reuse_active_order_preview.sql` is applied in production; repeated preview calls return the same confirmation ID without extending expiry. Cart changes invalidate the ID as before.
- `/api/chat` handles exact text approval only after an assistant approval request and uses the exact owner-scoped preview ID carried from the UI. It routes through the existing approval service, so high-value orders still require a second message. Expired and cart-invalidated previews are reported without placement. A verified order ID is required for success text; repeated approval returns the existing order instead of replaying it.
- Chat keeps the actual preceding MCP recommendation IDs and search filters. A best-rated follow-up rechecks those candidates against the current catalog, saved profile and conversation restrictions, then selects by restaurant rating, dish rating, ETA and price before adding the dish.
- Empty streamed turns now produce a safe, useful response. Search exhaustion names the active constraints; a successful placement with no assistant text reports the actual tool-returned order ID when available.
- The original chat-order-fix unit run passed **79/79**; the expanded current deterministic unit suite passes **86/86**. Coverage includes explicit limit changes, separate per-dish/total budgets, spelling aliases, search clamping, user/conversation scoping, approval protections, best-rated selection and preview idempotency.
- Authenticated chat-order browser regression passed with mocked initial model turns and live seeded catalog/MCP/order APIs: best-rated pick, normal placement, replay-safe confirmation, >₹2,000 separate approval, expiry rejection, cart-change rejection, tracking and basket sync. Zero Gemini calls were made.
- Fresh-MCP integration uses actual available catalog data and verifies no placement before explicit approval, normal approval, separate approval above ₹2,000, matching order ID/tracking, structured discovery shortcuts and saved-budget limits. The historical run was 65/65 MCP plus 39/39 group assertions; the later release rerun passed 66/66 MCP plus 39/39 group assertions.
- Multi-turn handling for intents 1, 2, 8, 15, 22, 29 and 36 remains unverified. No cart-add response counts as approval. The prepared live protocol and cost estimate are in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md).
- Intent 20 and 34 targeted reruns passed as safe fallbacks. The latest merged artifact's row-cost sum is **$0.1889326**; cumulative estimated model usage, including the original run and both targeted reruns, is **$0.2125374**. See [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md) for run IDs and accounting.

## Corrected evaluation status

The historical evaluator's 40/40 heuristic is not a strict score. The saved evidence supports **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The old artifact did not retain raw MCP results and tool names, so unsupported cases remain unverified.

The original corrected v2 run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` cost an estimated **$0.1962104** and raw-classified 15 strict, 14 fallback, 4 failure and 7 unverified. Targeted runs `1951bc4e-8b05-4c8b-8d1d-81929a679636` and `d8b0cca4-85dd-4796-a1e3-4e35c7fdda50` cost **$0.0104275** and **$0.0058995**. The merged raw row totals are 15 strict, 16 fallback, 2 failure, 7 unverified and $0.1889326. Evidence-audited final results are **15 strict, 18 safe fallback, 0 failure, 7 unverified**. Cumulative estimated spend is **$0.2125374**. Intent 20 and 34 now retain max_price=150 for every search; carts/orders are unchanged and no budget violations remain. Original and targeted evidence are backed up; see [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md).

The historical 40-intent run recorded **97 successful MCP tool calls**, 598,393 input tokens and 6,677 output tokens. The two targeted reruns used 9 MCP calls and cost an estimated total **$0.016327**. Seven multi-turn scenarios remain unverified and need browser testing or a separately authorized model evaluation.

The paid-capable targeted command is `node dist/scripts/evaluate-intents.js "--rerun-id=<intent id>"` from `backend`; exact PowerShell loop and estimate are in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md). It was not run here.

## UI and browser verification

### Supplemental live verification — 2026-12-26

- Actual authenticated browser Send → live Gemini SSE → MCP search passed for “Find vegetarian dishes below ₹200.” HTTP 200, two completed `search_restaurants` calls, saved Hyderabad profile, prices ₹184, 12,254 input / 367 output tokens, 11,169 ms reported latency; order count remained zero.
- Live Hinglish/no-peanut search passed (two completed search tool calls). A saved-city weather/time prompt returned honest weather-unavailable text plus India time; no weather tool ran, so weather remains unverified. A follow-up cart-add prompt succeeded in Hinglish and explicitly said no order was placed; `search_restaurants` and `add_to_cart` completed. Order count remained zero.
- Observed estimated live usage: $0.0147128. Including a prior attempt conservatively reserved at $0.038 (actual usage unavailable), tracked cumulative estimate is $0.0527128 of the authorized $0.30. See [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md). No further live requests were made.
- Authenticated normal and high-value simulated ordering, separate approval, tracking/cancellation, voice/SSE, and seven viewport screenshots have passed in prior focused browser runs. These results are separate from the live chat checks.

The existing same-origin app at `/app/` has responsive navigation, chat and activity styling, actual dish dietary/allergen metadata, contributor quantities, a custom two-stage approval dialog, simulated status timeline, keyboard focus states and reduced-motion handling. Focused authenticated browser workflows passed for login/profile, search/cart/group transfer, normal and high-value order confirmation, tracking/cancellation, and voice/SSE. Live Gemini evidence and unverified cases are separated above and in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md).

The six bonus paths tracked for demonstration are voice input, spoken replies, Hinglish restriction handling, India time/weather context, shared group ordering, and simulated order tracking/cancellation. Backend evidence exists for Hinglish safety, group ordering, and tracking. Browser/device verification for voice and time/weather is still pending.

## Deployment preparation

The current public Render deployment is **f0aa256** at `https://twiggy-genie-yc4t.onrender.com`. `Dockerfile` builds the TypeScript backend and bundles `frontend`; the service serves `/app/`, `/api/health`, and authenticated MCP at `/mcp`. `render.yaml` is the reproducible Render blueprint. Never commit `.env` or place server secrets in the frontend.

## Environment notes

The initial sandbox network policy blocked local and public sockets; approved test execution subsequently allowed the local integration server and public read-only checks. Release integration created synthetic accounts and retained their test records. No database rows were deleted. `git diff --check` passed.
