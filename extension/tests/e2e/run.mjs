import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { PORT, PROFILE, TOKEN, startMock } from "./mock-server.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const extensionPath = path.join(root, "dist");
// A check run sets this so screenshots stay out of the committed evidence folder.
const evidence = process.env.BEARPLANS_EXTENSION_EVIDENCE
  ? path.resolve(process.env.BEARPLANS_EXTENSION_EVIDENCE)
  : path.resolve(root, "../docs/reviews/evidence/2026-12-07-job-helper-extension");
fs.mkdirSync(evidence, { recursive: true });

const passed = [];

function log(line) {
  console.log(line);
  fs.appendFileSync(path.join(evidence, "e2e-log.txt"), `${line}\n`);
}

function card(panel, label) {
  const exact = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  return panel.locator("article.field", { has: panel.locator("h2", { hasText: exact }) });
}

async function waitValue(locator, pattern) {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < 10_000) {
    last = await locator.inputValue().catch(() => "");
    if (pattern.test(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`value ${JSON.stringify(last)} did not match ${pattern}`);
}

async function shot(page, scheme, name) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.screenshot({ path: path.join(evidence, name), fullPage: true });
}

async function ensureBrowser() {
  try {
    const browser = await chromium.launch();
    await browser.close();
  } catch (error) {
    const text = String(error);
    if (!/install|Executable doesn't exist|browserType\.launch/i.test(text)) throw error;
    log("installing Playwright Chromium");
    execSync("npx playwright install chromium", { cwd: root, stdio: "inherit" });
  }
}

async function launch() {
  const attempts = [
    { headless: true, extra: [] },
    { headless: false, extra: ["--headless=new"] },
    { headless: false, extra: [] },
  ];
  let last = "the extension did not load";
  for (const attempt of attempts) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bearplans-ext-"));
    const context = await chromium.launchPersistentContext(dir, {
      headless: attempt.headless,
      viewport: { width: 1280, height: 900 },
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        "--no-first-run",
        "--no-default-browser-check",
        ...attempt.extra,
      ],
      ignoreDefaultArgs: ["--disable-extensions"],
    });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 8000 });
      const extensionId = new URL(worker.url()).host;
      log(`browser ready (${attempt.headless ? "headless" : "headed"}${attempt.extra.length ? " new" : ""}) ${extensionId}`);
      return { context, extensionId, dir };
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      await context.close().catch(() => undefined);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  throw new Error(`Could not load the unpacked extension. ${last}`);
}

async function openPanel(context, extensionId) {
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await panel.locator("#status-text", { hasText: "Connected" }).waitFor({ timeout: 10_000 });
  return panel;
}

async function scan(panel) {
  await panel.getByRole("button", { name: "Scan this page" }).click();
  await panel.locator("article.field").first().waitFor({ timeout: 15_000 });
  if (await panel.locator("#banner").isVisible()) {
    throw new Error(await panel.locator("#banner").innerText());
  }
}

async function noSubmit(page) {
  const state = await page.evaluate(() => ({
    submitted: document.documentElement.dataset.submitted || "",
    clicks: document.documentElement.dataset.submitClicks || "0",
  }));
  if (state.submitted || state.clicks !== "0") {
    throw new Error(`the form was submitted (${JSON.stringify(state)})`);
  }
}

