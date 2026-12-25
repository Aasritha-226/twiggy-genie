let genieTrackingTimer = null;
const priorFinishOrder = window.finishOrder;

function renderTracking(order) {
  const preview = $("preview");
  if (!preview) return;
  const steps = [
    ["PLACED", "Order placed"],
    ["ACCEPTED", "Restaurant accepted"],
    ["PREPARING", "Being prepared"],
    ["OUT_FOR_DELIVERY", "Out for delivery"],
    ["DELIVERED", "Delivered"],
  ];
  const currentIndex = steps.findIndex(([status]) => status === order.status);
  const cancelled = order.status === "CANCELLED";
  const timeline = cancelled
    ? `<li class="tracking-step is-current"><span class="tracking-step-marker"></span><span>Order cancelled</span></li>`
    : steps.map(([status, label], index) => `<li class="tracking-step ${index < currentIndex ? "is-complete" : ""} ${index === currentIndex ? "is-current" : ""}"><span class="tracking-step-marker" aria-hidden="true"></span><span>${label}</span></li>`).join("");
  const remaining = Number(order.simulation_remaining_seconds) || 0;
  const remainingText = remaining ? ` · about ${Math.ceil(remaining / 60)} min left in this simulation` : "";
  const cancelAction = order.can_cancel ? `<button id="track-cancel" class="button button-outline full" type="button">Cancel simulated order</button>` : "";
  preview.innerHTML = `<section class="order-tracking" aria-label="Simulated order progress"><div class="tracking-title"><div><strong>Simulated order progress</strong><small>Order ${esc(order.order_id)}</small></div><span class="food-tag">${esc(order.status.replaceAll("_", " "))}</span></div><p class="tracking-note">${esc(order.message)}${remainingText}</p><ol class="tracking-steps">${timeline}</ol>${cancelAction}</section>`;
  if (order.can_cancel) {
    $("track-cancel").onclick = async () => {
      if (!window.confirm("Cancel this simulated order?")) return;
      try {
        const cancelledOrder = await api(`/api/orders/${order.order_id}/cancel`, { method: "POST", body: "{}" });
        renderTracking(cancelledOrder);
        event(`cancel_order · ${cancelledOrder.status}`);
      } catch (error) {
        message(error.message, true);
      }
    };
  }
}

window.finishOrder = async result => {
  if (priorFinishOrder) await priorFinishOrder(result);
  const orderId = result.data.order_id;
  clearInterval(genieTrackingTimer);
  genieTrackingTimer = setInterval(() => window.track(orderId), 30_000);
};

window.track = async id => {
  try {
    const order = await api(`/api/orders/${id}/track`);
    renderTracking(order);
    event(`track_order · ${order.status}`);
    if (["DELIVERED", "CANCELLED"].includes(order.status)) clearInterval(genieTrackingTimer);
    return order;
  } catch (error) {
    message(error.message, true);
  }
};
