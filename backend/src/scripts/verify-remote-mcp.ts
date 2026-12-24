import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.env.MCP_SERVER_URL;
const token = process.env.MCP_VERIFY_TOKEN;
if (!url || !token) throw new Error("Set MCP_SERVER_URL and MCP_VERIFY_TOKEN in the current shell");
const client = new Client({ name: "twiggy-genie-remote-check", version: "1.0.0" });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const { tools } = await client.listTools();
  const names = tools.map(tool => tool.name).sort();
  const expected = ["search_restaurants","get_menu","view_cart","add_to_cart","update_cart_item","remove_cart_item","clear_cart","preview_order","confirm_high_value_order","place_order","track_order","cancel_order"].sort();
  const missing = expected.filter(name => !names.includes(name));
  if (missing.length || names.length !== 12) throw new Error(`MCP tool verification failed; found ${names.length}/12, missing: ${missing.join(", ")}`);
  console.log(JSON.stringify({ status: "passed", authenticated: true, tools_verified: names.length, tool_names: names }));
} finally { await client.close(); }
