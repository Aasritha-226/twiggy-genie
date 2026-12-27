
import { supabase } from "../config/supabase.js";

import {
  calculateDeliveryETA
} from "../utils/delivery.js";

import {
  validateFoodSafety,
  normalizeAllergen
} from "../utils/food-safety.js";

import type {
  Diet,
  VegType
} from "../utils/food-safety.js";
import { effectiveDishPriceCeiling, mergeDietRestrictions } from "../utils/conversation-safety.js";
import { matchesFoodSearch } from "../utils/food-search.js";
import type { ExtractedRestrictions } from "../utils/conversation-safety.js";

// ==========================================
// TYPES
// ==========================================

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  diet?: Diet;
  exclude_allergens?: string[];
  max_price?: number;
  min_rating?: number;
  min_restaurant_rating?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  max_eta_minutes?: number;
  sort_by?: "rating" | "price" | "eta";
  limit?: number;
  offset?: number;
}

interface CustomerProfile {
  city: string | null;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  budget: number | null;
}

interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number | null;
  is_open: boolean;
  price_band: number | null;
}

interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number | null;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number | null;
}

export class SearchError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "SearchError";
  }
}

// Explicit column selection prevents restaurant
// descriptions from entering the AI context.

const RESTAURANT_COLUMNS =
  "id,name,city,cuisine,lat,lng,rating,is_open,price_band";

const DISH_COLUMNS =
  "id,restaurant_id,name,veg_type,jain_friendly,spice_level,allergens,price,prep_minutes,rating";

const PAGE_SIZE = 500;

// ==========================================
// CUSTOMER PROFILE
// ==========================================

async function getCustomerProfile(
  userId: string
): Promise<CustomerProfile> {
  const { data, error } = await supabase
    .from("profiles")
    .select("city,lat,lng,diet,allergens,budget")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw new SearchError(
      "Unable to retrieve customer profile",
      500
    );
  }

  if (!data) {
    throw new SearchError("Profile not found", 404);
  }

  return data as CustomerProfile;
}

// ==========================================
// ADVANCED SEARCH
// ==========================================

