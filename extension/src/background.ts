import { clampHistory, clampInstruction, clampPlanBody, extensionFetch } from "./api";
import { mergeFillResults } from "./fill";
import { mergeFrameScans } from "./merge";
import { loadSettings, normalizePort, saveSettings } from "./settings";
import type { FillCommand, FillFieldResult, FrameScan, PageField, PageInfo, PlanField } from "./types";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
  /* Older Chrome builds reject this until the panel exists. The click handler below still opens it. */
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
});

chrome.action.onClicked.addListener((tab) => {
  if (tab.id == null) return;
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => undefined);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!fromExtensionPage(sender)) {
    sendResponse({ ok: false, message: "BearPlans ignored a request that did not come from the extension." });
    return false;
  }
  handle(message as ExtensionMessage)
    .then(sendResponse)
    .catch(() => sendResponse({ ok: false, message: "BearPlans hit an unexpected problem. Try again." }));
  return true;
});

function fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && Boolean(sender.url?.startsWith(`chrome-extension://${chrome.runtime.id}/`));
}

type ExtensionMessage =
  | { type: "get-settings" }
  | { type: "save-settings"; port: number; token: string }
  | { type: "test-connection"; port: number; token: string }
  | { type: "status" }
  | { type: "scan" }
  | { type: "draft"; body: DraftMessage }
  | { type: "save-answer"; question: string; answer: string }
  | { type: "fill"; commands: FillCommand[] };

interface DraftMessage {
  page: PageInfo;
  job_description: string;
  field: PageField;
  instruction?: string;
  history?: { role: "user" | "assistant"; content: string }[];
}

type Reply = { ok: true; message?: string; [key: string]: unknown } | { ok: false; message: string; [key: string]: unknown };

async function handle(message: ExtensionMessage): Promise<Reply> {
  switch (message.type) {
    case "get-settings": {
      const settings = await loadSettings();
      return { ok: true, port: settings.port, token: settings.token };
    }
    case "save-settings":
      return persist(message.port, message.token);
    case "test-connection": {
      const saved = await persist(message.port, message.token);
      if (!saved.ok) return saved;
      return readStatus();
    }
    case "status":
      return readStatus();
    case "scan":
      return scanJob();
    case "draft":
      return draft(message.body);
    case "save-answer":
      return saveAnswer(message.question, message.answer);
    case "fill":
      return fillJob(message.commands);
    default:
      return { ok: false, message: "Unknown request." };
  }
}

async function persist(portValue: number, token: string): Promise<Reply> {
  const port = normalizePort(portValue);
  if (port == null) return { ok: false, message: "Enter a port between 1 and 65535. BearPlans uses 8771 unless you changed it." };
  await saveSettings(port, token);
  return { ok: true };
}

async function readStatus(): Promise<Reply> {
  const settings = await loadSettings();
  if (!settings.token.trim()) {
    return { ok: false, message: "This extension is not paired. In BearPlans, open the job helper and copy a new token into the extension options." };
  }
  const result = await extensionFetch(settings, "/api/extension/status");
  if (!result.ok) return { ok: false, message: result.message };
  const body = result.body as {
    ai_available?: boolean;
    model?: string | null;
    profile_filled?: boolean;
    app?: string;
  };
  return {
    ok: true,
    app: body.app ?? "BearPlans",
    ai_available: Boolean(body.ai_available),
    model: body.model ?? null,
    profile_filled: Boolean(body.profile_filled),
    port: settings.port,
  };
}

