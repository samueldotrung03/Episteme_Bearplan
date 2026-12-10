import { useState, type Ref } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import { ExtensionPairing } from "./ExtensionPairing";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { ProfileEditor } from "./ProfileEditor";
import { SavedAnswers } from "./SavedAnswers";
import "./atelier-profile.css";

const PURPOSE = "Used to fill job applications from the BearPlans browser extension. Stays on this computer.";

const SECTIONS = [
  { value: "details", label: "Your details" },
  { value: "answers", label: "Saved answers" },
  { value: "extension", label: "Extension" },
] as const;

type Section = (typeof SECTIONS)[number]["value"];

export function JobProfile({ visible, headingRef }: {
  visible: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const [section, setSection] = useState<Section>("details");
  const [dirty, setDirty] = useState(false);

  return <div className="settings-pane-body profile-pane">
    <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>Profile</h3>
    <p className="profile-purpose">{PURPOSE}</p>
    {dirty ? <p className="profile-unsaved" role="status">Profile has unsaved changes.</p> : null}
    <GlassTabs aria-label="Profile sections" className="profile-switch" highlightClassName={GLASS_HIGHLIGHT}
      value={section} onValueChange={setSection} options={SECTIONS} />
    {/* The details form stays mounted while hidden, so switching sections keeps unsaved edits. */}
    <div id="profile-panel-details" hidden={section !== "details"}>
      <ProfileEditor visible={visible && section === "details"} onDirtyChange={setDirty} />
    </div>
    {section === "answers" ? <div id="profile-panel-answers"><SavedAnswers visible={visible} /></div> : null}
    {section === "extension" ? <div id="profile-panel-extension"><ExtensionPairing visible={visible} /></div> : null}
  </div>;
}
