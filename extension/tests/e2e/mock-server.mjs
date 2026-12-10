import http from "node:http";
import fs from "node:fs";
import path from "node:path";

export const TOKEN = "test-token-bearplans";
export const PORT = 8823;

export const PROFILE = {
  revision: 1,
  full_name: "Ada Lovelace",
  preferred_name: "Ada",
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.com",
  phone: "510-555-0100",
  city: "Berkeley",
  region: "CA",
  country: "United States",
  linkedin_url: "https://www.linkedin.com/in/ada",
  github_url: "https://github.com/ada",
  work_authorization: "US citizen",
  requires_sponsorship: false,
  willing_to_relocate: true,
  earliest_start_date: "2026-06-01",
  education: [{ school: "UC Berkeley", degree: "B.A.", major: "Computer Science", gpa: "3.9", end_date: "2026-05" }],
  skills: ["TypeScript", "robotics"],
  resume_text: "Built a robotics project: a line-following rover.",
  updated_at: "2026-12-07T00:00:00Z",
};

const fixtureRoot = path.resolve(import.meta.dirname, "../fixtures");
const answers = [];
let answerSeq = 1;

const RULES = [
  { key: "first_name", test: /first[\s_-]*name|given-name|given name/i, value: () => PROFILE.first_name },
  { key: "last_name", test: /last[\s_-]*name|family-name|family name|surname/i, value: () => PROFILE.last_name },
  { key: "full_name", test: /full[\s_-]*name|\byour name\b|(^|\s)name($|\s)/i, value: () => PROFILE.full_name },
  { key: "email", test: /\be-?mail\b/i, value: () => PROFILE.email },
  { key: "phone", test: /\b(phone|mobile|tel)\b/i, value: () => PROFILE.phone },
  { key: "linkedin_url", test: /linkedin/i, value: () => PROFILE.linkedin_url },
  { key: "github_url", test: /github/i, value: () => PROFILE.github_url },
  { key: "city", test: /\bcity\b|\bbased\b|address-level2|\blocation\b/i, value: () => PROFILE.city },
  { key: "work_authorization", test: /authoriz|eligible to work/i, value: () => PROFILE.work_authorization },
  { key: "requires_sponsorship", test: /sponsor/i, value: () => PROFILE.requires_sponsorship },
  { key: "willing_to_relocate", test: /relocat/i, value: () => PROFILE.willing_to_relocate },
  { key: "school", test: /\b(school|university|college)\b/i, value: () => PROFILE.education[0].school },
];

export function planField(field) {
  const label = `${field.label || ""}`;
  const blob = `${label} ${field.name || ""} ${field.autocomplete || ""}`;
  if (field.type === "file") return empty(field, "Attach manually");
  if (/gender|race|ethnic|veteran|disability|self-identify|eeo/i.test(label)) return empty(field, "Answer yourself");
  for (const rule of RULES) {
    if (!rule.test.test(blob)) continue;
    return fromProfile(field, rule.key, rule.value());
  }
  const saved = answers.find((answer) => similar(answer.question, label));
  if (saved) {
    return { field_id: field.field_id, value: saved.answer, source: "saved_answer", matched_key: null, needs_ai: false, note: null };
  }
  if ((field.type === "textarea" || field.type === "text") && /why|describe|tell us|additional/i.test(label)) {
    return { field_id: field.field_id, value: null, source: "none", matched_key: null, needs_ai: true, note: null };
  }
  return { field_id: field.field_id, value: null, source: "none", matched_key: null, needs_ai: false, note: null };
}

function empty(field, note) {
  return { field_id: field.field_id, value: null, source: "none", matched_key: null, needs_ai: false, note };
}

function fromProfile(field, key, raw) {
  if (typeof raw === "boolean" || field.type === "select" || field.type === "radio") {
    const want = typeof raw === "boolean" ? (raw ? "yes" : "no") : String(raw);
    const picked = pickOption(field, want);
    if ((field.type === "select" || field.type === "radio") && !picked) {
      return { field_id: field.field_id, value: null, source: "none", matched_key: null, needs_ai: false, note: null };
    }
    return { field_id: field.field_id, value: picked ?? want, source: "profile", matched_key: key, needs_ai: false, note: null };
  }
  return { field_id: field.field_id, value: String(raw), source: "profile", matched_key: key, needs_ai: false, note: null };
}