async function main() {
  fs.writeFileSync(path.join(evidence, "e2e-log.txt"), "");
  if (!fs.existsSync(path.join(extensionPath, "manifest.json"))) {
    throw new Error("Build the extension first: npm run build");
  }
  await ensureBrowser();
  const server = await startMock(PORT);
  log(`mock listening on 127.0.0.1:${PORT}`);
  const launched = await launch();
  const { context, extensionId } = launched;
  try {
    const options = await context.newPage();
    await options.setViewportSize({ width: 460, height: 720 });
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await options.locator("#port").fill("59999");
    await options.locator("#token").fill(TOKEN);
    await options.getByRole("button", { name: "Test connection" }).click();
    await options.locator("#message", { hasText: /not running/i }).waitFor();
    passed.push("app not running");

    await options.locator("#port").fill(String(PORT));
    await options.locator("#token").fill("not-the-token");
    await options.getByRole("button", { name: "Test connection" }).click();
    await options.locator("#message", { hasText: /not paired/i }).waitFor();
    passed.push("unpaired");

    await options.locator("#token").fill(TOKEN);
    await options.getByRole("button", { name: "Test connection" }).click();
    await options.locator("#message", { hasText: /Connected to BearPlans/ }).waitFor();
    await shot(options, "light", "options-light.png");
    await shot(options, "dark", "options-dark.png");
    await options.close();
    passed.push("paired");

    await runGreenhouse(context, extensionId);
    await runEmbed(context, extensionId);
    await runLever(context, extensionId);
    await runGeneric(context, extensionId);
    log(`extension e2e: ${passed.length} passed`);
  } finally {
    await context.close().catch(() => undefined);
    fs.rmSync(launched.dir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runGreenhouse(context, extensionId) {
  const job = await context.newPage();
  await job.goto(`http://127.0.0.1:${PORT}/fixtures/greenhouse.html`);
  const panel = await openPanel(context, extensionId);
  await scan(panel);
  const first = card(panel, "First Name");
  if ((await first.locator(".badge").innerText()) !== "Profile") throw new Error("first name was not from the profile");
  if ((await first.locator("textarea.value").inputValue()) !== PROFILE.first_name) throw new Error("first name proposal mismatch");
  const gender = card(panel, "Gender");
  if ((await gender.locator(".badge").innerText()) !== "Answer yourself") throw new Error("gender should be left to the person");
  const resume = card(panel, "Resume/CV");
  if ((await resume.locator(".badge").innerText()) !== "Attach manually") throw new Error("resume should be manual");

  const why = card(panel, "Why do you want to work at Acme?");
  const review = await why.locator("p.hint", { hasText: "Review this draft before filling" }).innerText();
  if (!review.includes("profile, saved answers")) throw new Error(`draft reminder missing: ${review}`);
  await why.locator("input.instruction").fill("force-unavailable");
  await why.getByRole("button", { name: "Draft" }).click();
  await panel.locator("#banner", { hasText: /Local AI is unavailable/ }).waitFor();
  passed.push("ai unavailable");

  await why.locator("input.instruction").fill("mention my robotics project");
  await why.getByRole("button", { name: "Draft" }).click();
  await waitValue(why.locator("textarea.value"), /robotics project/);
  await why.locator("input.instruction").fill("make it shorter");
  await why.getByRole("button", { name: "Revise" }).click();
  const draft = await waitValue(why.locator("textarea.value"), /^I built a line-following rover\.$/);
  if (draft.length > 80) throw new Error(draft);
  await why.getByRole("button", { name: "Save answer for reuse" }).click();
  await why.getByRole("button", { name: "Saved for reuse" }).waitFor();
  passed.push("draft and save");

  await shot(panel, "light", "greenhouse-panel-light.png");
  await shot(panel, "dark", "greenhouse-panel-dark.png");
  await panel.getByRole("button", { name: "Fill selected" }).click();
  await panel.locator("#fill-report", { hasText: /Filled/ }).waitFor();
  const report = await panel.locator("#fill-report").innerText();
  if (/could not be filled/i.test(report)) throw new Error(report);
  if (!/Resume\/CV still need a file/.test(report)) throw new Error(report);

  await job.locator("#first_name").waitFor();
  if (await job.locator("#first_name").inputValue() !== PROFILE.first_name) throw new Error("first name was not filled");
  if (await job.locator("#last_name").inputValue() !== PROFILE.last_name) throw new Error("last name was not filled");
  if (await job.locator("#email").inputValue() !== PROFILE.email) throw new Error("email was not filled");
  if (await job.locator("#phone").inputValue() !== PROFILE.phone) throw new Error("phone was not filled");
  if (await job.locator("#work_auth").inputValue() !== PROFILE.work_authorization) throw new Error("work authorization was not filled");
  if (await job.locator("#sponsorship").inputValue() !== "no") throw new Error("sponsorship was not No");
  if (await job.locator("textarea").inputValue() !== "I built a line-following rover.") throw new Error("draft was not written");
  if (await job.locator("#gender").inputValue() !== "") throw new Error("gender was filled");
  await noSubmit(job);
  await shot(job, "light", "greenhouse-page-light.png");
  await shot(job, "dark", "greenhouse-page-dark.png");
  await panel.close();
  await job.close();
  passed.push("greenhouse fill");
}

async function runEmbed(context, extensionId) {
  const job = await context.newPage();
  await job.goto(`http://127.0.0.1:${PORT}/fixtures/greenhouse-embed.html`);
  const panel = await openPanel(context, extensionId);
  await scan(panel);
  if (!(await panel.locator("#page-meta").innerText()).includes("Greenhouse")) {
    throw new Error(await panel.locator("#page-meta").innerText());
  }
  await shot(panel, "light", "greenhouse-iframe-panel-light.png");
  await shot(panel, "dark", "greenhouse-iframe-panel-dark.png");
  await panel.getByRole("button", { name: "Fill selected" }).click();
  await panel.locator("#fill-report", { hasText: /Filled/ }).waitFor();
  const frame = job.frame({ url: /greenhouse-frame\.html/ });
  if (!frame) throw new Error("Greenhouse frame did not load");
  if (await frame.locator("#first_name").inputValue() !== PROFILE.first_name) throw new Error("iframe first name was not filled");
  if (await frame.locator("#email").inputValue() !== PROFILE.email) throw new Error("iframe email was not filled");
  await noSubmit(frame);
  await shot(job, "light", "greenhouse-iframe-page-light.png");
  await shot(job, "dark", "greenhouse-iframe-page-dark.png");
  await panel.close();
  await job.close();
  passed.push("greenhouse iframe");
}

async function runLever(context, extensionId) {
  const job = await context.newPage();
  await job.goto(`http://127.0.0.1:${PORT}/fixtures/lever.html`);
  const panel = await openPanel(context, extensionId);
  await scan(panel);
  await shot(panel, "light", "lever-panel-light.png");
  await shot(panel, "dark", "lever-panel-dark.png");
  await panel.getByRole("button", { name: "Fill selected" }).click();
  await panel.locator("#fill-report", { hasText: /Filled/ }).waitFor();
  const report = await panel.locator("#fill-report").innerText();
  if (/could not be filled/i.test(report)) throw new Error(report);
  if (await job.locator("input[name='name']").inputValue() !== PROFILE.full_name) throw new Error("Lever name was not filled");
  if (await job.locator("input[name='email']").inputValue() !== PROFILE.email) throw new Error("Lever email was not filled");
  if (await job.locator("input[name='urls[LinkedIn]']").inputValue() !== PROFILE.linkedin_url) throw new Error("LinkedIn was not filled");
  if (await job.locator("input[name='location']").inputValue() !== PROFILE.city) throw new Error("location was not filled");
  if (await job.locator("input[value='yes']").isChecked() !== true) throw new Error("relocate was not Yes");
  if (await job.locator("textarea").inputValue() !== "") throw new Error("unreviewed Lever answer was written");
  await noSubmit(job);
  await shot(job, "light", "lever-page-light.png");
  await shot(job, "dark", "lever-page-dark.png");
  await panel.close();
  await job.close();
  passed.push("lever fill");
}

async function runGeneric(context, extensionId) {
  const job = await context.newPage();
  await job.goto(`http://127.0.0.1:${PORT}/fixtures/generic.html`);
  const panel = await openPanel(context, extensionId);
  await scan(panel);
  await shot(panel, "light", "generic-panel-light.png");
  await shot(panel, "dark", "generic-panel-dark.png");
  await panel.getByRole("button", { name: "Fill selected" }).click();
  await panel.locator("#fill-report", { hasText: /Filled/ }).waitFor();
  const report = await panel.locator("#fill-report").innerText();
  if (/could not be filled/i.test(report)) throw new Error(report);
  if (await job.locator("#react-mirror").innerText() !== PROFILE.email) throw new Error("React mirror did not update");
  if (await job.locator("#email").inputValue() !== PROFILE.email) throw new Error("generic email was not filled");
  if (await job.locator("#city").inputValue() !== PROFILE.city) throw new Error("city was not filled");
  if (await job.locator("#github").inputValue() !== PROFILE.github_url) throw new Error("github was not filled");
  if (await job.locator("input[name='relocate'][value='yes']").isChecked() !== true) throw new Error("generic relocate was not Yes");
  await noSubmit(job);
  await shot(job, "light", "generic-page-light.png");
  await shot(job, "dark", "generic-page-dark.png");
  await panel.close();
  await job.close();
  passed.push("generic fill");
}

main().catch((error) => {
  console.error(error);
  fs.appendFileSync(path.join(evidence, "e2e-log.txt"), `FAILED\n${error instanceof Error ? error.stack : error}\n`);
  process.exit(1);
});
