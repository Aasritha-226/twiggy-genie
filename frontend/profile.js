const genieCityCoordinates = {
  Bengaluru: [12.9716, 77.5946], Hyderabad: [17.385, 78.4867],
  Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Pune: [18.5204, 73.8564], Chennai: [13.0827, 80.2707],
};

function profileLocationComplete(profile) {
  return !!profile && Object.hasOwn(genieCityCoordinates, profile.city)
    && profile.lat !== null && profile.lat !== undefined && profile.lng !== null && profile.lng !== undefined
    && Number.isFinite(Number(profile.lat)) && Number.isFinite(Number(profile.lng));
}

function setLocationLabels(profile) {
  state.locationComplete = profileLocationComplete(profile);
  state.deliveryAddressComplete = String(profile?.delivery_address || "").trim().length >= 5;
  const location = state.locationComplete
    ? "📍 " + profile.city + (state.deliveryAddressComplete ? " · " + profile.delivery_address : " · Add address before checkout")
    : "📍 Delivery location needed";
  $("city-label").textContent = location;
  $("city-label").title = state.locationComplete ? profile.delivery_address : "Set a delivery location";
  $("location-change").hidden = !state.token;
  $("profile-location-change").hidden = !state.token;
  $("profile-location-summary").textContent = state.locationComplete
    ? profile.city + (state.deliveryAddressComplete ? " · " + profile.delivery_address : " · Add a full delivery address before checkout.")
    : "Add a delivery address to search and place an order.";
}

function fillPreferences(profile) {
  $("profile-diet").value = profile.diet || "nonveg";
  $("profile-allergens").value = (profile.allergens || []).join(", ");
  $("profile-budget").value = profile.budget ?? 500;
  $("onboarding-diet").value = profile.diet || "nonveg";
  $("onboarding-allergens").value = (profile.allergens || []).join(", ");
  $("onboarding-budget").value = profile.budget ?? 500;
}

async function initializeProfile(isNewSignup = false) {
  if (!state.token) return;
  state.profileReady = false;
  try {
    const profile = await api("/api/profile");
    state.profile = profile;
    state.profileReady = true;
    void window.refreshOrderHistory?.();
    fillPreferences(profile);
    setLocationLabels(profile);
    if (typeof window.restoreActiveOrderTracking === "function") await window.restoreActiveOrderTracking(profile.id);
    if (isNewSignup) {
      openLocationSetup("onboarding");
      return;
    }
    if (!state.locationComplete) {
      openLocationSetup("required");
      message("Add a delivery location to browse restaurants and continue to checkout.");
    } else if (!state.deliveryAddressComplete) {
      if (!deferLandingForExistingSession) window.showGenieWorkspace?.();
      message("You can browse in " + profile.city + ". Add your full delivery address before checkout.");
      $("chat-state").textContent = "Ready · address needed for checkout";
    } else {
      if (!deferLandingForExistingSession) window.showGenieWorkspace?.();
      $("chat-state").textContent = "● Ready";
    }
  } catch {
    state.profileReady = false;
    message("Could not load your saved profile. Please try again.");
    $("chat-state").textContent = "● Profile unavailable";
  }
}

function ensureDeliveryLocation() {
  if (!state.token) {
    $("auth-dialog").showModal();
    return false;
  }
  if (!state.profileReady) {
    message("Loading your saved delivery location. Please try again in a moment.");
    return false;
  }
  if (!state.locationComplete) {
    openLocationSetup("required");
    message("Add a delivery location before asking Genie to search.");
    return false;
  }
  return true;
}

function openLocationSetup(mode = "edit") {
  state.locationSetupMode = mode;
  state.pendingLocationCoordinates = null;
  $("onboarding-city").value = state.profile?.city || "";
  $("onboarding-area").value = "";
  $("onboarding-house").value = "";
  $("onboarding-landmark").value = "";
  $("save-city-browse").hidden = state.deliveryAddressComplete;
  $("location-help").textContent = state.profile?.delivery_address
    ? "Current saved address: " + state.profile.delivery_address + ". Enter the updated street and area below. Browser location is optional."
    : "Your browser will ask permission only after you choose this button. You can enter everything manually instead.";
  $("location-status").textContent = "";
  $("preferences-status").textContent = "";
  $("onboarding-location-step").hidden = false;
  $("onboarding-preferences-step").hidden = true;
  $("onboarding-back").hidden = true;
  $("onboarding-location-progress").setAttribute("aria-current", "step");
  $("onboarding-preferences-progress").removeAttribute("aria-current");
  $("onboarding-title").textContent = mode === "edit" ? "Change your delivery location" : "Set up your delivery location";
  $("onboarding-description").textContent = "Choose where you want Genie to find food and save a delivery address for checkout.";
  if (!$("onboarding-dialog").open) $("onboarding-dialog").showModal();
  $("onboarding-city").focus();
}

