const portQuery = document.querySelector<HTMLInputElement>("#port");
const tokenQuery = document.querySelector<HTMLInputElement>("#token");
const messageQuery = document.querySelector<HTMLParagraphElement>("#message");
const formQuery = document.querySelector<HTMLFormElement>("#pairing");
const testQuery = document.querySelector<HTMLButtonElement>("#test");

if (!portQuery || !tokenQuery || !messageQuery || !formQuery || !testQuery) {
  throw new Error("Options page is missing its form.");
}

const portInput: HTMLInputElement = portQuery;
const tokenInput: HTMLInputElement = tokenQuery;
const message: HTMLParagraphElement = messageQuery;
const form: HTMLFormElement = formQuery;
const testButton: HTMLButtonElement = testQuery;

void load();

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void saveOnly();
});

testButton.addEventListener("click", () => {
  void testConnection();
});

async function load(): Promise<void> {
  const response = await chrome.runtime.sendMessage({ type: "get-settings" }) as { ok: boolean; port?: number; token?: string; message?: string };
  if (!response?.ok) {
    show(response?.message || "Could not read the saved pairing.", false);
    return;
  }
  portInput.value = String(response.port ?? 8771);
  tokenInput.value = response.token ?? "";
}

async function saveOnly(): Promise<void> {
  const response = await chrome.runtime.sendMessage({
    type: "save-settings",
    port: Number(portInput.value),
    token: tokenInput.value,
  }) as { ok: boolean; message?: string };
  show(response.ok ? "Saved on this Mac." : (response.message || "Could not save."), response.ok);
}

async function testConnection(): Promise<void> {
  testButton.disabled = true;
  show("Checking BearPlans…", true);
  try {
    const response = await chrome.runtime.sendMessage({
      type: "test-connection",
      port: Number(portInput.value),
      token: tokenInput.value,
    }) as { ok: boolean; message?: string; ai_available?: boolean; model?: string | null; profile_filled?: boolean };
    if (!response.ok) {
      show(response.message || "Could not reach BearPlans.", false);
      return;
    }
    const ai = response.ai_available
      ? `Local AI is ready${response.model ? ` (${response.model})` : ""}.`
      : "Local AI is unavailable. Drafts need Ollama on this Mac.";
    const profile = response.profile_filled ? "A profile is saved." : "The profile is still empty.";
    show(`Connected to BearPlans. ${profile} ${ai}`, true);
  } finally {
    testButton.disabled = false;
  }
}

function show(text: string, ok: boolean): void {
  message.hidden = false;
  message.textContent = text;
  message.dataset.state = ok ? "ok" : "bad";
}
