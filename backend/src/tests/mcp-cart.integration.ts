
import { Client } from
    "@modelcontextprotocol/sdk/client/index.js";

import { StreamableHTTPClientTransport } from
    "@modelcontextprotocol/sdk/client/streamableHttp.js";

import assert from "node:assert/strict";

import { cartSnapshotSchema } from
    "../services/cart.service.js";


async function main() {

    const token = process.env.MCP_TEST_TOKEN;

    if (!token) {
        throw new Error("MCP_TEST_TOKEN is missing");
    }

    const client = new Client({
        name: "twiggy-integration-client",
        version: "1.0.0",
    });

    const transport = new StreamableHTTPClientTransport(
        new URL("http://localhost:5000/mcp"),
        {
            requestInit: {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            },
        }
    );

    let passed = 0;

    function pass(message: string) {
        passed++;
        console.log(`PASS ${passed}: ${message}`);
    }

    async function callCart(
        name: string,
        args: Record<string, unknown> = {}
    ) {
        const result = await client.callTool({
            name,
            arguments: args,
        });

        assert.notEqual(
            result.isError,
            true,
            JSON.stringify(result.content)
        );

        return cartSnapshotSchema.parse(
            result.structuredContent
        );
    }

    try {

        // TEST 1: Connect to MCP

        await client.connect(transport);

        pass("MCP client connected successfully");


        // TEST 2: Discover all five cart tools

        const discovered = await client.listTools();

        const names = discovered.tools.map(
            tool => tool.name
        );

        console.log("Discovered tools:", names);

        const requiredTools = [
            "view_cart",
            "add_to_cart",
            "update_cart_item",
            "remove_cart_item",
            "clear_cart",
        ];

        for (const name of requiredTools) {
            assert.ok(names.includes(name));
        }

        pass("All five cart tools discovered");


        // TEST 3: Check typed schemas

        for (const name of requiredTools) {

            const tool = discovered.tools.find(
                item => item.name === name
            );

            assert.ok(tool?.inputSchema);
            assert.ok(tool?.outputSchema);
        }

        pass("Input and output schemas available");


        // TEST 4: Fresh cart is empty

        const emptyCart = await callCart("view_cart");

        assert.equal(emptyCart.item_count, 0);
        assert.equal(emptyCart.total_amount, 0);

        pass("Fresh customer cart is empty");


        // TEST 5: Add two dishes

        const added = await callCart(
            "add_to_cart",
            {
                dish_id: "D2484",
                quantity: 2,
            }
        );

        assert.equal(added.item_count, 2);
        assert.equal(added.total_amount, 456);
        assert.equal(added.items[0].dish_id, "D2484");

        pass("Added two dishes; total Rs. 456");


        // TEST 6: Update quantity

        const updated = await callCart(
            "update_cart_item",
            {
                dish_id: "D2484",
                quantity: 3,
            }
        );

        assert.equal(updated.item_count, 3);
        assert.equal(updated.total_amount, 684);
        assert.equal(updated.over_budget, true);

        pass("Quantity updated; budget warning returned");


        // TEST 7: Verify persisted cart

        const viewed = await callCart("view_cart");

        assert.equal(viewed.item_count, 3);
        assert.equal(viewed.total_amount, 684);

        pass("Cart changes persisted across MCP requests");


        // TEST 8: Remove dish

        const removed = await callCart(
            "remove_cart_item",
            {
                dish_id: "D2484",
            }
        );

        assert.equal(removed.item_count, 0);
        assert.equal(removed.total_amount, 0);

        pass("Dish removed successfully");


        // TEST 9: Reject invalid quantity

        const invalid = await client.callTool({
            name: "add_to_cart",
            arguments: {
                dish_id: "D2484",
                quantity: -1,
            },
        });

        assert.equal(invalid.isError, true);

        pass("Invalid quantity rejected");


        // TEST 10: Reject nonexistent dish

        const missing = await client.callTool({
            name: "add_to_cart",
            arguments: {
                dish_id: "D9999",
                quantity: 1,
            },
        });

        assert.equal(missing.isError, true);

        pass("Nonexistent dish rejected");


        // TEST 11: Rejected operations did not change cart

        const unchanged = await callCart("view_cart");

        assert.equal(unchanged.item_count, 0);
        assert.equal(unchanged.total_amount, 0);

        pass("Rejected operations did not modify cart");


        // TEST 12: Clear cart

        await callCart("add_to_cart", {
            dish_id: "D2484",
            quantity: 1,
        });

        const cleared = await callCart("clear_cart");

        assert.equal(cleared.item_count, 0);
        assert.equal(cleared.total_amount, 0);
        assert.equal(cleared.items.length, 0);

        pass("Cart cleared successfully");


        console.log("\n==============================");
        console.log(`MCP CART TESTS PASSED: ${passed}/12`);
        console.log("==============================");

    } finally {

        await client.close();
    }
}

main().catch(error => {
    console.error("MCP integration test failed:", error);
    process.exitCode = 1;
});