function showPreferencesStep() {
  $("onboarding-location-step").hidden = true;
  $("onboarding-preferences-step").hidden = false;
  $("onboarding-back").hidden = false;
  $("onboarding-location-progress").removeAttribute("aria-current");
  $("onboarding-preferences-progress").setAttribute("aria-current", "step");
  $("onboarding-title").textContent = "Set your food preferences";
  $("onboarding-description").textContent = "Genie will use these saved preferences in search and chat.";
  $("onboarding-diet").focus();
}

function distanceKm(point, coordinates) {
  const radians = value => value * Math.PI / 180;
  const lat1 = radians(point.lat);
  const lat2 = radians(coordinates[0]);
  const dLat = radians(coordinates[0] - point.lat);
  const dLng = radians(coordinates[1] - point.lng);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

$("onboarding-city").addEventListener("change", () => {
  if (state.pendingLocationCoordinates) {
    state.pendingLocationCoordinates = null;
    $("location-status").textContent = "City changed. Manual city selection uses approximate city-center coordinates for browsing.";
  }
});

$("use-current-location").onclick = () => {
  $("location-status").textContent = "";
  if (!navigator.geolocation) {
    $("location-status").textContent = "Location access is unavailable in this browser. Choose your city and enter the address manually.";
    return;
  }
  $("location-status").textContent = "Asking your browser for permission…";
  navigator.geolocation.getCurrentPosition(position => {
    const actual = { lat: position.coords.latitude, lng: position.coords.longitude };
    if (!Number.isFinite(actual.lat) || !Number.isFinite(actual.lng) || actual.lat < -90 || actual.lat > 90 || actual.lng < -180 || actual.lng > 180) {
      state.pendingLocationCoordinates = null;
      $("location-status").textContent = "The browser returned an invalid location. Choose a city and enter your address manually.";
      return;
    }
    const nearest = Object.entries(genieCityCoordinates)
      .map(([city, coordinates]) => ({ city, coordinates, distance: distanceKm(actual, coordinates) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (!nearest || nearest.distance > 120) {
      state.pendingLocationCoordinates = null;
      $("location-status").textContent = "Your current location is outside the supported city areas. Choose Hyderabad, Bengaluru, Mumbai, Delhi, Pune or Chennai manually to browse.";
      return;
    }
    state.pendingLocationCoordinates = actual;
    $("onboarding-city").value = nearest.city;
    $("location-status").textContent = "Current location received. We selected " + nearest.city + "; confirm your area and street address before saving.";
  }, error => {
    state.pendingLocationCoordinates = null;
    $("location-status").textContent = error.code === 1
      ? "Location permission was denied. You can still choose a city and enter your address manually."
      : "We could not read your current location. Choose a city and enter your address manually.";
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
};

$("save-location").onclick = async () => {
  const city = $("onboarding-city").value;
  const area = $("onboarding-area").value.trim();
  const house = $("onboarding-house").value.trim();
  const landmark = $("onboarding-landmark").value.trim();
  if (!Object.hasOwn(genieCityCoordinates, city)) {
    $("location-status").textContent = "Choose one of the six supported cities.";
    $("onboarding-city").focus();
    return;
  }
  if (!area) {
    $("location-status").textContent = "Enter your area or locality.";
    $("onboarding-area").focus();
    return;
  }
  if (!house) {
    $("location-status").textContent = "Enter your house, flat and street address.";
    $("onboarding-house").focus();
    return;
  }
  const address = house + ", " + area + (landmark ? ", near " + landmark : "") + ", " + city;
  if (address.length > 500) {
    $("location-status").textContent = "Please shorten the address to 500 characters or fewer.";
    return;
  }
  const coords = state.pendingLocationCoordinates || genieCityCoordinates[city];
  const lat = Array.isArray(coords) ? coords[0] : coords.lat;
  const lng = Array.isArray(coords) ? coords[1] : coords.lng;
  const button = $("save-location");
  button.disabled = true;
  try {
    const result = await api("/api/profile", { method: "PATCH", body: JSON.stringify({ city, lat, lng, delivery_address: address }) });
    state.profile = result.profile;
    state.profileReady = true;
    setLocationLabels(state.profile);
    if (state.locationSetupMode === "onboarding") {
      fillPreferences(state.profile);
      showPreferencesStep();
    } else {
      $("onboarding-dialog").close();
      window.showGenieWorkspace?.();
      message("Delivery location saved. Genie is ready to search in " + city + ".");
      $("chat-state").textContent = "● Ready";
    }
  } catch (error) {
    $("location-status").textContent = error.message || "Could not save this location. Please try again.";
  } finally {
    button.disabled = false;
  }
};

$("save-city-browse").onclick = async () => {
  const city = $("onboarding-city").value;
  if (!Object.hasOwn(genieCityCoordinates, city)) {
    $("location-status").textContent = "Choose one of the six supported cities.";
    $("onboarding-city").focus();
    return;
  }
  const coordinates = state.pendingLocationCoordinates || genieCityCoordinates[city];
  const lat = Array.isArray(coordinates) ? coordinates[0] : coordinates.lat;
  const lng = Array.isArray(coordinates) ? coordinates[1] : coordinates.lng;
  const button = $("save-city-browse");
  button.disabled = true;
  $("location-status").textContent = "";
  try {
    const result = await api("/api/profile", { method: "PATCH", body: JSON.stringify({ city, lat, lng }) });
    state.profile = result.profile;
    state.profileReady = true;
    setLocationLabels(state.profile);
    if (state.locationSetupMode === "onboarding") {
      fillPreferences(state.profile);
      showPreferencesStep();
    } else {
      $("onboarding-dialog").close();
      window.showGenieWorkspace?.();
      message("You can browse in " + city + ". Add a full delivery address before checkout.");
      $("chat-state").textContent = "Ready · address needed for checkout";
    }
  } catch (error) {
    $("location-status").textContent = error.message || "Could not save this city. Please try again.";
  } finally {
    button.disabled = false;
  }
};

$("save-preferences-continue").onclick = async () => {
  const budget = Number($("onboarding-budget").value);
  const allergens = $("onboarding-allergens").value.split(",").map(value => value.trim()).filter(Boolean);
  if (!Number.isFinite(budget) || budget <= 0 || budget > 100000) {
    $("preferences-status").textContent = "Enter a budget greater than zero and no more than 100,000.";
  $("onboarding-budget").focus();
    return;
  }
  if (allergens.length > 30 || allergens.some(value => value.length > 50)) {
    $("preferences-status").textContent = "Enter up to 30 allergy names, each no longer than 50 characters.";
    $("onboarding-allergens").focus();
    return;
  }
  const button = $("save-preferences-continue");
  $("preferences-status").textContent = "";
  $("preferences-status").textContent = "";
  button.disabled = true;
  try {
    const result = await api("/api/profile", { method: "PATCH", body: JSON.stringify({ diet: $("onboarding-diet").value, allergens, budget }) });
    state.profile = result.profile;
    fillPreferences(state.profile);
    $("onboarding-dialog").close();
    window.showGenieWorkspace?.();
    message("Your location and preferences are saved. Genie is ready.");
    $("chat-state").textContent = "● Ready";
    $("chat-input").focus();
  } catch (error) {
    $("preferences-status").textContent = error.message || "Could not save your preferences. Please try again.";
  } finally {
    button.disabled = false;
  }
};

$("onboarding-back").onclick = () => openLocationSetup("onboarding");
$("onboarding-close").onclick = () => {
  $("onboarding-dialog").close();
  message(state.locationComplete ? "Setup closed." : "Your location is not saved yet. Use Change location in the navigation whenever you are ready.");
};
$("onboarding-dialog").addEventListener("cancel", event => {
  event.preventDefault();
  $("onboarding-dialog").close();
  message(state.locationComplete ? "Setup closed." : "Your location is not saved yet. Use Change location in the navigation whenever you are ready.");
});
$("location-change").onclick = () => openLocationSetup("edit");
$("profile-location-change").onclick = () => openLocationSetup("edit");

$("save-profile").onclick = async () => {
  try {
    const budget = Number($("profile-budget").value);
    const allergens = $("profile-allergens").value.split(",").map(value => value.trim()).filter(Boolean);
    if (!Number.isFinite(budget) || budget <= 0 || budget > 100000) throw new Error("Enter a budget greater than zero and no more than 100,000.");
    if (allergens.length > 30 || allergens.some(value => value.length > 50)) throw new Error("Enter up to 30 allergy names, each no longer than 50 characters.");
    const result = await api("/api/profile", { method: "PATCH", body: JSON.stringify({ diet: $("profile-diet").value, allergens, budget }) });
    state.profile = result.profile;
    fillPreferences(state.profile);
    await refreshCart();
    message("Preferences saved. Recommendations will respect them.");
    event("profile preferences · saved");
  } catch (error) {
    message(error.message, true);
  }
};

if (state.token) void initializeProfile();
