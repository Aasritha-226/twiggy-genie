let genieTrackingTimer = null;
const priorFinishOrder = window.finishOrder;
window.finishOrder = async result => {
  await priorFinishOrder(result);
  const orderId = result.data.order_id;
  const cancelButton = document.createElement("button");
  cancelButton.className = "button button-outline full";
  cancelButton.textContent = "Cancel order";
  cancelButton.onclick = async () => {
    if (!window.confirm("Cancel this simulated order?")) return;
    try {
      const status = await api(`/api/orders/${orderId}/cancel`, { method: "POST", body: "{}" });
      $("preview").querySelector("p").innerHTML = `<b>${esc(status.status)}</b><br>Order ${esc(orderId)}`;
      cancelButton.remove();
      clearInterval(genieTrackingTimer);
      event("cancel_order · " + status.status);
    } catch (error) { message(error.message, true); }
  };
  $("preview").appendChild(cancelButton);
  clearInterval(genieTrackingTimer);
  genieTrackingTimer = setInterval(() => window.track(orderId), 30_000);
};
window.track = async id => {
  try {
    const status = await api(`/api/orders/${id}/track`);
    $("preview").querySelector("p").innerHTML = `<b>${esc(status.status)}</b><br>Simulated order ${esc(status.order_id)}`;
    event("track_order · " + status.status);
    if (["DELIVERED", "CANCELLED"].includes(status.status)) clearInterval(genieTrackingTimer);
    return status;
  } catch (error) { message(error.message, true); }
};
