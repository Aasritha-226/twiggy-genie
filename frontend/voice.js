window.genieVoiceOutput = false;
$("voice-replies").onclick = () => {
  window.genieVoiceOutput = !window.genieVoiceOutput;
  $("voice-replies").textContent = window.genieVoiceOutput ? "🔊" : "🔈";
  $("voice-replies").title = window.genieVoiceOutput ? "Turn spoken replies off" : "Turn spoken replies on";
  $("voice-replies").setAttribute("aria-pressed", String(window.genieVoiceOutput));
};
const GenieSpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (GenieSpeechRecognition) {
  const recognition = new GenieSpeechRecognition();
  recognition.lang = "en-IN";
  recognition.interimResults = false;
  recognition.onstart = () => $("voice-btn").classList.add("listening");
  recognition.onend = () => $("voice-btn").classList.remove("listening");
  recognition.onerror = () => message("Voice input could not start. You can type your request instead.", true);
  recognition.onresult = result => {
    $("chat-input").value = result.results[0][0].transcript;
    sendChat();
  };
  $("voice-btn").onclick = () => recognition.start();
} else {
  $("voice-btn").title = "Voice input is not supported in this browser";
  $("voice-btn").onclick = () => message("Voice input is not supported in this browser. Try a recent Chrome browser.", true);
}
