import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { scanDocument } from "../../src/extract";
import { fillFields, mergeFillResults } from "../../src/fill";
import type { FillCommand, PageField } from "../../src/types";

function fixtureFile(name: string): string {
  const candidates = [
    path.join(process.cwd(), "tests", "fixtures", name),
    path.join(process.cwd(), "extension", "tests", "fixtures", name),
  ];
  return candidates.find((item) => existsSync(item)) ?? candidates[0];
}

function load(name: string, url: string): Document {
  const html = readFileSync(fixtureFile(name), "utf8");
  return new JSDOM(html, { url, pretendToBeVisual: true, runScripts: "dangerously" }).window.document;
}

function byLabel(fields: PageField[], label: string): PageField {
  const found = fields.find((item) => item.label === label);
  if (!found) throw new Error(`missing ${label}`);
  return found;
}

function command(field: PageField, value: FillCommand["value"]): FillCommand {
  return { field_id: field.field_id, type: field.type, value };
}

describe("filling", () => {
  it("writes Greenhouse text, select, and textarea without submitting", () => {
    const doc = load("greenhouse.html", "https://boards.greenhouse.io/acme/jobs/1");
    let submits = 0;
    let clicks = 0;
    doc.querySelector("form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      submits += 1;
    });
    doc.getElementById("submit-application")?.addEventListener("click", () => {
      clicks += 1;
    });
    const scan = scanDocument(doc, "https://boards.greenhouse.io/acme/jobs/1");
    const first = byLabel(scan.fields, "First Name");
    const email = byLabel(scan.fields, "Email");
    const sponsorship = byLabel(scan.fields, "Will you now or in the future require sponsorship?");
    const why = byLabel(scan.fields, "Why do you want to work at Acme?");
    const resume = byLabel(scan.fields, "Resume/CV");
    const results = fillFields(doc, [
      command(first, "Ada"),
      command(email, "ada@example.com"),
      command(sponsorship, "no"),
      command(why, "I built a line-following rover."),
      command(resume, "resume.pdf"),
      { field_id: "missing", type: "text", value: "nope" },
    ]);
    expect(doc.querySelector<HTMLInputElement>("#first_name")?.value).toBe("Ada");
    expect(doc.querySelector<HTMLInputElement>("#email")?.value).toBe("ada@example.com");
    expect(doc.querySelector<HTMLSelectElement>("#sponsorship")?.value).toBe("no");
    expect(doc.querySelector("textarea")?.value).toBe("I built a line-following rover.");
    expect(doc.querySelector<HTMLInputElement>("#resume")?.value).toBe("");
    expect(doc.getElementById("first_name")?.classList.contains("bearplans-filled")).toBe(true);
    expect(results.find((item) => item.field_id === resume.field_id)?.reason).toBe("Attach manually");
    expect(results.find((item) => item.field_id === "missing")?.filled).toBe(false);
    expect(submits).toBe(0);
    expect(clicks).toBe(0);
    expect(doc.documentElement.dataset.submitted).toBeUndefined();
  });

  it("sets Lever radios and checks the chosen option only", () => {
    const doc = load("lever.html", "https://jobs.lever.co/acme/product-engineer");
    const scan = scanDocument(doc, "https://jobs.lever.co/acme/product-engineer");
    const relocate = byLabel(scan.fields, "Are you willing to relocate?");
    const [result] = fillFields(doc, [command(relocate, "Yes")]);
    expect(result?.filled).toBe(true);
    const radios = [...doc.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    expect(radios.find((radio) => radio.value === "yes")?.checked).toBe(true);
    expect(radios.find((radio) => radio.value === "no")?.checked).toBe(false);
  });

  it("updates a React-controlled input and a checkbox group", () => {
    const doc = load("generic.html", "http://127.0.0.1:8823/fixtures/generic.html");
    const email = doc.getElementById("email") as HTMLInputElement;
    const mirror = doc.getElementById("react-mirror");
    const view = doc.defaultView;
    if (!view) throw new Error("fixture window missing");
    email.value = "skipped@example.com";
    email.dispatchEvent(new view.Event("input", { bubbles: true }));
    expect(mirror?.textContent).toBe("");

    const scan = scanDocument(doc, "http://127.0.0.1:8823/fixtures/generic.html");
    const emailField = byLabel(scan.fields, "Email");
    const languages = byLabel(scan.fields, "Which languages do you use?");
    const heard: string[] = [];
    email.addEventListener("input", () => heard.push("input"));
    email.addEventListener("change", () => heard.push("change"));
    email.addEventListener("blur", () => heard.push("blur"));
    const results = fillFields(doc, [
      command(emailField, "ada@example.com"),
      command(languages, ["TypeScript"]),
    ]);
    expect(results.every((item) => item.filled)).toBe(true);
    expect(email.value).toBe("ada@example.com");
    expect(mirror?.textContent).toBe("ada@example.com");
    expect(heard).toEqual(["input", "change", "blur"]);
    const boxes = [...doc.querySelectorAll<HTMLInputElement>("input[name=languages]")];
    expect(boxes.find((box) => box.value === "typescript")?.checked).toBe(true);
    expect(boxes.find((box) => box.value === "python")?.checked).toBe(false);
  });

  it("keeps a filled result from the frame that owns the field", () => {
    const merged = mergeFillResults([
      [{ field_id: "a", filled: false, reason: "Not on this page" }],
      [{ field_id: "a", filled: true }],
      [{ field_id: "b", filled: false, reason: "No option matches “Maybe”" }],
      [{ field_id: "b", filled: false, reason: "Not on this page" }],
    ]);
    expect(merged).toEqual([
      { field_id: "a", filled: true },
      { field_id: "b", filled: false, reason: "No option matches “Maybe”" },
    ]);
  });
});
