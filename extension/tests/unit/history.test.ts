import { afterEach, describe, expect, it, vi } from "vitest";
import { clampHistory, extensionFetch } from "../../src/api";

describe("draft history limit", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clamps a 9000-character turn to 8000 before sending", async () => {
    const sent: { history: { content: string }[] }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ text: "Kept.", model: "qwen3:8b" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }));
    const history = clampHistory([{ role: "user", content: "x".repeat(9000) }]);
    expect(history[0].content).toHaveLength(8000);
    const result = await extensionFetch({ port: 8853, token: "token" }, "/api/extension/draft", {
      method: "POST",
      body: { history },
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(sent[0].history[0].content).toHaveLength(8000);
    expect(sent[0].history[0].content.length).toBeLessThanOrEqual(8000);
  });
});
