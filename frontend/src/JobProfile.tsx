import { useState, type KeyboardEvent, type Ref } from "react";
import { ExtensionPairing } from "./ExtensionPairing";
import { ProfileEditor } from "./ProfileEditor";
import { SavedAnswers } from "./SavedAnswers";
import "./atelier-profile.css";

const PURPOSE = "Used to fill job applications from the BearPlans browser extension. Stays on this computer.";

const SECTIONS = [
  ["details", "Your details"],
  ["answers", "Saved answers"],
  ["extension", "Extension"],
] as const;

type Section = (typeof SECTIONS)[number][0];

export function JobProfile({ visible, headingRef }: {
  visible: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const [section, setSection] = useState<Section>("details");
  const [dirty, setDirty] = useState(false);

  function onTabsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = SECTIONS.findIndex(([id]) => id === section);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % SECTIONS.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + SECTIONS.length) % SECTIONS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SECTIONS.length - 1;
    else return;
    event.preventDefault();
    const id = SECTIONS[next][0];
    setSection(id);
    document.getElementById(`profile-tab-${id}`)?.focus();
  }

  return <div className="settings-pane-body profile-pane">
    <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>Profile</h3>
    <p className="profile-purpose">{PURPOSE}</p>
    {dirty ? <p className="profile-unsaved" role="status">Profile has unsaved changes.</p> : null}
    <div className="profile-switch" role="tablist" aria-label="Profile sections" onKeyDown={onTabsKeyDown}>
      {SECTIONS.map(([id, label]) => <button key={id} id={`profile-tab-${id}`} type="button" role="tab"
        aria-selected={section === id} aria-controls={`profile-panel-${id}`} tabIndex={section === id ? 0 : -1}
        onClick={() => setSection(id)}>{label}</button>)}
    </div>
    <div id="profile-panel-details" role="tabpanel" aria-labelledby="profile-tab-details" hidden={section !== "details"}>
      <ProfileEditor visible={visible && section === "details"} onDirtyChange={setDirty} />
    </div>
    <div id="profile-panel-answers" role="tabpanel" aria-labelledby="profile-tab-answers" hidden={section !== "answers"}>
      {section === "answers" ? <SavedAnswers visible={visible} /> : null}
    </div>
    <div id="profile-panel-extension" role="tabpanel" aria-labelledby="profile-tab-extension" hidden={section !== "extension"}>
      {section === "extension" ? <ExtensionPairing visible={visible} /> : null}
    </div>
  </div>;
}
