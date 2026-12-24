const genieCityCoordinates = {
  Bengaluru: [12.9716, 77.5946], Hyderabad: [17.385, 78.4867],
  Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Pune: [18.5204, 73.8564], Chennai: [13.0827, 80.2707],
};
$("save-profile").onclick = async () => {
  try {
    const city = $("profile-city").value;
    const [lat, lng] = genieCityCoordinates[city];
    const result = await api("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({
        city, lat, lng,
        ...($("profile-address").value.trim() ? { delivery_address: $("profile-address").value.trim() } : {}),
        diet: $("profile-diet").value,
        allergens: $("profile-allergens").value.split(",").map(x => x.trim()).filter(Boolean),
        ...($("profile-budget").value ? { budget: Number($("profile-budget").value) } : {}),
      }),
    });
    $("city-label").textContent = "📍 " + result.profile.city;
    message("Preferences saved. Recommendations will respect them.");
    event("profile preferences · saved");
  } catch (error) { message(error.message, true); }
};
if (state.token) {
  api("/api/profile").then(profile => {
    if (profile.city && genieCityCoordinates[profile.city]) $("profile-city").value = profile.city;
    $("profile-address").value = profile.delivery_address || "";
    $("profile-budget").value = profile.budget ?? "";
  }).catch(() => {});
}