function pickOption(field, want) {
  const target = want.trim().toLowerCase();
  const options = Array.isArray(field.options) ? field.options : [];
  return options.find((option) => option.trim().toLowerCase() === target)
    || options.find((option) => option.trim().toLowerCase().includes(target))
    || null;
}

function similar(left, right) {
  const a = norm(left);
  const b = norm(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 12 && b.length >= 12 && (a.includes(b) || b.includes(a));
}

function norm(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function draftText(body) {
  const instruction = body.instruction || "";
  if (/force-unavailable/i.test(instruction)) return null;
  if (/shorter/i.test(instruction)) return "I built a line-following rover.";
  if (/robotics/i.test(instruction)) return "I want this role because of my robotics project: a line-following rover.";
  return "I like careful work and I built a robotics project: a line-following rover.";
}

export function startMock(port = PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname.startsWith("/fixtures/")) {
      serveFile(res, url.pathname.slice("/fixtures/".length));
      return;
    }
    if (!url.pathname.startsWith("/api/extension/")) {
      send(res, 404, { error: { code: "not_found", message: "No such route." } });
      return;
    }
    const origin = req.headers.origin;
    if (origin && !String(origin).startsWith("chrome-extension://")) {
      send(res, 403, { error: { code: "cross_origin", message: "Requests must come from the BearPlans extension." } });
      return;
    }
    if (req.headers["x-bearplans-token"] !== TOKEN) {
      send(res, 401, { error: { code: "extension_unpaired", message: "Pair the extension from BearPlans." } });
      return;
    }
    readBody(req).then((body) => route(req, res, url.pathname, body)).catch(() => {
      send(res, 422, { error: { code: "invalid_json", message: "The request body was not JSON." } });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function route(req, res, pathname, body) {
  if (req.method === "GET" && pathname === "/api/extension/status") {
    send(res, 200, { ok: true, app: "BearPlans", ai_available: true, model: "qwen3:8b", profile_filled: true });
    return;
  }
  if (req.method === "GET" && pathname === "/api/extension/profile") {
    send(res, 200, PROFILE);
    return;
  }
  if (req.method === "POST" && pathname === "/api/extension/fill-plan") {
    const fields = Array.isArray(body.fields) ? body.fields : null;
    if (!fields || fields.length > 200 || String(body.job_description || "").length > 20_000) {
      send(res, 422, { error: { code: "invalid_body", message: "The page is too large to plan." } });
      return;
    }
    send(res, 200, { fields: fields.map(planField) });
    return;
  }
  if (req.method === "POST" && pathname === "/api/extension/draft") {
    const text = draftText(body);
    if (text == null) {
      send(res, 503, { error: { code: "ai_unavailable", message: "Ollama is not running." } });
      return;
    }
    const limit = Number(body.field?.max_length);
    send(res, 200, { text: Number.isInteger(limit) && limit > 0 ? text.slice(0, limit) : text, model: "qwen3:8b" });
    return;
  }
  if (req.method === "POST" && pathname === "/api/extension/answers") {
    const question = String(body.question || "");
    const answer = String(body.answer || "");
    if (!question || question.length > 1_000 || answer.length > 10_000) {
      send(res, 422, { error: { code: "invalid_body", message: "Question or answer is the wrong length." } });
      return;
    }
    const now = "2026-12-07T20:00:00Z";
    const saved = { id: `ans_${answerSeq++}`, question, answer, created_at: now, updated_at: now };
    answers.unshift(saved);
    send(res, 201, saved);
    return;
  }
  send(res, 404, { error: { code: "not_found", message: "No such route." } });
}

function serveFile(res, name) {
  const file = path.resolve(fixtureRoot, name);
  if (!file.startsWith(fixtureRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    send(res, 404, { error: { code: "not_found", message: "No such fixture." } });
    return;
  }
  const ext = path.extname(file);
  const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8" };
  res.writeHead(200, { "content-type": types[ext] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
}

function readBody(req) {
  if (req.method === "GET" || req.method === "DELETE") return Promise.resolve({});
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error("too big"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(payload), "cache-control": "no-store" });
  res.end(payload);
}
