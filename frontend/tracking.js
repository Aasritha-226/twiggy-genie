const TRACKING_POLL_MS = 4000;
let trackingTimer = null;
let trackingOrderId = null;
let trackingUserId = null;
let trackingGeneration = 0;
let trackingController = null;
let trackingRequest = null;
const priorFinishOrder = window.finishOrder;

function trackingStorageKey(userId) {
  return `genie-active-order:${userId}`;
}

function clearSavedTracking(userId, orderId) {
  if (!userId) return;
  const key = trackingStorageKey(userId);
  if (!orderId || localStorage.getItem(key) === orderId) localStorage.removeItem(key);
}

function stopOrderTracking(options = {}) {
  const { forget = false, preserveLayout = false } = options;
  const priorUserId = trackingUserId;
  const priorOrderId = trackingOrderId;
  trackingGeneration += 1;
  if (trackingTimer !== null) clearInterval(trackingTimer);
  trackingTimer = null;
  trackingController?.abort();
  trackingController = null;
  trackingOrderId = null;
  trackingUserId = null;
  if (forget) clearSavedTracking(priorUserId, priorOrderId);
  if (!preserveLayout) document.body.classList.remove("has-active-tracking");
}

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
  const terminal = ["DELIVERED", "CANCELLED"].includes(order.status);
  const timeline = order.status === "CANCELLED"
    ? `<li class="tracking-step is-current"><span class="tracking-step-marker" aria-hidden="true"></span><span>Order cancelled</span></li>`
    : steps.map(([status, label], index) => `<li class="tracking-step ${index < currentIndex ? "is-complete" : ""} ${index === currentIndex ? "is-current" : ""}"><span class="tracking-step-marker" aria-hidden="true"></span><span>${label}</span></li>`).join("");
  const remaining = Number(order.simulation_remaining_seconds) || 0;
  const remainingText = terminal ? "Demo time remaining: 0 seconds." : `Demo time remaining: ${remaining} seconds.`;
  const realEta = Number(order.estimated_delivery_minutes);
  const realEtaText = Number.isFinite(realEta) && realEta > 0
    ? `Estimated real-world delivery: about ${realEta} minutes.`
    : "Real-world delivery estimate is unavailable.";
  const cancelAction = order.can_cancel ? `<button id="track-cancel" class="button button-outline full" type="button">Cancel simulated order</button>` : "";
  preview.innerHTML = `<section class="order-tracking" data-order-id="${esc(order.order_id)}" data-status="${esc(order.status)}" aria-label="Simulated order progress"><div class="tracking-title"><div><strong>Simulated order progress</strong><small>Order ${esc(order.order_id)}</small></div><span class="food-tag">${esc(order.status.replaceAll("_", " "))}</span></div><p class="tracking-note">${esc(order.message)}</p><p class="tracking-estimate">${esc(realEtaText)}</p><p class="tracking-demo">Demo delivery progresses in approximately 90 seconds. ${esc(remainingText)}</p><ol class="tracking-steps">${timeline}</ol>${cancelAction}</section>`;
  document.body.classList.toggle("has-active-tracking", !terminal);

  if (order.can_cancel) {
    $("track-cancel").onclick = async () => {
      if (!window.confirm("Cancel this simulated order?")) return;
      const userId = trackingUserId || state.profile?.id;
      window.stopOrderTracking({ preserveLayout: true });
      try {
        const cancelledOrder = await api(`/api/orders/${order.order_id}/cancel`, { method: "POST", body: "{}" });
        clearSavedTracking(userId, order.order_id);
        renderTracking(cancelledOrder);
        void window.refreshOrderHistory?.();
        event(`cancel_order · ${cancelledOrder.status}`);
      } catch (error) {
        message(error.message, true);
        if (state.token && state.profile?.id === userId) void window.track(order.order_id, userId);
      }
    };
  }
}

async function pollTracking(generation) {
  if (generation !== trackingGeneration || !trackingOrderId || !state.token || state.profile?.id !== trackingUserId) return null;
  if (trackingRequest) return trackingRequest;
  const orderId = trackingOrderId;
  const userId = trackingUserId;
  const controller = new AbortController();
  trackingController = controller;
  const request = (async () => {
    try {
      const order = await api(`/api/orders/${orderId}/track`, { signal: controller.signal });
      if (generation !== trackingGeneration || trackingOrderId !== orderId || trackingUserId !== userId || state.profile?.id !== userId) return null;
      renderTracking(order);
      event(`track_order · ${order.status}`);
      if (["DELIVERED", "CANCELLED"].includes(order.status)) {
        clearSavedTracking(userId, orderId);
        stopOrderTracking({ preserveLayout: true });
        void window.refreshOrderHistory?.();
      }
      return order;
    } catch (error) {
      if (!controller.signal.aborted && generation === trackingGeneration && trackingOrderId === orderId) {
        if ([400, 403, 404].includes(error.status)) clearSavedTracking(userId, orderId);
        message(error.message || "Could not refresh order tracking.", true);
      }
      return null;
    } finally {
      if (trackingRequest === request) trackingRequest = null;
      if (trackingController === controller) trackingController = null;
    }
  })();
  trackingRequest = request;
  return request;
}

window.stopOrderTracking = stopOrderTracking;

window.track = async (orderId, userId = state.profile?.id) => {
  if (!state.token || !userId || !orderId) return null;
  const sameOrder = trackingOrderId === orderId && trackingUserId === userId;
  if (!sameOrder) {
    const previousRequest = trackingRequest;
    stopOrderTracking({ preserveLayout: true });
    if (previousRequest) await previousRequest.catch(() => null);
    if (!state.token || state.profile?.id !== userId) return null;
    trackingOrderId = orderId;
    trackingUserId = userId;
    localStorage.setItem(trackingStorageKey(userId), orderId);
    document.body.classList.add("has-active-tracking");
    const generation = trackingGeneration;
    trackingTimer = setInterval(() => { void pollTracking(generation); }, TRACKING_POLL_MS);
    return pollTracking(generation);
  }
  return pollTracking(trackingGeneration);
};

window.restoreActiveOrderTracking = async userId => {
  if (!state.token || !userId || state.profile?.id !== userId) return null;
  const orderId = localStorage.getItem(trackingStorageKey(userId));
  if (!orderId) return null;
  return window.track(orderId, userId);
};

window.finishOrder = async result => {
  if (priorFinishOrder) await priorFinishOrder(result);
  void window.refreshOrderHistory?.();
  const orderId = result?.data?.order_id;
  if (typeof orderId !== "string") throw new Error("The placed order could not be opened for tracking.");
  await window.track(orderId, state.profile?.id);
};
