async function loadGroup(id) {
  try {
    const group = await api(`/api/groups/${id}`);
    state.group = group;
    $("group-state").innerHTML = `<strong>${group.is_owner ? "Owner" : "Participant"} · ${group.participant_count} people</strong><br>Share code <b>${esc(group.invite_code)}</b><br>Status: ${esc(group.status.toLowerCase())}`;
    $("group-checkout").hidden = !group.is_owner || group.status !== "OPEN";
    $("group-recover").hidden = !group.is_owner || group.status !== "CHECKOUT";
    $("group-cart").innerHTML = group.items.length
      ? group.items.map(item => {
          const contributions = (item.added_by || []).map(entry => Number(entry.quantity)).filter(Number.isFinite);
          const contributionLabel = contributions.length ? `${contributions.length} contributors · shares ${contributions.join(" + ")}` : "Contributor details unavailable";
          return `<div class="group-item"><span>${esc(item.dish_name)} · ${item.quantity} × ₹${item.unit_price}<small>${esc(contributionLabel)}</small></span><strong>₹${item.line_total}</strong><div><button data-group-dec="${esc(item.dish_id)}" aria-label="Remove one ${esc(item.dish_name)}">−</button><button data-group-inc="${esc(item.dish_id)}" aria-label="Add one ${esc(item.dish_name)}">+</button></div></div>`;
        }).join("") + `<p class="group-total">Shared total <strong>₹${group.total_amount}</strong></p>`
      : '<p class="group-help">The shared cart is empty. Search for a dish and choose “+ Group”.</p>';
    document.querySelectorAll("[data-group-inc]").forEach(button => button.onclick = () => changeGroupItem(button.dataset.groupInc, 1));
    document.querySelectorAll("[data-group-dec]").forEach(button => button.onclick = () => changeGroupItem(button.dataset.groupDec, -1));
    renderResults(state.results);
  } catch (error) {
    state.group = null;
    $("group-state").textContent = error.message;
    $("group-cart").innerHTML = "";
    $("group-checkout").hidden = true;
    $("group-recover").hidden = true;
    renderResults(state.results);
  }
}

async function createGroup() {
  try {
    const group = await api("/api/groups", { method: "POST", body: "{}" });
    await loadGroup(group.group_id);
    message("Shared group created. Share the invitation code with participants.");
  } catch (error) { message(error.message, true); }
}

async function joinGroup() {
  try {
    const group = await api("/api/groups/join", { method: "POST", body: JSON.stringify({ invite_code: $("group-code").value.trim().toUpperCase() }) });
    await loadGroup(group.group_id);
    message("You joined the shared order. Your saved dietary preferences apply to every group dish.");
  } catch (error) { message(error.message, true); }
}

async function addToGroup(dishId) {
  if (!state.group) return;
  try {
    await api(`/api/groups/${state.group.group_id}/items`, { method: "POST", body: JSON.stringify({ dish_id: dishId, quantity: 1 }) });
    await loadGroup(state.group.group_id);
    message("Added to the shared order.");
  } catch (error) { message(error.message, true); }
}

async function changeGroupItem(dishId, delta) {
  if (!state.group) return;
  const item = state.group.items.find(candidate => candidate.dish_id === dishId);
  if (!item) return;
  try {
    await api(`/api/groups/${state.group.group_id}/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ quantity: item.quantity + delta }) });
    await loadGroup(state.group.group_id);
  } catch (error) { message(error.message, true); }
}

async function checkoutGroup() {
  if (!state.group?.is_owner) return;
  try {
    await api(`/api/groups/${state.group.group_id}/checkout`, { method: "POST", body: "{}" });
    await loadGroup(state.group.group_id);
    await refreshCart();
    await previewOrder();
    message("Shared cart copied to the owner’s order preview. Standard approval rules still apply.");
  } catch (error) { message(error.message, true); }
}

async function recoverGroup() {
  if (!state.group?.is_owner) return;
  try {
    await api(`/api/groups/${state.group.group_id}/recover`, { method: "POST", body: "{}" });
    await loadGroup(state.group.group_id);
    await refreshCart();
    message("Abandoned shared checkout recovered. Review the shared cart and start checkout again.");
  } catch (error) { message(error.message, true); }
}

$("group-create").onclick = createGroup;
$("group-join").onclick = joinGroup;
$("group-checkout").onclick = checkoutGroup;
$("group-recover").onclick = recoverGroup;
