import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { detectSite, scanDocument } from "../../src/extract";
import { mergeFrameScans } from "../../src/merge";
import type { PageField } from "../../src/types";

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

function field(fields: PageField[], label: string): PageField {
  const found = fields.find((item) => item.label === label);
  if (!found) throw new Error(`missing “${label}”. Have: ${fields.map((item) => item.label).join(" | ")}`);
  return found;
}

describe("label extraction", () => {
  it("reads a Greenhouse application and skips hidden controls", () => {
    const doc = load("greenhouse.html", "https://boards.greenhouse.io/acme/jobs/1");
    const scan = scanDocument(doc, "https://boards.greenhouse.io/acme/jobs/1");
    expect(scan.page.site).toBe("greenhouse");
    expect(scan.page.host).toBe("boards.greenhouse.io");
    expect(scan.job_description).toContain("tools for careful people");
    expect(scan.job_description).not.toContain("First Name");
    expect(scan.description_specific).toBe(true);

    const labels = scan.fields.map((item) => item.label);
    expect(labels).not.toContain("Trap field");
    expect(labels).not.toContain("utf8");

    const first = field(scan.fields, "First Name");
    expect(first.type).toBe("text");
    expect(first.required).toBe(true);
    expect(first.name).toBe("job_application[first_name]");
    expect(first.autocomplete).toBe("given-name");
    expect(doc.getElementById("first_name")?.getAttribute("data-bearplans-field")).toBe(first.field_id);

    const email = field(scan.fields, "Email");
    expect(email.type).toBe("email");
    expect(email.placeholder).toBe("you@school.edu");

    const phone = field(scan.fields, "Phone");
    expect(phone.type).toBe("tel");

    const sponsorship = field(scan.fields, "Will you now or in the future require sponsorship?");
    expect(sponsorship.type).toBe("select");
    expect(sponsorship.options).toEqual(["Select...", "Yes", "No"]);
    expect(sponsorship.required).toBe(true);

    const why = field(scan.fields, "Why do you want to work at Acme?");
    expect(why.type).toBe("textarea");
    expect(why.max_length).toBe(500);
    expect(why.required).toBe(true);

    const resume = field(scan.fields, "Resume/CV");
    expect(resume.type).toBe("file");

    const gender = field(scan.fields, "Gender");
    expect(gender.type).toBe("select");
    expect(gender.options).toContain("Decline to self-identify");

    const again = scanDocument(doc, "https://boards.greenhouse.io/acme/jobs/1");
    expect(again.fields.map((item) => item.field_id)).toEqual(scan.fields.map((item) => item.field_id));
  });

  it("reads a Lever application, including a radio group question", () => {
    const doc = load("lever.html", "https://jobs.lever.co/acme/product-engineer");
    const scan = scanDocument(doc, "https://jobs.lever.co/acme/product-engineer");
    expect(scan.page.site).toBe("lever");
    expect(scan.job_description).toContain("hiring product");
    const name = field(scan.fields, "Full name");
    expect(name.required).toBe(true);
    expect(name.autocomplete).toBe("name");
    const relocate = field(scan.fields, "Are you willing to relocate?");
    expect(relocate.type).toBe("radio");
    expect(relocate.options).toEqual(["Yes", "No"]);
    expect(scan.fields.filter((item) => item.type === "radio")).toHaveLength(1);
    const linkedin = field(scan.fields, "LinkedIn URL");
    expect(linkedin.type).toBe("url");
    expect(linkedin.placeholder).toContain("linkedin.com");
    expect(field(scan.fields, "Why do you want to join?").type).toBe("textarea");
  });

  it("reads a generic form: aria-label, legend, nearby question, and groups", () => {
    const doc = load("generic.html", "http://127.0.0.1:8823/fixtures/generic.html");
    const scan = scanDocument(doc, "http://127.0.0.1:8823/fixtures/generic.html");
    expect(scan.page.site).toBe("generic");
    expect(scan.job_description).toContain("line-following rover");
    expect(field(scan.fields, "Email").type).toBe("email");
    expect(field(scan.fields, "City").autocomplete).toBe("address-level2");
    const relocate = field(scan.fields, "Are you willing to relocate?");
    expect(relocate.type).toBe("radio");
    expect(relocate.options).toEqual(["Yes", "No"]);
    const languages = field(scan.fields, "Which languages do you use?");
    expect(languages.type).toBe("checkbox");
    expect(languages.options).toEqual(["TypeScript", "Python"]);
    expect(field(scan.fields, "What is your GitHub URL?").type).toBe("url");
    expect(scan.fields.map((item) => item.label)).not.toContain("Hidden note");
    expect(scan.fields.map((item) => item.label)).not.toContain("csrf");
  });

  it("covers each label source on a small page", () => {
    const html = `<!doctype html><body>
      <label for="by-for">By for</label><input id="by-for">
      <label>Wrapped <input id="wrapped"></label>
      <span id="aria-id">By aria id</span><input aria-labelledby="aria-id">
      <input aria-label="By aria label">
      <fieldset><legend>By legend</legend><label><input type="radio" name="g" value="a"> One</label></fieldset>
      <div class="question">By nearby question?</div><div><input id="near"></div>
    </body>`;
    const doc = new JSDOM(html, { url: "https://example.test/job", pretendToBeVisual: true }).window.document;
    const labels = scanDocument(doc, "https://example.test/job").fields.map((item) => item.label);
    expect(labels).toContain("By for");
    expect(labels).toContain("Wrapped");
    expect(labels).toContain("By aria id");
    expect(labels).toContain("By aria label");
    expect(labels).toContain("By legend");
    expect(labels).toContain("By nearby question?");
  });

  it("caps the job description at 20 000 characters", () => {
    const huge = "word ".repeat(5000);
    const html = `<!doctype html><body><div class="job__description">${huge}</div></body>`;
    const doc = new JSDOM(html, { url: "https://job-boards.greenhouse.io/acme/jobs/9" }).window.document;
    const scan = scanDocument(doc, "https://job-boards.greenhouse.io/acme/jobs/9");
    expect(scan.job_description.length).toBe(20_000);
    expect(scan.page.site).toBe("greenhouse");
  });

  it("merges an embedded Greenhouse frame with the parent page", () => {
    const parentUrl = "https://jobs.acme.test/roles/1";
    const frameUrl = "https://job-boards.greenhouse.io/acme/jobs/1/embed";
    const parent = load("greenhouse-embed.html", parentUrl);
    const frame = load("greenhouse-frame.html", frameUrl);
    const merged = mergeFrameScans(
      [scanDocument(parent, parentUrl), scanDocument(frame, frameUrl)],
      parentUrl,
    );
    expect(merged.page.url).toBe(parentUrl);
    expect(merged.page.site).toBe("greenhouse");
    expect(merged.job_description).toContain("Embedded Greenhouse");
    expect(merged.fields.map((item) => item.label)).toContain("First Name");
    expect(merged.fields.map((item) => item.label)).not.toContain("Software Engineer");
  });

  it("detects the MVP hosts", () => {
    const doc = new JSDOM("<!doctype html><body></body>", { url: "https://example.test/" }).window.document;
    expect(detectSite("boards.greenhouse.io", doc)).toBe("greenhouse");
    expect(detectSite("job-boards.greenhouse.io", doc)).toBe("greenhouse");
    expect(detectSite("jobs.lever.co", doc)).toBe("lever");
    expect(detectSite("example.test", doc)).toBe("generic");
  });
});
