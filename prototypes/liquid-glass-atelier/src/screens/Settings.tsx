import { useRef, useState } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { ProfilePane, type Pairing, type ProfileDetails, type SavedAnswer } from "./Profile";

export type SettingsSection = "connections" | "profile" | "assistant" | "appearance" | "data" | "shortcuts";
export type Appearance = "system" | "light" | "dark";
export type Service = "bcourses" | "google";
export type Connections = Record<Service, boolean>;


/** Where the Assistant's answers come from: a model on this laptop, or a frontier model through its own CLI. */
export type AssistantSource = "local" | "claude" | "codex" | "gemini";
type CliState = "ready" | "signed-out" | "missing";
export const SOURCES: Record<AssistantSource, { name: string; via: string; company: string }> = {
  local: { name: "On this laptop", via: "Ollama", company: "" },
  claude: { name: "Claude", via: "Claude Code", company: "Anthropic" },
  codex: { name: "ChatGPT", via: "Codex CLI", company: "OpenAI" },
  gemini: { name: "Gemini", via: "Gemini CLI", company: "Google" },
};
/**
 * The models each source offers. The first is where it starts. A frontier tool starts on its own default.
 * Sample lists: the app would read them from Ollama and from each installed tool, since what you can use
 * depends on your account.
 */