export async function searchRestaurants(
  userId: string,
  filters: SearchFilters = {},
  conversationRestrictions: ExtractedRestrictions = { allergens: [], diet: null }
) {
  const profile = await getCustomerProfile(userId);

  if (
    !profile.city ||
    profile.lat === null ||
    profile.lng === null ||
    !Number.isFinite(profile.lat) ||
    !Number.isFinite(profile.lng) ||
    profile.lat < -90 ||
    profile.lat > 90 ||
    profile.lng < -180 ||
    profile.lng > 180
  ) {
    throw new SearchError(
      "Please complete your delivery location",
      400
    );
  }

  if (
    filters.min_spice_level !== undefined &&
    filters.max_spice_level !== undefined &&
    filters.min_spice_level > filters.max_spice_level
  ) {
    throw new SearchError(
      "Minimum spice level cannot exceed maximum spice level",
      400
    );
  }

  // Additional search restrictions cannot remove
  // allergens already saved in the customer's profile.

  const restrictedAllergens = [
    ...new Set(
      [
        ...profile.allergens,
        ...(filters.exclude_allergens ?? []),
        ...conversationRestrictions.allergens
      ].map(normalizeAllergen)
    )
  ];

  const safetyProfile = {
    diet: conversationRestrictions.diet ? mergeDietRestrictions(profile.diet, conversationRestrictions.diet) : profile.diet,
    allergens: restrictedAllergens
  };

  // A single dish must fit inside the saved total-order budget. Search also
  // preserves narrower explicit and conversation-scoped per-dish ceilings.
  const requestedDishCeiling = effectiveDishPriceCeiling(filters.max_price, conversationRestrictions.maxDishPrice);
  const maxPrice = profile.budget !== null && Number.isFinite(profile.budget)
    ? Math.min(requestedDishCeiling, Math.max(0, profile.budget))
    : requestedDishCeiling;

  const customerLocation = {
    lat: profile.lat,
    lng: profile.lng
  };

  // ==========================================
  // FIND OPEN RESTAURANTS
  // ==========================================

  let restaurantQuery = supabase
    .from("restaurants")
    .select(RESTAURANT_COLUMNS)
    .eq("city", profile.city)
    .eq("is_open", true);

  if (filters.min_restaurant_rating !== undefined) {
    restaurantQuery = restaurantQuery.gte(
      "rating",
      filters.min_restaurant_rating
    );
  }

  const {
    data: restaurantData,
    error: restaurantError
  } = await restaurantQuery.order("id");

  if (restaurantError) {
    throw new SearchError(
      "Unable to retrieve restaurants",
      500
    );
  }

  let restaurants =
    restaurantData as Restaurant[];

  if (filters.cuisine) {
    const cuisine = filters.cuisine
      .trim()
      .toLowerCase();

    restaurants = restaurants.filter(
      restaurant =>
        restaurant.cuisine
          .toLowerCase()
          .includes(cuisine)
    );
  }

  const restaurantMap = new Map(
    restaurants.map(restaurant => [
      restaurant.id,
      restaurant
    ])
  );

  const limit = filters.limit ?? 20;
  const offset = filters.offset ?? 0;

  if (restaurants.length === 0) {
    return {
      count: 0,
      total_matches: 0,
      limit,
      offset,
      has_more: false,
      results: []
    };
  }

  // ==========================================
  // RETRIEVE DISHES WITH PAGINATION
  // ==========================================

  const restaurantIds = restaurants.map(
    restaurant => restaurant.id
  );

  const dishes: Dish[] = [];

  let pageStart = 0;

  while (true) {
    let dishQuery = supabase
      .from("dishes")
      .select(DISH_COLUMNS)
      .in("restaurant_id", restaurantIds)
      .lte("price", maxPrice);

    if (filters.min_rating !== undefined) {
      dishQuery = dishQuery.gte(
        "rating",
        filters.min_rating
      );
    }

    if (filters.min_spice_level !== undefined) {
      dishQuery = dishQuery.gte(
        "spice_level",
        filters.min_spice_level
      );
    }

    if (filters.max_spice_level !== undefined) {
      dishQuery = dishQuery.lte(
        "spice_level",
        filters.max_spice_level
      );
    }

    const { data, error } = await dishQuery
      .order("id", { ascending: true })
      .range(
        pageStart,
        pageStart + PAGE_SIZE - 1
      );

    if (error) {
      throw new SearchError(
        "Unable to retrieve dishes",
        500
      );
    }

    const page = data as Dish[];

    dishes.push(...page);

    if (page.length < PAGE_SIZE) {
      break;
    }

    pageStart += PAGE_SIZE;
  }

  // ==========================================
  // APPLY SAFETY AND DELIVERY FILTERS
  // ==========================================

  const results = dishes.flatMap(dish => {
    const restaurant = restaurantMap.get(
      dish.restaurant_id
    );

    if (!restaurant) {
      return [];
    }

    // Free text supports dish, restaurant, and cuisine searches. Curated
    // discovery shortcuts use the structured filters below the search bar.
    if (!matchesFoodSearch(filters.query ?? "", dish.name, restaurant.name, restaurant.cuisine)) {
      return [];
    }

    // Always enforce saved dietary restrictions
    // and the combined allergen restrictions.

    const safety = validateFoodSafety(
      safetyProfile,
      dish
    );

    if (!safety.allowed) {
      return [];
    }

    // A requested diet can narrow results,
    // but cannot override the saved diet.

    if (filters.diet) {
      const requestedSafety = validateFoodSafety(
        {
          diet: filters.diet,
          allergens: restrictedAllergens
        },
        dish
      );

      if (!requestedSafety.allowed) {
        return [];
      }
    }

    const delivery = calculateDeliveryETA(
      {
        lat: restaurant.lat,
        lng: restaurant.lng
      },
      customerLocation,
      dish.prep_minutes
    );

    if (
      filters.max_eta_minutes !== undefined &&
      delivery.eta_minutes > filters.max_eta_minutes
    ) {
      return [];
    }

    return [{
      dish_id: dish.id,
      dish_name: dish.name,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      price: Number(dish.price),
      rating: dish.rating,
      restaurant_rating: restaurant.rating,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      ...delivery
    }];
  });

  // ==========================================
  // SORT RESULTS
  // ==========================================

  const sortBy = filters.sort_by ?? "rating";

  results.sort((a, b) => {
    let comparison = 0;

    if (sortBy === "price") {
      comparison = a.price - b.price;
    } else if (sortBy === "eta") {
      comparison =
        a.eta_minutes - b.eta_minutes;
    } else {
      comparison =
        (b.restaurant_rating ?? -1) - (a.restaurant_rating ?? -1)
        || (b.rating ?? -1) - (a.rating ?? -1)
        || a.eta_minutes - b.eta_minutes
        || a.price - b.price;
    }

    return comparison ||
      a.dish_id.localeCompare(b.dish_id);
  });

  // ==========================================
  // RETURN PAGINATED RESULTS
  // ==========================================

  const paginatedResults = results.slice(
    offset,
    offset + limit
  );

  return {
    count: paginatedResults.length,
    total_matches: results.length,
    limit,
    offset,
    has_more:
      offset + paginatedResults.length < results.length,
    applied_filters: {
      city: profile.city,
      saved_diet: profile.diet,
      requested_diet: filters.diet ?? null,
      excluded_allergens: restrictedAllergens,
      max_price: maxPrice,
      sort_by: sortBy
    },
    results: paginatedResults
  };
}
