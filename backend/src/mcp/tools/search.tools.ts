
import { McpServer } from
    "@modelcontextprotocol/sdk/server/mcp.js";

import { z } from "zod";

import {
    searchRestaurants,
    SearchError,
} from "../../services/search.service.js";

import {
    searchSchema,
} from "../../routes/search.routes.js";

import {
    getMenu,
    menuResponseSchema,
    MenuError,
} from "../../services/menu.service.js";
import type { ExtractedRestrictions } from "../../utils/conversation-safety.js";


// =====================================================
// SEARCH OUTPUT SCHEMAS
// =====================================================

const searchResultSchema = z.object({
    dish_id: z.string(),
    dish_name: z.string(),
    restaurant_id: z.string(),
    restaurant_name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    price: z.number(),
    rating: z.number().nullable(),
    restaurant_rating: z.number().nullable(),
    veg_type: z.enum(["veg", "egg", "nonveg"]),
    jain_friendly: z.boolean(),
    spice_level: z.number().nullable(),
    allergens: z.array(z.string()),
    distance_km: z.number(),
    prep_minutes: z.number(),
    travel_minutes: z.number(),
    eta_minutes: z.number(),
});

const searchResponseSchema = z.object({
    count: z.number(),
    total_matches: z.number(),
    limit: z.number(),
    offset: z.number(),
    has_more: z.boolean(),

    applied_filters: z.object({
        city: z.string(),
        saved_diet: z.string(),
        requested_diet: z.string()
            .nullable()
            .optional(),
        excluded_allergens: z.array(z.string()),
        max_price: z.number(),
        sort_by: z.string(),
    }).optional(),

    results: z.array(searchResultSchema),
});


// =====================================================
// SEARCH INPUT SCHEMA
// =====================================================

const searchInputSchema = {
    query: z.string().trim().min(1).max(150)
        .optional()
        .describe("Dish or restaurant name"),

    cuisine: z.string().trim().min(1).max(100)
        .optional(),

    diet: z.enum([
        "veg",
        "jain",
        "eggetarian",
        "nonveg",
    ]).optional(),

    exclude_allergens: z.array(
        z.string().trim().min(1).max(50)
    ).max(30).optional(),

    max_price: z.number().positive()
        .max(100000).optional()
        .describe("Maximum unit price for each dish. A conversation ceiling is always enforced even when this is omitted or higher."),

    min_rating: z.number().min(0)
        .max(5).optional(),

    min_restaurant_rating: z.number()
        .min(0).max(5).optional(),

    min_spice_level: z.number().int()
        .min(0).max(5).optional(),

    max_spice_level: z.number().int()
        .min(0).max(5).optional(),

    max_eta_minutes: z.number().int()
        .positive().max(1440).optional(),

    sort_by: z.enum([
        "rating",
        "price",
        "eta",
    ]).optional(),

    limit: z.number().int().min(1)
        .max(100).default(20),

    offset: z.number().int().min(0)
        .max(100000).default(0),
};


// =====================================================
// STANDARD RESPONSES
// =====================================================

function success(data: Record<string, unknown>) {

    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(data),
            },
        ],
        structuredContent: data,
    };
}

function failure(message: string, code: string) {

    return {
        isError: true,
        content: [
            {
                type: "text" as const,
                text: JSON.stringify({
                    error: message,
                    code,
                }),
            },
        ],
    };
}


// =====================================================
// REGISTER SEARCH AND MENU TOOLS
// =====================================================

export function registerSearchTools(
    server: McpServer,
    userId: string,
    restrictions: ExtractedRestrictions = { allergens: [], diet: null }
): void {

    // -------------------------------------------------
    // SEARCH RESTAURANTS
    // -------------------------------------------------

    server.registerTool(
        "search_restaurants",
        {
            title: "Search Restaurants and Dishes",

            description:
                "Find available dishes and restaurants " +
                "in the customer's delivery city. " +
                "Filter by cuisine, price, diet, allergens, " +
                "rating, spice level and delivery ETA. Rating sorting " +
                "prioritizes restaurant rating, then dish rating, ETA " +
                "and price from current catalog data. " +
                "Saved dietary restrictions and allergies " +
                "cannot be overridden. Returns dish IDs " +
                "and restaurant IDs for ordering.",

            inputSchema: searchInputSchema,

            outputSchema: searchResponseSchema.shape,

            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },

        async (args) => {

            try {

                const parsed =
                    searchSchema.safeParse(args);

                if (!parsed.success) {
                    return failure(
                        "Invalid search filters",
                        "INVALID_SEARCH_INPUT"
                    );
                }

                const result = await searchRestaurants(
                    userId,
                    parsed.data,
                    restrictions
                );

                return success(
                    searchResponseSchema.parse(result)
                );

            } catch (error) {

                if (error instanceof SearchError) {
                    return failure(
                        error.message,
                        "SEARCH_FAILED"
                    );
                }

                console.error(
                    "MCP search failed:",
                    error
                );

                return failure(
                    "Search operation failed",
                    "SEARCH_OPERATION_FAILED"
                );
            }
        }
    );


    // -------------------------------------------------
    // GET MENU
    // -------------------------------------------------

    server.registerTool(
        "get_menu",
        {
            title: "Get Restaurant Menu",

            description:
                "Get the personalized menu of a restaurant " +
                "using its exact restaurant ID. " +
                "Only dishes compatible with the customer's " +
                "saved diet and allergies are returned. " +
                "Includes prices, spice levels and delivery ETA.",

            inputSchema: {
                restaurant_id: z.string()
                    .trim()
                    .regex(/^R\d{3}$/)
                    .describe(
                        "Restaurant ID from search results"
                    ),
            },

            outputSchema: menuResponseSchema.shape,

            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },

        async ({ restaurant_id }) => {

            try {

                const result = await getMenu(
                    userId,
                    restaurant_id,
                    restrictions
                );

                return success(result);

            } catch (error) {

                if (error instanceof MenuError) {
                    return failure(
                        error.message,
                        error.code
                    );
                }

                console.error(
                    "MCP menu failed:",
                    error
                );

                return failure(
                    "Menu operation failed",
                    "MENU_OPERATION_FAILED"
                );
            }
        }
    );
}
