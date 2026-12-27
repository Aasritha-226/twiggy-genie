const pendingToolRows = new Map();

function updateToolActivitySummary() {
  const panel = $("chat-activity-panel");
  const summary = $("tool-activity-summary");
  if (!panel || !summary) return;
  const rows = [...panel.querySelectorAll(".chat-tool-row")];
  const active = rows.filter(row => row.classList.contains("is-running")).length;
  const failed = rows.filter(row => row.classList.contains("is-error") || row.classList.contains("is-blocked")).length;
  summary.textContent = active ? `${active} active` : failed ? `${rows.length} calls · ${failed} need attention` : rows.length ? `${rows.length} complete` : "No calls yet";
}

function resetCurrentToolActivity(clearArchive = false) {
  pendingToolRows.clear();
  $("chat-activity")?.replaceChildren();
  if (clearArchive) $("chat-activity-archive")?.replaceChildren();
  const panel = $("chat-activity-panel");
  if (panel) panel.open = false;
  updateToolActivitySummary();
}

function archiveToolActivity(label = "Previous task", clearArchive = false) {
  const activity = $("chat-activity");
  const archive = $("chat-activity-archive");
  if (clearArchive) archive?.replaceChildren();
  if (activity?.childElementCount && archive) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    summary.textContent = `${label} · ${timestamp}`;
    const rows = document.createElement("div");
    rows.className = "chat-activity";
    rows.setAttribute("aria-label", `${label} tool activity`);
    rows.append(...[...activity.children].map(row => row.cloneNode(true)));
    details.append(summary, rows);
    archive.prepend(details);
    while (archive.children.length > 8) archive.lastElementChild?.remove();
  }
  resetCurrentToolActivity();
}

window.resetChatActivity = resetCurrentToolActivity;
window.archiveChatActivity = archiveToolActivity;

$("chat-activity-panel")?.addEventListener("toggle", event => {
  const panel = event.currentTarget;
  if (!panel.open && panel.querySelector(".chat-tool-row.is-running")) panel.open = true;
});

