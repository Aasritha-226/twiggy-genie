window.approve = async function (preview) {
  if (!window.confirm(`Approve this simulated order for ₹${preview.total_amount} to ${preview.delivery_address}?`)) return;
  try {
    const first = await api("/api/approval", {
      method: "POST",
      body: JSON.stringify({ confirmation_id: preview.confirmation_id, action: "approve_order", approved: true }),
    });
    if (first.status === "EXTRA_CONFIRMATION_REQUIRED") {
      if (!window.confirm("This order is above ₹2,000. Confirm it separately to continue?")) return;
      const second = await api("/api/approval", {
        method: "POST",
        body: JSON.stringify({ confirmation_id: preview.confirmation_id, action: "approve_high_value_order", approved: true }),
      });
      finishOrder(second);
      return;
    }
    finishOrder(first);
  } catch (error) {
    message(error.message, true);
    event("order approval · blocked", false);
  }
};
async function finishOrder(result) {
  const order = result.data;
  if (!order?.order_id) throw new Error("Approval completed, but the order result was missing.");
  $("preview").innerHTML = `<p><b>Simulated order placed</b><br>Order ${esc(order.order_id)} · ${esc(order.status)}<br>Estimated ${order.estimated_delivery_minutes} min</p><button id="track" class="button button-outline">Track order</button>`;
  $("track").onclick = () => track(order.order_id);
  state.preview = null;
  await refreshCart();
  event("place_order · " + order.order_id);
}
