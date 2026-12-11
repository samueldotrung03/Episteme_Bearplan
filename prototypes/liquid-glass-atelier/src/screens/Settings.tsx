import { useState } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassSelect } from "@/components/liquid-glass/glass-select";

export type SettingsSection = "connections" | "assistant" | "data" | "shortcuts";
export type Service = "bcourses" | "google";
export type Connections = Record<Service, boolean>;

export const MODELS = ["qwen3:8b", "qwen3:4b"];
const DATA_FOLDER = "~/Library/Application Support/BearPlans";

const SECTIONS: { value: SettingsSection; label: string }[] = [
  { value: "connections", label: "Connections" },
  { value: "assistant", label: "Assistant" },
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
  model: string;
  onModel: (model: string) => void;
};

export function Settings({ section, onSection, connections, onConnection, model, onModel }: Props) {
  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Settings</h1>
        </div>
        <div className="head-controls">
          <GlassTabs<SettingsSection> aria-label="Settings sections" value={section} onValueChange={onSection} options={SECTIONS} />
        </div>
      </div>
      {section === "connections" ? (
        <ConnectionsPane connections={connections} onConnection={onConnection} />
      ) : section === "assistant" ? (
        <section className="panel settings-pane" aria-labelledby="set-assistant">
          <h2 id="set-assistant">Model</h2>
          <GlassSelect label="Local model" className="settings-field" value={model} onValueChange={(value) => value && onModel(String(value))} options={MODELS.map((name) => ({ value: name, label: name }))} />
          <p className="muted settings-foot">Answers come from a model on this laptop. Nothing you ask leaves it.</p>
        </section>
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
