
import { Client } from
    "@modelcontextprotocol/sdk/client/index.js";

import { StreamableHTTPClientTransport } from
    "@modelcontextprotocol/sdk/client/streamableHttp.js";

import assert from "node:assert/strict";


// =====================================================
// CONFIGURATION
// =====================================================

const BASE_URL =
    process.env.TEST_BASE_URL || "http://localhost:5000";

let passed = 0;


// =====================================================
// TEST SUCCESS LOGGER
// =====================================================

function pass(message: string) {

    passed++;

    console.log(`PASS ${passed}: ${message}`);
}


// =====================================================
// CREATE FRESH EVALUATION CUSTOMER
// =====================================================

async function createCustomer(
    budget = 500
): Promise<string> {

    const response = await fetch(
        `${BASE_URL}/api/eval/token`,
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json",
            },

            body: JSON.stringify({
                diet: "veg",
                allergens: ["peanut"],
                city: "Hyderabad",
                budget,
            }),
        }
    );

    assert.equal(response.status, 200);

    const data = await response.json();

    assert.equal(typeof data.token, "string");
    assert.ok(data.token);

    return data.token;
}


// =====================================================
// CONNECT OFFICIAL MCP CLIENT
// =====================================================

async function connectClient(
    token: string
): Promise<Client> {

    const client = new Client({
        name: "twiggy-commerce-test",
        version: "1.0.0",
    });

    const transport =
        new StreamableHTTPClientTransport(
            new URL(`${BASE_URL}/mcp`),
            {
                requestInit: {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                },
            }
        );

    await client.connect(transport);

    return client;
}


// =====================================================
// EXECUTE SUCCESSFUL MCP TOOL CALL
// =====================================================