function renderSafeMarkdown(node, source) {
  // Escape every source character before adding a deliberately small set of
  // formatting tags. Raw HTML and link destinations are never interpreted.
  const normalized = String(source)
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n|\\r/g, "\n")
    .replace(/\\([0-9]+)\\\./g, "$1.")
    .replace(/\\([\\`*_{}\[\]()#+.!>-])/g, "$1");
  const escaped = normalized.replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  node.innerHTML = escaped
    .replace(/^### (.+)$/gm, "<strong>$1</strong>")
    .replace(/^## (.+)$/gm, "<strong>$1</strong>")
    .replace(/^# (.+)$/gm, "<strong>$1</strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/^\s*[-*] (.+)$/gm, "• $1")
    .replace(/\n/g, "<br>");
}

function addChatBubble(text, who = "genie") {
  const node = document.createElement("div");
  node.className = "chat-bubble " + (who === "user" ? "user-bubble" : "genie-bubble");
  node.textContent = text;
  $("chat-history").appendChild(node);
  $("chat-history").scrollTop = $("chat-history").scrollHeight;
  return node;
}

function appendVerifiedRecommendationCards(bubble, results, assistantText) {
  if (!Array.isArray(results) || !results.length) return;
  const normalized = assistantText.toLocaleLowerCase();
  const selected = results.filter(item => typeof item.dish_name === "string" && normalized.includes(item.dish_name.toLocaleLowerCase())).slice(0, 3);
  if (!selected.length) return;
  const group = document.createElement("div");
  group.className = "chat-recommendation-cards";
  group.setAttribute("aria-label", "Verified dish recommendations");
  for (const item of selected) {
    const card = document.createElement("article");
    card.className = "chat-recommendation-card";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = item.dish_name;
    const restaurant = document.createElement("span");
    restaurant.textContent = `${item.restaurant_name} · ₹${item.price}`;
    const eta = document.createElement("small");
    eta.textContent = `About ${item.eta_minutes} minutes`;
    details.append(name, restaurant, eta);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-recommendation-add";
    button.textContent = "Add";
    button.setAttribute("aria-label", `Add ${item.dish_name} to basket`);
    button.onclick = () => {
      if (typeof window.add !== "function") return;
      button.disabled = true;
      window.add(item.dish_id).finally(() => { button.disabled = false; });
    };
    card.append(details, button);
    group.appendChild(card);
  }
  bubble.appendChild(group);
}

function addToolActivity(name, status = "running", duration = null) {
  const row = document.createElement("div");
  row.className = `chat-tool-row is-${status}`;
  row.dataset.toolName = name;
  const label = document.createElement("strong");
  label.textContent = name.replaceAll("_", " ");
  const stateLabel = document.createElement("span");
  stateLabel.className = "chat-tool-status";
  stateLabel.textContent = status === "running" ? "Running" : status === "success" ? "Complete" : "Blocked";
  const time = document.createElement("span");
  time.className = "chat-tool-duration";
  time.textContent = duration === null ? "" : `${duration} ms`;
  row.append(label, stateLabel, time);
  $("chat-activity-panel").open = true;
  const activity = $("chat-activity");
  activity.appendChild(row);
  activity.scrollTop = activity.scrollHeight;
  updateToolActivitySummary();
  return row;
}

function completeToolActivity(execution) {
  const queue = pendingToolRows.get(execution.tool_name) || [];
  const row = queue.shift() || addToolActivity(execution.tool_name, execution.status);
  if (queue.length) pendingToolRows.set(execution.tool_name, queue);
  else pendingToolRows.delete(execution.tool_name);
  const status = execution.status === "success" ? "success" : execution.status === "blocked" ? "blocked" : "error";
  row.classList.remove("is-running", "is-success", "is-error", "is-blocked");
  row.classList.add(`is-${status}`);
  row.querySelector(".chat-tool-status").textContent = status === "success" ? "Complete" : status === "blocked" ? "Blocked" : "Failed";
  row.querySelector(".chat-tool-duration").textContent = `${Number(execution.duration_ms) || 0} ms`;
  const errorDetail = [execution.error_code, execution.error].filter(value => typeof value === "string" && value.length).join(" · ");
  let errorNode = row.querySelector(".chat-tool-error");
  if (errorDetail) {
    if (!errorNode) {
      errorNode = document.createElement("span");
      errorNode.className = "chat-tool-error";
      row.appendChild(errorNode);
    }
    errorNode.textContent = errorDetail;
  } else errorNode?.remove();
  updateToolActivitySummary();
  if (!$("chat-activity")?.querySelector(".chat-tool-row.is-running")) $("chat-activity-panel").open = false;
  event(`${execution.tool_name} · ${status} · ${Number(execution.duration_ms) || 0} ms`, status === "success");
  if (status !== "success" && execution.error_code === "ORDER_BUDGET_LIMIT") window.showBasketBudgetWarning?.({ code: execution.error_code, message: execution.error });
  if (status === "success" && ["add_to_cart", "update_cart_item", "remove_cart_item", "clear_cart"].includes(execution.tool_name)) void refreshCart();
}

async function sendChat() {
  if (!state.token) { $("auth-dialog").showModal(); return; }
  if (typeof ensureDeliveryLocation === "function" && !ensureDeliveryLocation()) return;
  const text = $("chat-input").value.trim();
  if (!text) return;
  archiveToolActivity("Previous task");
  $("chat-input").value = "";
  addChatBubble(text, "user");
  state.chatMessages.push({ role: "user", content: text });
  $("chat-send").disabled = true;
  $("chat-input").disabled = true;
  $("voice-btn").disabled = true;
  $("chat-state").textContent = "● Genie is thinking";
  $("chat-state").classList.add("is-thinking");
  const answer = addChatBubble("", "genie");
  answer.classList.add("is-streaming");
  let buffer = "";
  let answerText = "";
  let verifiedRecommendations = [];
  let basketChangedThisTurn = false;
  try {
    const response = await fetch(apiBase + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.token}`, "X-Genie-Conversation-Id": state.conversationId },
      body: JSON.stringify({ messages: state.chatMessages, recommendations: state.chatRecommendations, ...(state.chatActiveConfirmationId ? { active_confirmation_id: state.chatActiveConfirmationId } : {}) }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || "Genie could not answer right now.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";
      for (const frame of frames) {
        const kind = frame.match(/^event: (.+)$/m)?.[1];
        const raw = frame.match(/^data: (.+)$/m)?.[1];
        if (!kind || !raw) continue;
        let part;
        try { part = JSON.parse(raw); } catch { continue; }
        if (kind === "text-replace") {
          answerText = part.text ?? "";
          renderSafeMarkdown(answer, answerText);
          $("chat-history").scrollTop = $("chat-history").scrollHeight;
        } else if (kind === "text-delta") {
          answerText += part.text ?? part.delta ?? "";
          renderSafeMarkdown(answer, answerText);
          $("chat-history").scrollTop = $("chat-history").scrollHeight;
        } else if (kind === "mcp-start") {
          const name = part.tool_name || "mcp_tool";
          const row = addToolActivity(name, "running");
          pendingToolRows.set(name, [...(pendingToolRows.get(name) || []), row]);
          $("chat-state").textContent = `● Using ${name.replaceAll("_", " ")}`;
        } else if (kind === "mcp-execution") {
          completeToolActivity(part);
          if (part.tool_name === "search_restaurants" && part.status === "success" && Array.isArray(part.result?.results)) verifiedRecommendations = part.result.results;
          if (["add_to_cart", "update_cart_item", "remove_cart_item", "clear_cart"].includes(part.tool_name) && part.status === "success") basketChangedThisTurn = true;
          if (part.tool_name === "search_restaurants" && part.status === "success" && !part.context_replay) {
            const ids = (part.result?.results || []).map(item => item.dish_id).filter(id => /^D\d{4}$/.test(id));
            if (ids.length) state.chatRecommendations = [{ arguments: part.arguments || {}, dish_ids: ids }];
          }
          if (part.tool_name === "preview_order" && part.status === "success" && typeof part.result?.confirmation_id === "string") state.chatActiveConfirmationId = part.result.confirmation_id;
        } else if (kind === "evaluation-metrics") {
          window.genieLastChatMetrics = part;
        } else if (kind === "order-approval") {
          if (["placed", "already_placed", "expired", "stale", "unavailable"].includes(part.status)) state.chatActiveConfirmationId = null;
          if (["placed", "already_placed"].includes(part.status) && typeof part.order_id === "string") {
            void refreshCart();
            void window.refreshOrderHistory?.();
            void window.track(part.order_id);
            if (part.status === "placed") archiveToolActivity(`Order ${part.order_id}`);
          }
        }
      }
    }
    answer.classList.remove("is-streaming");
    if (answerText) {
      if (!basketChangedThisTurn) appendVerifiedRecommendationCards(answer, verifiedRecommendations, answerText);
      state.chatMessages.push({ role: "assistant", content: answerText });
      if (window.genieVoiceOutput && "speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(answerText));
    } else answer.remove();
  } catch (error) {
    answer.classList.remove("is-streaming");
    answer.textContent = error.message;
    answer.classList.add("chat-error");
    message(error.message, true);
    event("chat · failed", false);
  } finally {
    $("chat-send").disabled = !state.token;
    $("chat-input").disabled = !state.token;
    $("voice-btn").disabled = !state.token;
    $("chat-state").textContent = state.token ? "● Ready" : "● Sign in to chat";
    $("chat-state").classList.remove("is-thinking");
    if (state.token) $("chat-input").focus();
  }
}

$("chat-send").onclick = sendChat;
$("chat-input").onkeydown = keyEvent => { if (keyEvent.key === "Enter" && !keyEvent.shiftKey) { keyEvent.preventDefault(); sendChat(); } };
