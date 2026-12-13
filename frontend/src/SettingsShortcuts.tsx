/* Settings › Shortcuts: a read-only reference, grouped by screen. Shortcuts are listed only
   here, never as hint lines under the features (the user's rule). Every entry below was checked
   against its keydown handler; add a key here only when the code really handles it. BearPlans
   accepts Ctrl, not Cmd, for its app-wide shortcuts, so no Mac-only symbols are shown. */

type Combo = string[];
type Shortcut = { combos: Combo[]; does: string };
type Group = { area: string; items: Shortcut[]; note?: string };

export const SHORTCUT_GROUPS: Group[] = [
  {
    area: "Everywhere",
    note: "On Windows and Linux the browser keeps Ctrl+N and Ctrl+W for itself; use the plain-letter shortcuts on Today there.",
    items: [
      { combos: [["Ctrl", "N"]], does: "Add a task" },
      { combos: [["Ctrl", "T"]], does: "Open Today" },
      { combos: [["Ctrl", "W"]], does: "Open Week" },
      { combos: [["Ctrl", "P"]], does: "Open Projects" },
      { combos: [["←"], ["→"], ["Home"], ["End"]], does: "With a section focused in the top bar, move between sections" },
    ],
  },
  {
    area: "Today",
    items: [
      { combos: [["↓"], ["J"]], does: "Select the next task" },
      { combos: [["↑"], ["K"]], does: "Select the previous task" },
      { combos: [["Enter"]], does: "Start a focus session on the selected task" },
      { combos: [["X"]], does: "Mark the selected task done, or not done" },
      { combos: [["N"]], does: "Add a task" },
      { combos: [["W"]], does: "Open Week" },
      { combos: [["P"]], does: "Open Projects" },
      { combos: [["Alt", "↑"], ["Alt", "↓"]], does: "Move the selected task earlier or later in the day" },
      { combos: [["Esc"]], does: "Cancel a drag" },
    ],
  },
  {
    area: "Week",
    items: [
      { combos: [["Alt", "↑"], ["Alt", "↓"]], does: "Move the focused task earlier or later on its day" },
      { combos: [["Esc"]], does: "Cancel a drag" },
    ],
  },
  {
    area: "Projects",
    items: [{ combos: [["N"]], does: "Add a task to the chosen project" }],
  },
  {
    area: "Track",
    items: [
      { combos: [["Enter"]], does: "Start the session, or finish what Track is waiting on (mark the task done, save an interrupted session)" },
      { combos: [["Space"]], does: "Pause or resume" },
      { combos: [["Esc"], ["T"]], does: "Back to Today (T when no task is picked)" },
      { combos: [["N"]], does: "Next task after a saved session" },
      { combos: [["Ctrl", "Z"]], does: "Undo marking the task done while the notice is showing" },
    ],
  },
  {
    area: "Stats",
    items: [
      { combos: [["↑"], ["↓"]], does: "Move through the project list in the project menu" },
      { combos: [["Esc"]], does: "Close the project menu, a forest tree's details or the date picker" },
      { combos: [["←"], ["→"], ["↑"], ["↓"]], does: "Move by a day or a week in the date picker" },
      { combos: [["Enter"]], does: "In the correction editor, review the correction" },
      { combos: [["Esc"]], does: "Cancel the correction; from the review, go back to editing" },
    ],
  },
  {
    area: "Assistant",
    items: [
      { combos: [["Enter"]], does: "Send your question" },
      { combos: [["Shift", "Enter"]], does: "Start a new line" },
      { combos: [["Esc"]], does: "Stop an answer, close the chats list (narrow screens) or clear the chat search" },
      { combos: [["Enter"]], does: "Save a chat's new name" },
      { combos: [["Esc"]], does: "Cancel renaming a chat" },
    ],
  },
];

export function ShortcutsPane({ headingRef }: { headingRef: React.Ref<HTMLHeadingElement> }) {
  return <div className="settings-pane-body set-shortcuts">
    <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>Shortcuts</h3>
    <p className="set-lead">Keys that work in BearPlans, by screen. Letter keys act only when you are not typing in a field and no dialog is open.</p>
    {SHORTCUT_GROUPS.map((group) => <section key={group.area} className="panel set-keys" aria-labelledby={`set-keys-${group.area}`}>
      <h4 id={`set-keys-${group.area}`} className="set-keys-area">{group.area}</h4>
      <dl className="set-key-list">
        {group.items.map((item) => <div key={item.does} className="set-key-row">
          <dt>
            {item.combos.map((combo, index) => <span key={combo.join("+")} className="set-key-combo">
              {index ? <span className="set-key-or">or</span> : null}
              {combo.map((key, step) => <span key={key}>{step ? <span className="set-key-plus">+</span> : null}<kbd>{key}</kbd></span>)}
            </span>)}
          </dt>
          <dd>{item.does}</dd>
        </div>)}
      </dl>
      {group.note ? <p className="muted">{group.note}</p> : null}
    </section>)}
  </div>;
}
