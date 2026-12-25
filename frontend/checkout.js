let approvalPreview = null;
let approvalStage = "initial";

window.approve = preview => {
  if (!preview?.confirmation_id) {
    message("Create a fresh order preview before approving.", true);
    return;
  }
  approvalPreview = preview;
  approvalStage = "initial";
  $("approval-summary").textContent = `${preview.item_count} items · ₹${preview.total_amount} · ${preview.estimated_delivery_minutes} min estimated`;
  $("approval-restaurant").textContent = preview.restaurant?.name || "Restaurant details unavailable";
  $("approval-items").textContent = (preview.items || []).map(item => `${item.quantity} × ${item.dish_name} · ₹${item.line_total}`).join(" | ");
  $("approval-address").textContent = preview.delivery_address;
  $("approval-message").textContent = "Review the order details. Your approval submits this simulated order for placement.";
  $("approval-message").classList.remove("is-error");
  $("approval-submit").textContent = "Approve and place order";
  $("approval-submit").disabled = false;
  $("approval-dialog").showModal();
  $("approval-submit").focus();
};

async function submitApproval() {
  if (!approvalPreview || $("approval-submit").disabled) return;
  const button = $("approval-submit");
  const status = $("approval-message");
  button.disabled = true;
  status.textContent = approvalStage === "initial" ? "Recording your approval…" : "Recording your separate high-value approval…";
  try {
    const action = approvalStage === "initial" ? "approve_order" : "approve_high_value_order";
    const result = await api("/api/approval", {
      method: "POST",
      body: JSON.stringify({ confirmation_id: approvalPreview.confirmation_id, action, approved: true }),
    });
    if (result.status === "EXTRA_CONFIRMATION_REQUIRED") {
      approvalStage = "high-value";
      status.textContent = "This total is above ₹2,000. Review it again and approve the additional confirmation separately.";
      button.textContent = "Approve high-value order separately";
      button.disabled = false;
      return;
    }
    if (!result.success || !result.data?.order_id) throw new Error(result.message || "The order could not be placed. Review the basket and request a new preview.");
    $("approval-dialog").close();
    approvalPreview = null;
    await window.finishOrder(result);
  } catch (error) {
    status.textContent = error.message || "Approval failed. Please review the order and try again.";
    status.classList.add("is-error");
    button.disabled = false;
    event("order approval · blocked", false);
  }
}

$("approval-submit").onclick = submitApproval;
function cancelApproval() {
  approvalPreview = null;
  $("approval-dialog").close();
}
$("approval-cancel").onclick = cancelApproval;
$("approval-cancel-secondary").onclick = cancelApproval;

window.finishOrder = async result => {
  const order = result.data;
  if (!order?.order_id) throw new Error("Approval completed, but the order result was missing.");
  $("preview").innerHTML = `<p><b>Simulated order placed</b><br>Order ${esc(order.order_id)} · ${esc(order.status)}<br>Estimated ${esc(order.estimated_delivery_minutes)} min</p><button id="track" class="button button-outline" type="button">Track order</button>`;
  $("track").onclick = () => window.track(order.order_id);
  state.preview = null;
  await refreshCart();
  event(`place_order · ${order.order_id}`);
};