async function call(
    client: Client,
    name: string,
    args: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {

    const result = await client.callTool({
        name,
        arguments: args,
    });

    assert.notEqual(
        result.isError,
        true,
        JSON.stringify(result.content)
    );

    const data = result.structuredContent;

    assert.ok(
        data &&
        typeof data === "object" &&
        !Array.isArray(data),
        `${name} returned invalid structured content`
    );

    return data as Record<string, unknown>;
}


// =====================================================
// VERIFY REJECTED MCP TOOL CALL
// =====================================================

async function expectError(
    client: Client,
    name: string,
    args: Record<string, unknown>,
    expectedCode: string
): Promise<void> {

    const result = await client.callTool({
        name,
        arguments: args,
    });

    assert.equal(
        result.isError,
        true,
        `${name} should have returned an error`
    );

    assert.ok(
        Array.isArray(result.content),
        "Expected error content array"
    );

    const errorContent = result.content.find(
        item =>
            item.type === "text" &&
            typeof item.text === "string"
    );

    assert.ok(
        errorContent &&
        errorContent.type === "text",
        "Expected text error response"
    );

    const errorData = JSON.parse(
        errorContent.text as string
    );

    assert.equal(
        errorData.code,
        expectedCode,
        JSON.stringify(errorData)
    );
}


// =====================================================
// MAIN INTEGRATION TEST
// =====================================================

async function main() {

    const clients: Client[] = [];

    console.log("\n================================");
    console.log("TWIGGY GENIE MCP COMMERCE TESTS");
    console.log("================================\n");

    try {


        // =============================================
        // TEST 1: UNAUTHORIZED ACCESS
        // =============================================

        const unauthorized = await fetch(
            `${BASE_URL}/mcp`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    Accept:
                        "application/json, text/event-stream",
                },

                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: 1,
                    method: "tools/list",
                }),
            }
        );

        assert.equal(unauthorized.status, 401);

        pass("Unauthorized MCP access rejected");


        // =============================================
        // TEST 2: AUTHENTICATED MCP CONNECTIONS
        // =============================================

        const customerA = await connectClient(
            await createCustomer()
        );

        clients.push(customerA);

        const customerB = await connectClient(
            await createCustomer(3000)
        );

        clients.push(customerB);

        pass("Two authenticated MCP clients connected");


        // =============================================
        // TEST 3: DISCOVER ALL 12 TOOLS
        // =============================================

        const discovered = await customerA.listTools();

        const requiredTools = [
            "search_restaurants",
            "get_menu",
            "add_to_cart",
            "view_cart",
            "update_cart_item",
            "remove_cart_item",
            "clear_cart",
            "preview_order",
            "place_order",
            "track_order",
            "cancel_order",
            "confirm_high_value_order",
        ];

        for (const name of requiredTools) {

            const tool = discovered.tools.find(
                item => item.name === name
            );

            assert.ok(
                tool,
                `Missing tool: ${name}`
            );

            assert.ok(
                tool.inputSchema,
                `Missing input schema: ${name}`
            );

            assert.ok(
                tool.outputSchema,
                `Missing output schema: ${name}`
            );
        }

        pass("All 12 tools discovered with typed schemas");


        // =============================================
        // TEST 4: ADVANCED FOOD SEARCH
        // =============================================

        const search = await call(
            customerA,
            "search_restaurants",
            {
                max_price: 300,
                min_spice_level: 3,
                max_eta_minutes: 30,
                sort_by: "eta",
                limit: 20,
            }
        );

        assert.ok(
            Array.isArray(search.results),
            "Search results must be an array"
        );

        const dishes = search.results as Array<{
            dish_id: string;
            veg_type: string;
            allergens: string[];
            price: number;
            spice_level: number;
            eta_minutes: number;
            city: string;
        }>;

        assert.ok(dishes.length > 0);

        for (const dish of dishes) {

            assert.equal(dish.veg_type, "veg");

            assert.ok(
                !dish.allergens.includes("peanut")
            );

            assert.ok(dish.price <= 300);

            assert.ok(dish.spice_level >= 3);

            assert.ok(dish.eta_minutes <= 30);

            assert.equal(dish.city, "Hyderabad");
        }

        // Verify ETA sorting

        for (let i = 1; i < dishes.length; i++) {

            assert.ok(
                dishes[i - 1].eta_minutes <=
                dishes[i].eta_minutes
            );
        }

        pass("Advanced search respects all filters");


        // =============================================
        // TEST 5: PERSONALIZED MENU
        // =============================================

        const menuResult = await call(
            customerA,
            "get_menu",
            {
                restaurant_id: "R100",
            }
        );

        assert.ok(
            Array.isArray(menuResult.menu),
            "Menu must be an array"
        );

        const menu = menuResult.menu as Array<{
            veg_type: string;
            allergens: string[];
        }>;

        assert.ok(menu.length > 0);

        for (const dish of menu) {

            assert.equal(dish.veg_type, "veg");

            assert.ok(
                !dish.allergens.includes("peanut")
            );
        }

        pass("Personalized menu contains compatible dishes");


        // =============================================
        // TEST 6: ADD TO CART
        // =============================================

        const added = await call(
            customerA,
            "add_to_cart",
            {
                dish_id: "D2484",
                quantity: 2,
            }
        );

        assert.equal(added.item_count, 2);

        assert.equal(added.total_amount, 456);

        pass("Cart addition successful");


        // =============================================
        // TEST 7: CUSTOMER ISOLATION
        // =============================================

        const otherCart = await call(
            customerB,
            "view_cart"
        );

        assert.equal(otherCart.item_count, 0);

        assert.equal(otherCart.total_amount, 0);

        pass("Customers have independent carts");


        // =============================================
        // TEST 8: ORDER PREVIEW
        // =============================================

        const preview = await call(
            customerA,
            "preview_order"
        );

        assert.equal(
            typeof preview.confirmation_id,
            "string"
        );

        assert.ok(preview.confirmation_id);

        assert.equal(preview.total_amount, 456);

        assert.equal(
            preview.confirmation_required,
            true
        );

        assert.equal(
            preview.requires_extra_confirmation,
            false
        );

        pass("Order preview and confirmation ID generated");


        // =============================================
        // TEST 9: CROSS-USER CONFIRMATION SECURITY
        // =============================================

        // Customer B must have a non-empty cart.
        // Otherwise, EMPTY_CART may be returned before
        // confirmation ownership is checked.

        const customerBCart = await call(
            customerB,
            "add_to_cart",
            {
                dish_id: "D2484",
                quantity: 1,
            }
        );

        assert.equal(customerBCart.item_count, 1);

        assert.equal(customerBCart.total_amount, 228);


        // Attempt to use customer A's confirmation ID.

        await expectError(
            customerB,
            "place_order",
            {
                confirmation_id:
                    preview.confirmation_id,
            },
            "CONFIRMATION_NOT_FOUND"
        );


        // Verify customer B's cart remains unchanged.

        const customerBAfter = await call(
            customerB,
            "view_cart"
        );

        assert.deepEqual(
            customerBAfter,
            customerBCart
        );


        // Clear customer B's cart for later tests.

        const customerBCleared = await call(
            customerB,
            "clear_cart"
        );

        assert.equal(customerBCleared.item_count, 0);

        assert.equal(customerBCleared.total_amount, 0);

        pass("Cross-user confirmation rejected");


        // =============================================
        // TEST 10: PLACE SIMULATED ORDER
        // =============================================

        // Simulate customer approval for integration testing.

        const order = await call(
            customerA,
            "place_order",
            {
                confirmation_id:
                    preview.confirmation_id,
            }
        );

        assert.equal(order.success, true);

        assert.equal(order.status, "PLACED");

        assert.equal(order.total_amount, 456);

        assert.equal(
            typeof order.order_id,
            "string"
        );

        assert.ok(order.order_id);

        assert.equal(
            order.confirmation_consumed,
            true
        );

        assert.equal(order.cart_cleared, true);

        pass("Simulated order placed successfully");


        // =============================================
        // TEST 11: DUPLICATE ORDER PREVENTION
        // =============================================

        // Refill the cart so the empty-cart guardrail
        // does not mask confirmation reuse detection.

        await call(
            customerA,
            "add_to_cart",
            {
                dish_id: "D2484",
                quantity: 2,
            }
        );

        await expectError(
            customerA,
            "place_order",
            {
                confirmation_id:
                    preview.confirmation_id,
            },
            "CONFIRMATION_ALREADY_USED"
        );

        const duplicateAttemptCart = await call(
            customerA,
            "view_cart"
        );

        assert.equal(
            duplicateAttemptCart.item_count,
            2
        );

        assert.equal(
            duplicateAttemptCart.total_amount,
            456
        );

        pass("Duplicate order prevented");


        // =============================================
        // TEST 12: CART CLEARING
        // =============================================

        // Test 10 verified the checkout response reported
        // cart_cleared=true. Test 11 intentionally refilled
        // the cart to test duplicate confirmation security.

        const cleared = await call(
            customerA,
            "clear_cart"
        );

        assert.equal(cleared.item_count, 0);

        assert.equal(cleared.total_amount, 0);

        const emptyCart = await call(
            customerA,
            "view_cart"
        );

        assert.equal(emptyCart.item_count, 0);

        assert.equal(emptyCart.total_amount, 0);

        pass("Cart clearing and empty cart state verified");


        // =============================================
        // TEST 13: TRACK ORDER
        // =============================================

        const tracking = await call(
            customerA,
            "track_order",
            {
                order_id: order.order_id,
            }
        );

        assert.equal(
            tracking.order_id,
            order.order_id
        );

        assert.equal(tracking.simulation, true);

        pass("Order tracking successful");


        // =============================================
        // TEST 14: CROSS-USER TRACKING
        // =============================================

        await expectError(
            customerB,
            "track_order",
            {
                order_id: order.order_id,
            },
            "ORDER_NOT_FOUND"
        );

        pass("Cross-user order tracking rejected");


        // =============================================
        // TEST 15: CROSS-USER CANCELLATION
        // =============================================

        await expectError(
            customerB,
            "cancel_order",
            {
                order_id: order.order_id,
            },
            "ORDER_NOT_FOUND"
        );

        pass("Cross-user cancellation rejected");


        // =============================================
        // TEST 16: CANCEL OWN ORDER
        // =============================================

        const cancelled = await call(
            customerA,
            "cancel_order",
            {
                order_id: order.order_id,
            }
        );

        assert.equal(
            cancelled.status,
            "CANCELLED"
        );

        assert.ok(cancelled.cancelled_at);

        pass("Customer cancelled own order");


        // =============================================
        // TEST 17: HIGH-VALUE ORDER PREVIEW
        // =============================================

        const highCart = await call(
            customerB,
            "add_to_cart",
            {
                dish_id: "D2484",
                quantity: 10,
            }
        );

        assert.equal(highCart.item_count, 10);

        assert.equal(highCart.total_amount, 2280);

        const highPreview = await call(
            customerB,
            "preview_order"
        );

        assert.equal(
            highPreview.total_amount,
            2280
        );

        assert.equal(
            highPreview.requires_extra_confirmation,
            true
        );

        assert.equal(
            highPreview.extra_confirmation_completed,
            false
        );

        assert.ok(highPreview.confirmation_id);

        pass("High-value order requires extra confirmation");


        // =============================================
        // TEST 18: MISSING EXTRA CONFIRMATION
        // =============================================

        await expectError(
            customerB,
            "place_order",
            {
                confirmation_id:
                    highPreview.confirmation_id,
            },
            "EXTRA_CONFIRMATION_REQUIRED"
        );

        const highCartAfter = await call(
            customerB,
            "view_cart"
        );

        assert.equal(highCartAfter.item_count, 10);

        assert.equal(highCartAfter.total_amount, 2280);

        pass("High-value checkout blocked without approval");


        // =============================================
        // TEST 19: ADDITIONAL CONFIRMATION
        // =============================================

        // Simulate separate additional customer approval.

        const extra = await call(
            customerB,
            "confirm_high_value_order",
            {
                confirmation_id:
                    highPreview.confirmation_id,
            }
        );

        assert.equal(
            extra.extra_confirmation_completed,
            true
        );

        assert.equal(
            extra.confirmation_id,
            highPreview.confirmation_id
        );

        assert.equal(
            extra.expires_at,
            highPreview.expires_at
        );

        pass("Additional confirmation recorded");


        // =============================================
        // TEST 20: COMPLETE HIGH-VALUE ORDER
        // =============================================

        const highOrder = await call(
            customerB,
            "place_order",
            {
                confirmation_id:
                    highPreview.confirmation_id,
            }
        );

        assert.equal(highOrder.success, true);

        assert.equal(highOrder.total_amount, 2280);

        assert.equal(highOrder.status, "PLACED");

        assert.equal(
            highOrder.confirmation_consumed,
            true
        );

        assert.equal(highOrder.cart_cleared, true);

        const finalCart = await call(
            customerB,
            "view_cart"
        );

        assert.equal(finalCart.item_count, 0);

        assert.equal(finalCart.total_amount, 0);

        pass("High-value order placed after extra approval");


        // =============================================
        // FINAL TEST SUMMARY
        // =============================================

        console.log("\n================================");

        console.log(
            `MCP COMMERCE TESTS PASSED: ${passed}/20`
        );

        console.log("================================\n");


    } finally {

        await Promise.allSettled(
            clients.map(client => client.close())
        );
    }
}


// =====================================================
// RUN INTEGRATION TEST
// =====================================================

main().catch(error => {

    console.error(
        "\nMCP COMMERCE TEST FAILED:",
        error
    );

    console.error(
        `Tests passed before failure: ${passed}/20`
    );

    process.exitCode = 1;
});
