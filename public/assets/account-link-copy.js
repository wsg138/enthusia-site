export function bindLinkCommand(button, feedback, clipboard = globalThis.navigator?.clipboard) {
  const text = button.querySelector("code");
  const label = button.querySelector("span");
  let current = "";
  let revision = 0;

  function setCommand(command) {
    current = typeof command === "string" ? command : "";
    revision += 1;
    text.textContent = current;
    label.textContent = "Copy command";
    feedback.textContent = "";
    button.hidden = !current;
    button.disabled = !current;
  }

  button.addEventListener("click", async () => {
    const command = current;
    const request = ++revision;
    if (!command) return;
    try {
      await clipboard.writeText(command);
      if (request !== revision) return;
      label.textContent = "Copied";
      feedback.textContent = "Command copied. Paste it in Minecraft chat.";
    } catch {
      if (request !== revision) return;
      label.textContent = "Copy command";
      feedback.textContent = "Couldn’t copy automatically. Select and copy the full command above.";
    }
  });
  setCommand("");
  return { setCommand };
}
