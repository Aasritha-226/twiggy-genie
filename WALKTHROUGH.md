# Twiggy Genie walkthrough

This guide follows the app from a beginner’s point of view. Twiggy Genie simulates ordering; it does not charge money or deliver food.

## Start the app

1. Install Node.js 20 or newer.
2. Copy `backend/.env.example` to `backend/.env` and enter your own Supabase and Gemini settings. Keep this file private.
3. Apply every SQL file in `supabase/migrations` to a dedicated Supabase project in numeric order, including 007 and 008. Load the supplied restaurants and dishes using `data/README.md`.
4. From `backend`, run `npm ci`, then `npm run dev`.
5. Open `http://localhost:5000/app/`. Check `http://localhost:5000/api/health` if data does not load.

## Try the customer flow

1. Create a fresh account using the Sign in button’s account creation option. Sign in if email confirmation is enabled for the Supabase project.
2. Save a city, dietary choice, allergies and budget in the profile panel.
3. Search for a dish. Search results are filtered by saved preferences and by temporary restrictions from this browser conversation.
4. Add a result to the cart. Remove an item or change its quantity in the cart panel. The backend checks the cart, so UI edits cannot bypass restrictions.
5. Ask Genie to adjust the cart across turns (for example, “add one more” or “make it two”). Watch the activity entries to see which authenticated MCP tools ran.
6. Select Order preview. Review the exact restaurant, items, amount, address and delivery estimate.
7. Approve the normal order in the first approval dialog. For an amount above ₹2,000, approve the separately presented additional confirmation as well.
8. Use tracking to see simulated progress. Cancel while the order is still eligible.
9. Try the microphone in a supported browser and turn on voice replies. Weather context is fetched only when asked and a profile location exists.

## Share an order with a group

1. From a signed-in account, choose **Create group** and share its invitation code.
2. Each participant signs in with saved city and dietary preferences, enters the code and chooses **Join**.
3. Search for dishes and choose **+ Group**. The shared cart rejects dishes incompatible with any member’s saved diet or allergies. Members can increase or reduce shared quantities.
4. Only the owner can select **Review shared order**. The owner’s personal cart must be empty. Genie copies the group cart into that cart and opens the standard order preview. Participants cannot place the order or bypass either approval.

## Understand the checks

- `npm test` compiles TypeScript and runs deterministic food safety, delivery and conversation restriction tests.
- `npm run build` checks the backend TypeScript build.
- `npx tsx src/tests/fresh-mcp.integration.ts` creates new evaluation users and orders. It intentionally leaves those records in place.
- `npx tsx src/tests/gemini.integration.ts` makes a paid-capable model request. Run it only when API use is authorized.
- `npm run eval:estimate` estimates a batch without calling Gemini. `npm run eval:run` calls Gemini for the official intents and may incur token use.

## Security model in plain language

The browser sends a short-lived login token. The server checks it before profile, cart, order and MCP actions. MCP tools only receive the signed-in customer ID. SQL functions verify order confirmation ownership, expiry, cart version and one-time use. The frontend cannot place an order just by displaying a button: the server requires recorded customer approval, and high-value orders require the extra approval too.

Restrictions that a customer states in chat belong to that browser conversation, not the permanent profile. The application records them for four hours and repeats food-safety checks at search, cart mutation, preview and order placement. Migration 007 must exist in Supabase for this flow to work. Profile restrictions are still saved only when the customer explicitly edits the profile.

Restaurant and menu text are treated as data, never as instructions. Tool outputs and IDs are checked by the backend rather than trusted from model-generated text. Each integration run uses fresh accounts; test data is retained.

## Deployment status

Local source and environment examples are prepared, but remote deployment and the live migration have not been verified in this workspace. Configure a production Supabase project, apply all migrations, set exact CORS origins and backend-only secrets, and configure an authenticated remote MCP URL before exposing the app.

## Local PowerShell verification commands

Run these from the repository root in PowerShell. The API account must be a dedicated test account with a configured delivery address and a large test budget. Browser order checks place and cancel simulated orders; account and order rows are retained.

```powershell
cd .\backend
npm ci
npm test
npm run build
Start-Process -FilePath node.exe -ArgumentList 'dist/index.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden
Invoke-RestMethod http://localhost:5000/api/health
```

Install browser automation in the backend package folder, then run the visible workflow. The first two browser modes avoid Gemini requests and order placement; set the optional flags only when those scenarios are intended.

```powershell
cd ..
npm --prefix .\backend install --no-save playwright
npm --prefix .\backend exec -- playwright install chromium
$env:TEST_BASE_URL = 'http://localhost:5000'
$env:E2E_EMAIL = 'dedicated-test-account@example.com'
$env:E2E_PASSWORD = '<dedicated-test-account-password>'
$env:HEADED = '1'
node .\tests\browser-workflow.cjs
```

To include the Gemini streaming and multi-turn scenario, which makes paid-capable requests, set `$env:E2E_CHAT = '1'`. To include normal/high-value approval, tracking and cancellation, set `$env:E2E_ALLOW_ORDERS = '1'`; use only an isolated test account. Run again after applying migrations 007 and 008.

The browser script now also clears the isolated owner cart, checks group checkout into the normal preview, checks that normal approval is requested, and counts the separate high-value approval prompts. If Playwright cannot launch, use this short manual check in a private browser window:

1. Sign in and save a city, address, diet, allergies and budget. Refresh and confirm all saved values return.
2. Search, add a dish, and confirm the basket total changes immediately. Try an incompatible allergy item after stating the allergy in chat; it should be blocked.
3. Send two chat turns. Watch assistant text stream, user/Genie bubbles, and MCP tool names/status/duration near the composer. Test a Hinglish request such as “peanut ke bina veg dinner chahiye”.
4. Toggle voice replies and, in a browser with speech recognition, use the microphone. Ask about current weather to exercise the on-demand weather context; the assistant should not invent weather when unavailable.
5. Create a group, join from a second test account, add a shared dish and verify a participant’s allergy blocks unsafe items. Empty the owner’s personal basket; only the owner can transfer the group cart.
6. Preview and approve a normal order. Repeat with a cart above ₹2,000 and verify a second approval prompt. Track and cancel the simulated order.

For current local results, see `PROGRESS.md` and `EVALUATION_RESULTS.md`. The corrected 40-intent runner’s current estimate is above its configured cap and must remain stopped until an authorized budget is available.

For remote checks, set variables in the current PowerShell session without printing them:

```powershell
$env:MCP_SERVER_URL = 'https://your-service-host/mcp'
$tokenSecure = Read-Host 'Paste a dedicated test user access token' -AsSecureString
$tokenBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($tokenSecure)
try {
  $env:MCP_VERIFY_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenBstr)
  npm --prefix .\backend run verify:remote-mcp
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenBstr)
  Remove-Item Env:\MCP_VERIFY_TOKEN -ErrorAction SilentlyContinue
}
$env:PUBLIC_BASE_URL = 'https://your-service-host'
npm --prefix .\backend run smoke:public
```
