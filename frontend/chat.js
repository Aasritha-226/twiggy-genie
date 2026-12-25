const pendingToolRows = new Map();

function addChatBubble(text, who = "genie") {
  const node = document.createElement("div");
  node.className = "chat-bubble " + (who === "user" ? "user-bubble" : "genie-bubble");
  node.textContent = text;
  $("chat-history").appendChild(node);
  $("chat-history").scrollTop = $("chat-history").scrollHeight;
  return node;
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
  const activity = $("chat-activity");
  activity.querySelector(".activity-empty")?.remove();
  activity.appendChild(row);
  while (activity.children.length > 8) activity.firstElementChild.remove();
  activity.scrollLeft = activity.scrollWidth;
  return row;
}

function completeToolActivity(execution) {
  const queue = pendingToolRows.get(execution.tool_name) || [];
  const row = queue.shift() || addToolActivity(execution.tool_name, execution.status);
  if (queue.length) pendingToolRows.set(execution.tool_name, queue);
  else pendingToolRows.delete(execution.tool_name);
  const status = execution.status === "success" ? "success" : "error";
  row.classList.remove("is-running", "is-success", "is-error");
  row.classList.add(`is-${status}`);
  row.querySelector(".chat-tool-status").textContent = status === "success" ? "Complete" : "Failed";
  row.querySelector(".chat-tool-duration").textContent = `${Number(execution.duration_ms) || 0} ms`;
  event(`${execution.tool_name} · ${status} · ${Number(execution.duration_ms) || 0} ms`, status === "success");
  if (status === "success" && ["add_to_cart", "update_cart_item", "remove_cart_item", "clear_cart"].includes(execution.tool_name)) void refreshCart();
}

async function sendChat() {
  if (!state.token) { $("auth-dialog").showModal(); return; }
  if (typeof ensureDeliveryLocation === "function" && !ensureDeliveryLocation()) return;
  const text = $("chat-input").value.trim();
  if (!text) return;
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
  try {
    const response = await fetch(apiBase + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.token}`, "X-Genie-Conversation-Id": state.conversationId },
      body: JSON.stringify({ messages: state.chatMessages }),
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
        if (kind === "text-delta") {
          answer.textContent += part.text ?? part.delta ?? "";
          $("chat-history").scrollTop = $("chat-history").scrollHeight;
        } else if (kind === "mcp-start") {
          const name = part.tool_name || "mcp_tool";
          const row = addToolActivity(name, "running");
          pendingToolRows.set(name, [...(pendingToolRows.get(name) || []), row]);
          $("chat-state").textContent = `● Using ${name.replaceAll("_", " ")}`;
        } else if (kind === "mcp-execution") {
          completeToolActivity(part);
        } else if (kind === "evaluation-metrics") {
          window.genieLastChatMetrics = part;
        }
      }
    }
    answer.classList.remove("is-streaming");
    if (answer.textContent) {
      state.chatMessages.push({ role: "assistant", content: answer.textContent });
      if (window.genieVoiceOutput && "speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(answer.textContent));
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
