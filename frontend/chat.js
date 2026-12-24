const chatMessages = [];
function addChatBubble(text, who = "genie") {
  const node = document.createElement("div");
  node.className = "chat-bubble " + (who === "user" ? "user-bubble" : "genie-bubble");
  node.textContent = text;
  $("chat-history").appendChild(node);
  $("chat-history").scrollTop = $("chat-history").scrollHeight;
  return node;
}
async function sendChat() {
  if (!state.token) { $("auth-dialog").showModal(); return; }
  const text = $("chat-input").value.trim();
  if (!text) return;
  $("chat-input").value = "";
  addChatBubble(text, "user");
  chatMessages.push({ role: "user", content: text });
  $("chat-send").disabled = true;
  const answer = addChatBubble("", "genie");
  let buffer = "";
  try {
    const response = await fetch(apiBase + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.token}`, "X-Genie-Conversation-Id": state.conversationId },
      body: JSON.stringify({ messages: chatMessages }),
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
        const part = JSON.parse(raw);
        if (kind === "text-delta") {
          answer.textContent += part.text ?? part.delta ?? "";
          $("chat-history").scrollTop = $("chat-history").scrollHeight;
        } else if (kind.includes("tool-call") || kind.includes("tool-input")) {
          const label = part.toolName || part.name || "MCP tool";
          const activity = document.createElement("div");
          activity.className = "chat-tool";
          activity.textContent = "Using " + label.replaceAll("_", " ");
          $("chat-history").appendChild(activity);
          event(label + " · running");
        } else if (kind.includes("tool-result") || kind.includes("tool-output")) {
          event((part.toolName || part.name || "MCP tool") + " · completed");
        }
      }
    }
    if (answer.textContent) {
      chatMessages.push({ role: "assistant", content: answer.textContent });
      if (window.genieVoiceOutput && "speechSynthesis" in window) {
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(answer.textContent));
      }
    }
    else answer.remove();
  } catch (error) {
    answer.textContent = error.message;
    message(error.message, true);
    event("chat · failed", false);
  } finally {
    $("chat-send").disabled = false;
    $("chat-input").focus();
  }
}
$("chat-send").onclick = sendChat;
$("chat-input").onkeydown = event => { if (event.key === "Enter") sendChat(); };
