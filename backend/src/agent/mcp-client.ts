
import { Client } from
    "@modelcontextprotocol/sdk/client/index.js";

import { StreamableHTTPClientTransport } from
    "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { fetchWithTimeout } from "../utils/fetch-timeout.js";


// =====================================================
// CREATE AUTHENTICATED MCP CLIENT
// =====================================================

export async function createGenieMcpClient(
    accessToken: string,
    conversationId?: string
): Promise<Client> {

    if (!accessToken.trim()) {
        throw new Error(
            "Authentication token is required"
        );
    }

    const serverUrl =
        process.env.MCP_SERVER_URL ||
        "http://localhost:5000/mcp";

    const client = new Client({
        name: "twiggy-genie-agent",
        version: "1.0.0",
    });

    const transport =
        new StreamableHTTPClientTransport(
            new URL(serverUrl),
            {
                requestInit: {
                    headers: {
                        Authorization:
                            `Bearer ${accessToken}`,
                        ...(conversationId ? { "X-Genie-Conversation-Id": conversationId } : {}),
                    },
                },
                fetch: (input, init) => fetchWithTimeout(input, init, 15_000),
            }
        );

    try {

        await client.connect(transport);

        return client;

    } catch (error) {

        await client.close().catch(() => {});

        throw error;
    }
}


// =====================================================
// DISCOVER AVAILABLE MCP TOOLS
// =====================================================

export async function discoverMcpTools(
    client: Client
) {

    const tools = [];

    let cursor: string | undefined;

    do {

        const result = await client.listTools(
            cursor ? { cursor } : undefined
        );

        tools.push(...result.tools);

        cursor = result.nextCursor;

    } while (cursor);

    return tools;
}


// =====================================================
// EXECUTE MCP TOOL
// =====================================================

export async function executeMcpTool(
    client: Client,
    toolName: string,
    args: Record<string, unknown> = {}
) {

    const result = await client.callTool({
        name: toolName,
        arguments: args,
    });

    return {
        success: result.isError !== true,
        data: result.structuredContent ?? null,
        content: result.content,
    };
}


// =====================================================
// CLOSE MCP CONNECTION
// =====================================================

export async function closeGenieMcpClient(
    client: Client
): Promise<void> {

    await client.close();
}
