import { describe, expect, it } from "vitest";
import { endpoint } from "../../src/api";
import { explainFailure } from "../../src/errors";
import { badgeFor, defaultIncluded } from "../../src/plan-ui";
import type { PlanField } from "../../src/types";

function plan(partial: Partial<PlanField>): PlanField {
  return {
    field_id: "f",
    value: null,
    source: "none",
    matched_key: null,
    needs_ai: false,
    note: null,
    ...partial,
  };
}

describe("plan presentation and loopback calls", () => {
  it("names each source the way the side panel shows it", () => {
    expect(badgeFor({ type: "text" }, plan({ source: "profile", value: "Ada" }))).toBe("Profile");
    expect(badgeFor({ type: "textarea" }, plan({ source: "saved_answer", value: "Because" }))).toBe("Saved answer");
    expect(badgeFor({ type: "textarea" }, plan({ needs_ai: true }))).toBe("Needs AI");
    expect(badgeFor({ type: "select" }, plan({ note: "Answer yourself" }))).toBe("Answer yourself");
    expect(badgeFor({ type: "file" }, plan({ note: "Attach manually" }))).toBe("Attach manually");
  });

  it("includes only values the extension can write", () => {
    expect(defaultIncluded({ type: "text" }, plan({ source: "profile", value: "Ada" }))).toBe(true);
    expect(defaultIncluded({ type: "textarea" }, plan({ needs_ai: true, value: null }))).toBe(false);
    expect(defaultIncluded({ type: "file" }, plan({ note: "Attach manually" }))).toBe(false);
    expect(defaultIncluded({ type: "select" }, plan({ note: "Answer yourself" }))).toBe(false);
    expect(defaultIncluded({ type: "checkbox" }, plan({ source: "profile", value: false }))).toBe(false);
    expect(defaultIncluded({ type: "checkbox" }, plan({ source: "profile", value: true }))).toBe(true);
  });

  it("explains unpaired, offline, and missing AI in plain words", () => {
    expect(explainFailure(401, "extension_unpaired")).toMatch(/not paired/i);
    expect(explainFailure(null, null, "network")).toMatch(/not running/i);
    expect(explainFailure(503, "ai_unavailable")).toMatch(/Ollama/);
    expect(explainFailure(504, "ai_timeout", "timeout")).toMatch(/too long/i);
  });

  it("helps the user recover from an incomplete model draft", () => {
    expect(explainFailure(502, "ai_incomplete")).toMatch(/did not finish.*shorter instruction/i);
  });

  it("never builds a URL that is not loopback extension API", () => {
    expect(endpoint(8823, "/api/extension/status")).toBe("http://127.0.0.1:8823/api/extension/status");
    expect(endpoint(8771, "/api/profile")).toBeNull();
    expect(endpoint(0, "/api/extension/status")).toBeNull();
    expect(endpoint(8823, "http://example.com/api/extension/status")).toBeNull();
  });
});
