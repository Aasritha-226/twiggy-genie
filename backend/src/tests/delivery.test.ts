
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  calculateDistanceKm,
  calculateTravelMinutes,
  calculateDeliveryETA
} from "../utils/delivery.js";

const hyderabad = {
  lat: 17.3850,
  lng: 78.4867
};

// Test 1: Same location
test("Same location has zero distance", () => {
  const distance = calculateDistanceKm(
    hyderabad,
    hyderabad
  );

  assert.equal(distance, 0);
});

// Test 2: Known geographical distance
test("Haversine calculates geographical distance", () => {
  const distance = calculateDistanceKm(
    { lat: 0, lng: 0 },
    { lat: 0, lng: 1 }
  );

  assert.ok(Math.abs(distance - 111.195) < 0.01);
});

// Test 3: Distance symmetry
test("Distance is symmetric", () => {
  const restaurant = {
    lat: 17.4000,
    lng: 78.5000
  };

  const forward = calculateDistanceKm(
    restaurant,
    hyderabad
  );

  const backward = calculateDistanceKm(
    hyderabad,
    restaurant
  );

  assert.ok(Math.abs(forward - backward) < 0.000001);
});

// Test 4: Travel time for 4 km
test("4 km requires 12 minutes of travel", () => {
  assert.equal(calculateTravelMinutes(4), 12);
});

// Test 5: Minimum travel time
test("Travel time is at least 5 minutes", () => {
  assert.equal(calculateTravelMinutes(0), 5);
  assert.equal(calculateTravelMinutes(1), 5);
});

// Test 6: Complete delivery ETA
test("ETA combines preparation and travel time", () => {
  const result = calculateDeliveryETA(
    hyderabad,
    hyderabad,
    15
  );

  assert.deepEqual(result, {
    distance_km: 0,
    prep_minutes: 15,
    travel_minutes: 5,
    eta_minutes: 20
  });
});

// Test 7: Invalid coordinates
test("Invalid coordinates are rejected", () => {
  assert.throws(
    () => calculateDistanceKm(
      { lat: 100, lng: 78 },
      hyderabad
    ),
    /Invalid geographical coordinates/
  );
});

// Test 8: Invalid preparation time
test("Invalid preparation time is rejected", () => {
  assert.throws(
    () => calculateDeliveryETA(
      hyderabad,
      hyderabad,
      -10
    ),
    /Invalid preparation time/
  );
});

// Test 9: Invalid delivery distance
test("Invalid delivery distance is rejected", () => {
  assert.throws(
    () => calculateTravelMinutes(-5),
    /Invalid delivery distance/
  );
});