export const MODELS: Record<AssistantSource, { value: string; label: string }[]> = {
  local: [
    { value: "qwen3:8b", label: "qwen3:8b" },
    { value: "qwen3:4b", label: "qwen3:4b" },
  ],
  claude: [
    { value: "default", label: "Default (Claude Code picks)" },
    { value: "opus", label: "Claude Opus 5.5" },
    { value: "sonnet", label: "Claude Sonnet 5.5" },
    { value: "haiku", label: "Claude Haiku 5.5" },
  ],
  codex: [
    { value: "default", label: "Default (Codex CLI picks)" },
    { value: "gpt-5.5", label: "GPT-5.5" },
    { value: "gpt-5.4", label: "GPT-5.4" },
    { value: "gpt-5.4-mini", label: "GPT-5.4 mini" },
  ],
  gemini: [
    { value: "auto", label: "Auto (Gemini CLI picks)" },
    { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  ],
};
export type ModelChoice = Record<AssistantSource, string>;

type Frontier = Exclude<AssistantSource, "local">;
/** How hard each tool thinks before answering, in each tool's own levels. More effort is slower and uses more of your account usage. */
export const EFFORTS: Record<Frontier, { value: string; label: string }[]> = {
  claude: [
    { value: "default", label: "Default" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "xhigh", label: "Extra high" },
    { value: "max", label: "Max" },
  ],
  codex: [
    { value: "default", label: "Default" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
  ],
  gemini: [
    { value: "default", label: "Default" },
    { value: "low", label: "Low" },
    { value: "high", label: "High" },
  ],
};
export type EffortChoice = Record<Frontier, string>;
export const FIRST_EFFORTS: EffortChoice = { claude: "default", codex: "default", gemini: "default" };
export const FIRST_MODELS = Object.fromEntries(Object.entries(MODELS).map(([source, list]) => [source, list[0].value])) as ModelChoice;
const modelName = (source: AssistantSource, value: string) => MODELS[source].find((item) => item.value === value)?.label ?? value;
const isDefault = (value: string) => value === "default" || value === "auto";

/** What the Assistant names under each answer: the laptop model, or the tool and, when chosen, its model. */
export function sourceLabel(source: AssistantSource, models: ModelChoice, efforts: EffortChoice) {
  if (source === "local") return models.local;
  const parts = [SOURCES[source].via];
  if (!isDefault(models[source])) parts.push(modelName(source, models[source]));
  const effort = efforts[source];
  if (effort !== "default") parts.push(`${EFFORTS[source].find((item) => item.value === effort)?.label} effort`);
  return parts.join(" · ");
}
const CLI_NOTE: Record<CliState, (via: string, command: string) => string> = {
  ready: (via) => `${via} is installed and signed in`,
  "signed-out": (via, command) => `${via} is installed but not signed in. Run “${command}” in Terminal, then check again.`,
  missing: (via) => `${via} isn’t installed on this laptop. Install it, then check again.`,
};
const LOGIN: Record<Exclude<AssistantSource, "local">, string> = { claude: "claude", codex: "codex login", gemini: "gemini" };
const DATA_FOLDER = "~/Library/Application Support/BearPlans";

const SECTIONS: { value: SettingsSection; label: string }[] = [
  { value: "connections", label: "Connections" },
  { value: "profile", label: "Profile" },
  { value: "assistant", label: "Assistant" },
  { value: "appearance", label: "Appearance" },
  { value: "data", label: "Data" },
  { value: "shortcuts", label: "Shortcuts" },
];

const SERVICE: Record<Service, { name: string; on: string; off: string; connect: string; disconnect: string }> = {
  bcourses: {
    name: "bCourses",
    on: "Connected · following 5 courses",
    off: "Not connected",
    connect: "Sync brings in assignments from the courses you follow. In the app you'd paste an access token from bCourses here; this concept connects a sample account.",
    disconnect: "Sync stops bringing in assignments. Tasks already in your plan stay as they are.",
  },
  google: {
    name: "Google Calendar",
    on: "Connected · 2 calendars",
    off: "Not connected",
    connect: "Plan › Today shows your events next to your tasks. In the app you'd sign in with Google here; this concept connects a sample account.",
    disconnect: "Your events stop showing in Plan › Today. Your tasks stay as they are.",
  },
};

/** Shortcuts live here rather than under each feature. */
const SHORTCUTS: { area: string; items: { keys: string[][]; does: string }[] }[] = [
  {
    area: "Plan",
    items: [{ keys: [["Alt", "↑"], ["Alt", "↓"]], does: "Move a task earlier or later in the day, in Today and Week" }],
  },
  {
    area: "Assistant",
    items: [
      { keys: [["Enter"]], does: "Ask" },
      { keys: [["Shift", "Enter"]], does: "Start a new line" },
      { keys: [["Esc"]], does: "Stop an answer" },
    ],
  },
  {
    area: "Stats › Forest",
    items: [
      { keys: [["←"], ["→"], ["↑"], ["↓"]], does: "Move between trees" },
      { keys: [["Home"], ["End"]], does: "Go to the first or last tree" },
    ],
  },
  {
    area: "Everywhere",
    items: [{ keys: [["F6"]], does: "Go to notifications" }],
  },
];

type Props = {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  connections: Connections;
  onConnection: (service: Service, on: boolean) => void;
  models: ModelChoice;
  onModel: (source: AssistantSource, model: string) => void;
  efforts: EffortChoice;
  onEffort: (source: Frontier, effort: string) => void;
  source: AssistantSource;
  onSource: (source: AssistantSource) => void;
  appearance: Appearance;
  onAppearance: (appearance: Appearance) => void;
  profile: {
    saved: ProfileDetails;
    draft: ProfileDetails;
    onDraft: (draft: ProfileDetails) => void;
    onSave: () => void;
    onDiscard: () => void;
    answers: SavedAnswer[];
    onAnswers: (answers: SavedAnswer[], message: string) => void;
    pairing: Pairing;
    onPairing: (pairing: Pairing, message?: string) => void;
  };
};

export function Settings({ section, onSection, connections, onConnection, models, onModel, efforts, onEffort, source, onSource, appearance, onAppearance, profile }: Props) {
  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Settings</h1>
        </div>
        <div className="head-controls settings-tabs">
          <GlassTabs<SettingsSection> aria-label="Settings sections" value={section} onValueChange={onSection} options={SECTIONS} />
        </div>
        {/* Six sections don't fit across a phone, so it picks from a list there. */}
        <div className="settings-picker">
          <GlassSelect label="Section" value={section} onValueChange={(value) => value && onSection(value as SettingsSection)} options={SECTIONS} />
        </div>
      </div>
      {section === "connections" ? (
        <ConnectionsPane connections={connections} onConnection={onConnection} />
      ) : section === "assistant" ? (
        <AssistantPane models={models} onModel={onModel} efforts={efforts} onEffort={onEffort} source={source} onSource={onSource} />
      ) : section === "profile" ? (
        <ProfilePane {...profile} />
      ) : section === "appearance" ? (
        <AppearancePane appearance={appearance} onAppearance={onAppearance} />
      ) : section === "data" ? (
        <DataPane />
      ) : (
        <section className="panel settings-pane" aria-labelledby="set-keys">
          <h2 id="set-keys">Keyboard shortcuts</h2>
          {SHORTCUTS.map((group) => (
            <div key={group.area} className="key-group">
              <h3>{group.area}</h3>
              <dl className="key-list">
                {group.items.map((item) => (
                  <div key={item.does} className="key-row">
                    <dt>
                      {item.keys.map((combo, index) => (
                        <span key={combo.join("+")} className="key-combo">
                          {index ? <span className="key-or">or</span> : null}
                          {combo.map((key, k) => (
                            <span key={key}>
                              {k ? <span className="key-plus">+</span> : null}
                              <kbd>{key}</kbd>
                            </span>
                          ))}
                        </span>
                      ))}
                    </dt>
                    <dd>{item.does}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function ConnectionsPane({ connections, onConnection }: { connections: Connections; onConnection: (service: Service, on: boolean) => void }) {
  // The service whose Connect or Disconnect is waiting for the dialog.
  const [asking, setAsking] = useState<Service | null>(null);
  const info = asking ? SERVICE[asking] : null;
  const on = asking ? connections[asking] : false;
  return (
    <section className="panel settings-pane" aria-labelledby="set-connections">
      <h2 id="set-connections">Connections</h2>
      <ul className="list">
        {(Object.keys(SERVICE) as Service[]).map((service) => (
          <li key={service} className="settings-row">
            <div>
              <p className="row-title">{SERVICE[service].name}</p>
              <p className="row-meta">{connections[service] ? SERVICE[service].on : SERVICE[service].off}</p>
            </div>
            <GlassButton
              material="tinted"
              className={connections[service] ? "bg-lapis-pale text-lapis" : "bg-lapis text-white"}
              data-service={service}
              onClick={() => setAsking(service)}
            >
              {connections[service] ? "Disconnect" : "Connect"}
            </GlassButton>
          </li>
        ))}
      </ul>
      <p className="muted settings-foot">BearPlans only talks to the services you connect here. Everything else stays on this laptop.</p>

      <GlassDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (open || !asking) return;
          // The dialog opened from state, so hand focus back to the service's button.
          const service = asking;
          setAsking(null);
          window.setTimeout(() => document.querySelector<HTMLElement>(`[data-service="${service}"]`)?.focus(), 50);
        }}
      >
        {info && asking ? (
          <GlassDialogContent className="task-editor">
            <GlassDialogTitle>{on ? `Disconnect ${info.name}?` : `Connect ${info.name}`}</GlassDialogTitle>
            <GlassDialogDescription>{on ? info.disconnect : info.connect}</GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose variant="solid" className="!bg-lapis" onClick={() => onConnection(asking, !on)}>
                {on ? "Disconnect" : "Connect"}
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        ) : null}
      </GlassDialog>
    </section>
  );
}

const LOOKS: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function AppearancePane({ appearance, onAppearance }: { appearance: Appearance; onAppearance: (appearance: Appearance) => void }) {
  return (
    <section className="panel settings-pane" aria-labelledby="set-appearance">
      <h2 id="set-appearance">Appearance</h2>
      <div className="appearance-row">
        <GlassTabs<Appearance> aria-label="Appearance" value={appearance} onValueChange={onAppearance} options={LOOKS} />
      </div>
      <p className="muted settings-foot">
        {appearance === "system"
          ? "System follows this Mac: daylight by day, the night atelier when your Mac turns dark."
          : appearance === "dark"
            ? "The night atelier: warm lamplight, parchment text and a softer sky. It stays until you change it."
            : "Daylight: the canvas, lapis and sepia. It stays until you change it."}
      </p>
    </section>
  );
}

function DataPane() {
  const [copied, setCopied] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(DATA_FOLDER);
      setCopied("Path copied");
    } catch {
      setCopied("Couldn’t copy. Select the path and copy it yourself.");
    }
  }
  return (
    <section className="panel settings-pane" aria-labelledby="set-data">
      <h2 id="set-data">Storage</h2>
      <div className="settings-row">
        <div>
          <p className="row-title">Location</p>
          <p className="row-meta settings-path">{DATA_FOLDER}</p>
        </div>
        <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => void copy()}>
          Copy Path
        </GlassButton>
      </div>
      <p className="muted settings-foot" role="status">
        {copied || "BearPlans keeps your tasks, plans, focus history and connection credentials in this folder on this laptop."}
      </p>
    </section>
  );
}

function AssistantPane({ models, onModel, efforts, onEffort, source, onSource }: { models: ModelChoice; onModel: (source: AssistantSource, model: string) => void; efforts: EffortChoice; onEffort: (source: Frontier, effort: string) => void; source: AssistantSource; onSource: (source: AssistantSource) => void }) {
  // Sample states: Claude Code is ready, Codex CLI needs a sign-in, Gemini CLI isn't installed.
  const [cli, setCli] = useState<Record<Exclude<AssistantSource, "local">, CliState>>({ claude: "ready", codex: "signed-out", gemini: "missing" });
  const [checking, setChecking] = useState<AssistantSource | null>(null);
  const [asking, setAsking] = useState<Exclude<AssistantSource, "local"> | null>(null);
  const cloud = source !== "local";
  const confirmed = useRef(false);

  function check(id: Exclude<AssistantSource, "local">) {
    setChecking(id);
    // In the concept, signing in fixes Codex; Gemini stays missing.
    window.setTimeout(() => {
      setCli((all) => ({ ...all, [id]: all[id] === "signed-out" ? "ready" : all[id] }));
      setChecking(null);
    }, 700);
  }

  function focusRow(id: AssistantSource) {
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-source="${id}"]`)?.focus(), 50);
  }

  return (
    <section className="panel settings-pane" aria-labelledby="set-assistant">
      <h2 id="set-assistant">Where answers come from</h2>
      <ul className="list" aria-label="Assistant sources">
        <li className="settings-row source-row">
          <div>
            <p className="row-title">
              On this laptop {source === "local" ? <span className="week-badge">In use</span> : null}
            </p>
            <p className="row-meta">A local model through Ollama. Nothing you ask leaves this laptop.</p>
            {source === "local" ? (
              <GlassSelect label="Local model" className="settings-field source-model" value={models.local} onValueChange={(value) => value && onModel("local", String(value))} options={MODELS.local} />
            ) : null}
          </div>
          {source !== "local" ? (
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" data-source="local"
              onClick={() => {
                onSource("local");
                window.setTimeout(() => document.querySelector<HTMLElement>('.source-model [role="combobox"]')?.focus(), 50);
              }}
            >
              Use
            </GlassButton>
          ) : null}
        </li>
        {(["claude", "codex", "gemini"] as const).map((id) => {
          const info = SOURCES[id];
          const state = cli[id];
          return (
            <li key={id} className="settings-row source-row">
              <div>
                <p className="row-title">
                  {info.name} <span className="source-via">through {info.via}</span> {source === id ? <span className="week-badge">In use</span> : null}
                </p>
                <p className="row-meta" role={checking === id ? "status" : undefined}>
                  {checking === id ? `Looking for ${info.via}…` : CLI_NOTE[state](info.via, LOGIN[id])}
                </p>
                {source === id ? (
                  <>
                    <div className="source-choices">
                      <GlassSelect label={`${info.name} model`} className="settings-field source-model" value={models[id]} onValueChange={(value) => value && onModel(id, String(value))} options={MODELS[id]} />
                      <GlassSelect label="Reasoning effort" className="settings-field source-effort" value={efforts[id]} onValueChange={(value) => value && onEffort(id, String(value))} options={EFFORTS[id]} />
                    </div>
                    <p className="muted settings-foot">More effort gives more careful answers, but they take longer and use more of your account’s usage limits. Default leaves it to {info.via}.</p>
                  </>
                ) : null}
              </div>
              {source === id ? null : state === "ready" ? (
                <GlassButton material="tinted" className="bg-lapis-pale text-lapis" data-source={id} onClick={() => setAsking(id)}>
                  Use
                </GlassButton>
              ) : (
                <GlassButton material="tinted" className="bg-lapis-pale text-lapis" data-source={id} disabled={checking === id} onClick={() => check(id)}>
                  Check Again
                </GlassButton>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted settings-foot">
        {cloud
          ? `Your questions, and the parts of your plan they need, go to ${SOURCES[source].company} through ${SOURCES[source].via}. Changes still wait for you to apply them.`
          : "A frontier model can give stronger answers. It runs through its own command-line tool, signed in with your own account, and your questions leave this laptop."}
      </p>

      <GlassDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (open || !asking) return;
          const id = asking;
          setAsking(null);
          // Cancel returns to this source's Use; after Use, its model choice is next.
          if (confirmed.current) window.setTimeout(() => document.querySelector<HTMLElement>('.source-model [role="combobox"]')?.focus(), 50);
          else focusRow(id);
          confirmed.current = false;
        }}
      >
        {asking ? (
          <GlassDialogContent className="task-editor">
            <GlassDialogTitle>Use {SOURCES[asking].name} for the Assistant?</GlassDialogTitle>
            <GlassDialogDescription>
              Your questions, and the parts of your plan they need, will go to {SOURCES[asking].company} through {SOURCES[asking].via}, using your own account. Changes still wait for you to apply them, and you can switch back to this laptop at any time.
            </GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose
                variant="solid"
                className="!bg-lapis"
                onClick={() => {
                  confirmed.current = true;
                  onSource(asking);
                }}
              >
                Use {SOURCES[asking].name}
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        ) : null}
      </GlassDialog>
    </section>
  );
}
