export const PORT_KEY = "bearplans.port";
export const TOKEN_KEY = "bearplans.token";
export const DEFAULT_PORT = 8771;

export function normalizePort(value: unknown): number | null {
  const port = typeof value === "number"
    ? value
    : typeof value === "string" && /^\d+$/.test(value.trim())
      ? Number(value.trim())
      : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

export async function loadSettings(): Promise<{ port: number; token: string }> {
  const stored = await chrome.storage.local.get([PORT_KEY, TOKEN_KEY]);
  const token = typeof stored[TOKEN_KEY] === "string" ? stored[TOKEN_KEY] : "";
  return { port: normalizePort(stored[PORT_KEY]) ?? DEFAULT_PORT, token };
}

export async function saveSettings(port: number, token: string): Promise<void> {
  await chrome.storage.local.set({
    [PORT_KEY]: port,
    [TOKEN_KEY]: token.replace(/[\r\n]/g, "").trim(),
  });
}