async function scanJob(): Promise<Reply> {
  const tab = await jobTab();
  if (!tab?.id) {
    return { ok: false, message: "Open the application tab, then scan again." };
  }
  let frames: Array<FrameScan | null>;
  try {
    await inject(tab.id);
    const injected = await runInTab<FrameScan | null>(tab.id, scanFrame);
    frames = injected.map((entry) => entry.result ?? null);
  } catch {
    return {
      ok: false,
      message: "BearPlans cannot read this page. Click the BearPlans icon on a Greenhouse, Lever, or other application tab, then scan again.",
    };
  }
  const scan = mergeFrameScans(frames.filter((frame): frame is FrameScan => frame != null), tab.url);
  if (scan.fields.length === 0) {
    return { ok: true, page: scan.page, job_description: scan.job_description, fields: [], plan: [] };
  }
  const settings = await loadSettings();
  const planned = await extensionFetch(settings, "/api/extension/fill-plan", {
    method: "POST",
    body: clampPlanBody({
      page: scan.page,
      job_description: scan.job_description,
      fields: scan.fields,
    }),
  });
  if (!planned.ok) {
    return { ok: false, message: planned.message, page: scan.page, fields: scan.fields };
  }
  const body = planned.body as { fields?: PlanField[] };
  return {
    ok: true,
    page: scan.page,
    job_description: scan.job_description,
    fields: scan.fields,
    plan: Array.isArray(body.fields) ? body.fields : [],
  };
}

async function draft(body: DraftMessage): Promise<Reply> {
  const settings = await loadSettings();
  const result = await extensionFetch(settings, "/api/extension/draft", {
    method: "POST",
    body: {
      page: body.page,
      job_description: (body.job_description || "").slice(0, 20_000),
      field: body.field,
      instruction: clampInstruction(body.instruction),
      history: clampHistory(body.history ?? []),
    },
  });
  if (!result.ok) return { ok: false, message: result.message };
  const payload = result.body as { text?: string; model?: string };
  return { ok: true, text: payload.text ?? "", model: payload.model ?? null };
}

async function saveAnswer(question: string, answer: string): Promise<Reply> {
  const settings = await loadSettings();
  const result = await extensionFetch(settings, "/api/extension/answers", {
    method: "POST",
    body: { question: question.slice(0, 1_000), answer: answer.slice(0, 10_000) },
  });
  if (!result.ok) return { ok: false, message: result.message };
  return { ok: true, answer: result.body };
}

async function fillJob(commands: FillCommand[]): Promise<Reply> {
  const safe = commands.filter((command) => command.type !== "file" && command.value != null);
  const tab = await jobTab();
  if (!tab?.id) return { ok: false, message: "Open the application tab, then fill again." };
  try {
    await inject(tab.id);
    const injected = await runInTab<FillFieldResult[]>(tab.id, fillFrame, safe);
    const results = mergeFillResults(injected.map((entry) => entry.result ?? []));
    const known = new Set(results.map((result) => result.field_id));
    for (const command of safe) {
      if (!known.has(command.field_id)) {
        results.push({ field_id: command.field_id, filled: false, reason: "Not on this page" });
      }
    }
    return { ok: true, results };
  } catch {
    return { ok: false, message: "BearPlans could not write into this page. Scan it again, then fill." };
  }
}

async function jobTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const usable = (tab: chrome.tabs.Tab) => {
    const url = tab.url || "";
    return url.startsWith("http://") || url.startsWith("https://");
  };
  const active = tabs.find((tab) => tab.active && usable(tab));
  if (active) return active;
  const pages = tabs.filter(usable);
  return pages.length > 0 ? pages[pages.length - 1] : null;
}

async function inject(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  }
}

async function runInTab<T>(tabId: number, func: (...args: any[]) => T, ...args: unknown[]): Promise<Array<{ result?: T }>> {
  const run = (allFrames: boolean) => chrome.scripting.executeScript({
    target: allFrames ? { tabId, allFrames: true } : { tabId },
    func,
    args,
  } as never) as Promise<Array<{ result?: T }>>;
  try {
    return await run(true);
  } catch {
    return await run(false);
  }
}

/** Serialized into the page. Must not close over module bindings. */
function scanFrame(): FrameScan | null {
  try {
    const content = globalThis.BearPlansContent;
    return content ? content.scan() : null;
  } catch {
    return null;
  }
}

/** Serialized into the page. Must not close over module bindings. */
function fillFrame(commands: FillCommand[]): FillFieldResult[] {
  try {
    const content = globalThis.BearPlansContent;
    return content ? content.fill(commands) : [];
  } catch {
    return [];
  }
}
