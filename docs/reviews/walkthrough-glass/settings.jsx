import React, { useEffect, useRef, useState } from "react";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { TintedButton } from "@/TintedButton";
import { GLASS_HIGHLIGHT } from "@/glassTheme";

const themeOptions = ["System", "Light", "Dark"].map(label => ({label, value: label.toLowerCase()}));
const panes = ["Appearance", "Connections", "Profile"];

export function SettingsWalkthrough() {
  const [pane, setPane] = useState("Appearance");
  const [theme, setTheme] = useState(() => window.walkthroughAppearance.read());
  const [saved, setSaved] = useState("Alex");
  const [name, setName] = useState(saved);
  const [notice, setNotice] = useState("");
  const heading = useRef(null);
  const focusHeading = useRef(false);
  const dirty = name !== saved;

  useEffect(() => {
    if (focusHeading.current) heading.current.focus();
  }, [pane]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const sync = () => setTheme(window.walkthroughAppearance.read());
    sync();
    window.addEventListener("walkthrough-appearance", sync);
    return () => window.removeEventListener("walkthrough-appearance", sync);
  }, []);
  function changePane(next) {
    focusHeading.current = true;
    setPane(next);
  }
  function save(event) {
    event.preventDefault();
    if (!name.trim()) {
      setNotice("Enter a display name.");
      document.getElementById("sample-name").focus();
      return;
    }
    setSaved(name.trim());
    setName(name.trim());
    setNotice("Display name saved for this visit.");
  }
  return <div className="settings-demo">
    <aside aria-label="Settings sections">
      {panes.map(item => <button key={item} type="button" aria-current={pane === item ? "page" : undefined}
        onClick={() => changePane(item)}>{item}{item === "Profile" && dirty && <small>Unsaved</small>}</button>)}
    </aside>
    <section className="card">
      <h2 ref={heading} tabIndex={-1}>{pane}</h2>
      {pane === "Appearance" && <>
        <p>Choose the appearance for all walkthroughs.</p>
        <GlassTabs aria-label="Appearance" value={theme} options={themeOptions} onValueChange={window.walkthroughAppearance.save}
          highlightClassName={GLASS_HIGHLIGHT} />
        <p className="note" role="status">{theme === "system" ? "Following your device appearance." : (theme === "light" ? "Light" : "Dark") + " appearance applied."}</p>
      </>}
      {pane === "Connections" && <>
        <p>Inspect connection setup.</p>
        {[["Google Calendar", "Sign-in setup", "In BearPlans, add your Google sign-in file, then sign in to choose calendars."],
          ["bCourses", "Token setup", "In BearPlans, add a bCourses token to read assignments."]].map(([provider, title, detail]) =>
          <details key={provider}><summary><strong>{provider}</strong><span>Not connected</span></summary>
            <h3>{title}</h3><p>{detail}</p></details>)}
      </>}
      {pane === "Profile" && <form onSubmit={save}>
        <p>Proposed local profile · Sample name for this visit.</p>
        <label htmlFor="sample-name">Display name</label>
        <GlassInput id="sample-name" value={name} onValueChange={value => {setName(value); setNotice("");}} autoComplete="off" />
        <p className="note" role="status">{notice || (dirty ? "Unsaved changes" : "Saved name · " + saved)}</p>
        <div className="actions"><TintedButton type="submit" tone="accent" disabled={!dirty}>Save name</TintedButton>
          {dirty && <TintedButton type="button" tone="surface" onClick={() => {setName(saved); setNotice("Draft discarded."); document.getElementById("sample-name").focus();}}>Discard edits</TintedButton>}</div>
      </form>}
    </section>
  </div>;
}
