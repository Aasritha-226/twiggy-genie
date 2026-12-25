
import { z } from "zod";

import { supabase } from "../config/supabase.js";

import {
    validateFoodSafety,
} from "../utils/food-safety.js";

import {
    calculateDeliveryETA,
} from "../utils/delivery.js";

import type {
    Diet,
    VegType,
} from "../utils/food-safety.js";
import { mergeDietRestrictions, type ExtractedRestrictions } from "../utils/conversation-safety.js";


// =====================================================
// OUTPUT SCHEMAS
// =====================================================

export const menuDishSchema = z.object({
    dish_id: z.string(),
    dish_name: z.string(),
    restaurant_id: z.string(),
    price: z.number().nonnegative(),
    rating: z.number().nullable(),
    veg_type: z.enum(["veg", "egg", "nonveg"]),
    jain_friendly: z.boolean(),
    spice_level: z.number().nullable(),
    allergens: z.array(z.string()),
    prep_minutes: z.number(),
    travel_minutes: z.number(),
    eta_minutes: z.number(),
    distance_km: z.number(),
});


export const menuResponseSchema = z.object({

    restaurant: z.object({
        id: z.string(),
        name: z.string(),
        city: z.string(),
        cuisine: z.string(),
        rating: z.number().nullable(),
        is_open: z.boolean(),
    }),

    count: z.number().int().nonnegative(),

    menu: z.array(menuDishSchema),
});


export type MenuResponse =
    z.infer<typeof menuResponseSchema>;


// =====================================================
// MENU ERROR
// =====================================================

export class MenuError extends Error {

    constructor(
        message: string,
        public code: string
    ) {
        super(message);
        this.name = "MenuError";
    }
}


// =====================================================
// PERSONALIZED MENU SERVICE
// =====================================================

export async function getMenu(
    userId: string,
    restaurantId: string,
    restrictions: ExtractedRestrictions = { allergens: [], diet: null }
): Promise<MenuResponse> {


    // -------------------------------------------------
    // 1. LOAD AUTHENTICATED CUSTOMER PROFILE
    // -------------------------------------------------

    const {
        data: profile,
        error: profileError,
    } = await supabase
        .from("profiles")
        .select("city,lat,lng,diet,allergens")
        .eq("id", userId)
        .maybeSingle();


    if (profileError) {

        throw new MenuError(
            "Unable to load customer profile",
            "PROFILE_LOAD_FAILED"
        );
    }


    if (!profile) {

        throw new MenuError(
            "Customer profile not found",
            "PROFILE_NOT_FOUND"
        );
    }


    if (
        profile.lat == null ||
        profile.lng == null
    ) {

        throw new MenuError(
            "Delivery coordinates are required",
            "DELIVERY_ADDRESS_REQUIRED"
        );
    }


    // -------------------------------------------------
    // 2. LOAD RESTAURANT
    // -------------------------------------------------

    // Restaurant descriptions are intentionally excluded
    // to reduce prompt injection exposure.

    const {
        data: restaurant,
        error: restaurantError,
    } = await supabase
        .from("restaurants")
        .select("id,name,city,cuisine,rating,is_open,lat,lng")
        .eq("id", restaurantId)
        .maybeSingle();


    if (restaurantError) {

        throw new MenuError(
            "Unable to load restaurant",
            "RESTAURANT_LOAD_FAILED"
        );
    }


    if (!restaurant) {

        throw new MenuError(
            "Restaurant not found",
            "RESTAURANT_NOT_FOUND"
        );
    }


    // -------------------------------------------------
    // 3. CHECK RESTAURANT AVAILABILITY
    // -------------------------------------------------

    if (!restaurant.is_open) {

        throw new MenuError(
            "Restaurant is currently closed",
            "RESTAURANT_CLOSED"
        );
    }


    if (restaurant.city !== profile.city) {

        throw new MenuError(
            "Restaurant is outside your delivery city",
            "RESTAURANT_CITY_MISMATCH"
        );
    }


    // -------------------------------------------------
    // 4. LOAD RESTAURANT DISHES
    // -------------------------------------------------

    // Use a single string literal so Supabase can
    // correctly infer the selected column types.

    const {
        data: dishes,
        error: dishError,
    } = await supabase
        .from("dishes")
        .select("id,restaurant_id,name,price,rating,veg_type,jain_friendly,spice_level,allergens,prep_minutes")
        .eq("restaurant_id", restaurantId)
        .order("id");


    if (dishError) {

        throw new MenuError(
            "Unable to load menu",
            "MENU_LOAD_FAILED"
        );
    }


    // -------------------------------------------------
    // 5. APPLY FOOD SAFETY GUARDRAILS
    // -------------------------------------------------

    const menu: z.infer<typeof menuDishSchema>[] = [];


    const effectiveDiet = restrictions.diet ? mergeDietRestrictions(profile.diet as Diet, restrictions.diet) : profile.diet as Diet;
    const effectiveAllergens = [...new Set([...(profile.allergens ?? []), ...restrictions.allergens])];
    for (const dish of dishes ?? []) {

        if (restrictions.maxDishPrice !== undefined && restrictions.maxDishPrice !== null && Number(dish.price) > restrictions.maxDishPrice) {
            continue;
        }

        const safety = validateFoodSafety(
            {
                diet: effectiveDiet,
                allergens: effectiveAllergens,
            },
            {
                veg_type: dish.veg_type as VegType,
                jain_friendly: dish.jain_friendly,
                allergens: dish.allergens,
            }
        );


        // Never return incompatible dishes.

        if (!safety.allowed) {
            continue;
        }


        // ---------------------------------------------
        // 6. CALCULATE DELIVERY ETA
        // ---------------------------------------------

        const eta = calculateDeliveryETA(
            {
                lat: restaurant.lat,
                lng: restaurant.lng,
            },
            {
                lat: profile.lat,
                lng: profile.lng,
            },
            dish.prep_minutes
        );


        // ---------------------------------------------
        // 7. BUILD STRUCTURED MENU ITEM
        // ---------------------------------------------

        menu.push({

            dish_id: dish.id,

            dish_name: dish.name,

            restaurant_id: dish.restaurant_id,

            price: Number(dish.price),

            rating: dish.rating == null
                ? null
                : Number(dish.rating),

            veg_type: dish.veg_type as VegType,

            jain_friendly: dish.jain_friendly,

            spice_level: dish.spice_level,

            allergens: dish.allergens,

            prep_minutes: eta.prep_minutes,

            travel_minutes: eta.travel_minutes,

            eta_minutes: eta.eta_minutes,

            distance_km: eta.distance_km,
        });
    }


    // -------------------------------------------------
    // 8. VALIDATE AND RETURN PERSONALIZED MENU
    // -------------------------------------------------

    return menuResponseSchema.parse({

        restaurant: {

            id: restaurant.id,

            name: restaurant.name,

            city: restaurant.city,

            cuisine: restaurant.cuisine,

            rating: restaurant.rating == null
                ? null
                : Number(restaurant.rating),

            is_open: restaurant.is_open,
        },

        count: menu.length,

        menu,
    });
}
