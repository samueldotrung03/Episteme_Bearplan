import { useState, type FormEvent } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";

/**
 * Profile, as in the live app: the details and saved answers the BearPlans browser extension uses to
 * fill job applications, and the pairing that lets it. Sample data; nothing leaves this concept.
 */
export type ProfileDetails = {
  fullName: string;
  preferredName: string;
  pronouns: string;
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
  authorization: string;
  startDate: string;
};
export type SavedAnswer = { id: string; question: string; answer: string };
export type Pairing = "unpaired" | "pairing" | "paired";

export const SAMPLE_PROFILE: ProfileDetails = {
  fullName: "Maya Chen",
  preferredName: "Maya",
  pronouns: "she/her",
  email: "maya.chen@example.edu",
  phone: "(510) 555-0142",
  linkedin: "",
  github: "",
  portfolio: "https://maya.example.com",
  authorization: "authorized",
  startDate: "2027-05-26",
};
export const SAMPLE_ANSWERS: SavedAnswer[] = [
  { id: "a1", question: "When can you start?", answer: "I can start on May 26, 2027, and work until August 13 before classes begin." },
  { id: "a2", question: "Tell us about a project you're proud of.", answer: "I built a study planner with two classmates that turns course deadlines into a weekly plan. I wrote the scheduling part and tested it with twelve students." },
  { id: "a3", question: "How did you hear about us?", answer: "At the fall career fair on campus." },
];

const AUTHORIZATION = [
  { value: "authorized", label: "Authorized to work in the US" },
  { value: "sponsorship", label: "Will need visa sponsorship" },
  { value: "unsaid", label: "Prefer not to say" },
];

type Section = "details" | "answers" | "extension";
const SECTIONS: { value: Section; label: string }[] = [
  { value: "details", label: "Your details" },
  { value: "answers", label: "Saved answers" },
  { value: "extension", label: "Extension" },
];

type Props = {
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

export function ProfilePane(props: Props) {
  const [section, setSection] = useState<Section>("details");
  const dirty = JSON.stringify(props.draft) !== JSON.stringify(props.saved);
  return (
    <section className="panel settings-pane" aria-labelledby="set-profile">
      <h2 id="set-profile">Profile</h2>
      <p className="muted profile-purpose">Used to fill job applications from the BearPlans browser extension. It stays on this laptop.</p>
      <div className="profile-switch">
        <GlassTabs<Section> size="sm" aria-label="Profile sections" value={section} onValueChange={setSection} options={SECTIONS} />
      </div>
      {dirty && section !== "details" ? (
        <p className="profile-unsaved" role="status">
          Your details have unsaved changes.
        </p>
      ) : null}
      {section === "details" ? <Details {...props} dirty={dirty} /> : section === "answers" ? <Answers answers={props.answers} onAnswers={props.onAnswers} /> : <Extension pairing={props.pairing} onPairing={props.onPairing} />}
    </section>
  );
}

function Details({ draft, onDraft, onSave, onDiscard, dirty }: Props & { dirty: boolean }) {
  const set = (key: keyof ProfileDetails) => (value: string) => onDraft({ ...draft, [key]: value });
  const text = (key: keyof ProfileDetails, label: string, options: { type?: string; required?: string; placeholder?: string; autoComplete?: string } = {}) => (
    <Field name={key}>
      <FieldLabel className="field-label">{label}</FieldLabel>
      <GlassInput
        className="w-full"
        type={options.type ?? "text"}
        required={!!options.required}
        placeholder={options.placeholder}
        autoComplete={options.autoComplete ?? "off"}
        clearLabel={`Clear ${label.toLowerCase()}`}
        value={draft[key]}
        onValueChange={set(key)}
      />
      {options.required ? <GlassInputError match="valueMissing">{options.required}</GlassInputError> : null}
      {options.type === "email" ? <GlassInputError match="typeMismatch">Enter an email address, like name@example.edu.</GlassInputError> : null}
      {options.type === "url" ? <GlassInputError match="typeMismatch">Enter a full link that starts with https://.</GlassInputError> : null}
    </Field>
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty) onSave();
  }

  return (
    <form className="profile-form" onSubmit={submit}>
      <fieldset>
        <legend>Basics</legend>
        <div className="profile-grid">
          {text("fullName", "Full name", { required: "Enter your full name.", autoComplete: "name" })}
          {text("preferredName", "Preferred name")}
          {text("pronouns", "Pronouns", { placeholder: "For example, she/her" })}
        </div>
      </fieldset>
      <fieldset>
        <legend>Contact and links</legend>
        <div className="profile-grid">
          {text("email", "Email", { type: "email", required: "Enter your email.", autoComplete: "email" })}
          {text("phone", "Phone", { type: "tel", autoComplete: "tel" })}
          {text("linkedin", "LinkedIn", { type: "url", placeholder: "https://linkedin.com/in/…" })}
          {text("github", "GitHub", { type: "url", placeholder: "https://github.com/…" })}
          {text("portfolio", "Portfolio", { type: "url" })}
        </div>
      </fieldset>
      <fieldset>
        <legend>Work</legend>
        <div className="profile-grid">
          <GlassSelect label="Work authorization" className="settings-field" value={draft.authorization} onValueChange={(value) => value && set("authorization")(String(value))} options={AUTHORIZATION} />
          {text("startDate", "Earliest start date", { type: "date" })}
        </div>
      </fieldset>
      <div className="profile-actions">
        <p className="muted" role="status">
          {dirty ? "You have unsaved changes. They stay here until you save or discard them." : "Everything is saved"}
        </p>
        {dirty ? (
          <GlassButton type="button" material="tinted" className="bg-lapis-pale text-lapis" onClick={onDiscard}>
            Discard Changes
          </GlassButton>
        ) : null}
        <GlassButton type="submit" material="tinted" className="bg-lapis text-white" disabled={!dirty}>
          Save Profile
        </GlassButton>
      </div>
    </form>
  );
}

function Answers({ answers, onAnswers }: { answers: SavedAnswer[]; onAnswers: (answers: SavedAnswer[], message: string) => void }) {
  // The answer being written or edited ("new" for a new one), and the one waiting for Delete.
  const [editing, setEditing] = useState<{ id: string; question: string; answer: string } | null>(null);
  const [deleting, setDeleting] = useState<SavedAnswer | null>(null);
  const back = (id: string) => window.setTimeout(() => document.querySelector<HTMLElement>(`[data-answer="${id}"]`)?.focus(), 50);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !editing.question.trim() || !editing.answer.trim()) return;
    const entry = { id: editing.id === "new" ? `a${Date.now()}` : editing.id, question: editing.question.trim(), answer: editing.answer.trim() };
    onAnswers(editing.id === "new" ? [...answers, entry] : answers.map((item) => (item.id === entry.id ? entry : item)), editing.id === "new" ? "Answer saved" : "Answer updated");
    setEditing(null);
    back(editing.id === "new" ? "add" : entry.id);
  }

  return (
    <div className="profile-answers">
      {answers.length ? (
        <ul className="list">
          {answers.map((item) => (
            <li key={item.id} className="settings-row answer-row">
              <div>
                <p className="row-title">{item.question}</p>
                <p className="row-meta answer-text">{item.answer}</p>
              </div>
              <div className="row-buttons">
                <GlassButton size="sm" material="tinted" className="bg-lapis-pale text-lapis" data-answer={item.id} aria-label={`Edit the answer to “${item.question}”`} onClick={() => setEditing({ ...item })}>
                  Edit
                </GlassButton>
                <GlassButton size="sm" material="tinted" className="bg-lapis-pale text-lapis" aria-label={`Delete the answer to “${item.question}”`} onClick={() => setDeleting(item)}>
                  Delete
                </GlassButton>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted empty-note">No saved answers yet. Save the ones you write often, and the extension offers them on applications.</p>
      )}
      <div className="profile-actions">
        <p className="muted">The extension offers these when an application asks the same question</p>
        <GlassButton material="tinted" className="bg-lapis text-white" data-answer="add" onClick={() => setEditing({ id: "new", question: "", answer: "" })}>
          Add Answer
        </GlassButton>
      </div>

      <GlassDialog
        open={!!editing}
        onOpenChange={(open) => {
          if (open || !editing) return;
          back(editing.id === "new" ? "add" : editing.id);
          setEditing(null);
        }}
      >
        {editing ? (
          <GlassDialogContent className="task-editor">
            <GlassDialogTitle>{editing.id === "new" ? "Add Answer" : "Edit Answer"}</GlassDialogTitle>
            <GlassDialogDescription>Write it once, and the extension can fill it in for you.</GlassDialogDescription>
            <form className="editor-form" onSubmit={save}>
              <Field name="question">
                <FieldLabel className="field-label">Question</FieldLabel>
                <GlassInput className="w-full" required autoComplete="off" clearLabel="Clear question" placeholder="For example, When can you start?" value={editing.question} onValueChange={(question) => setEditing({ ...editing, question })} />
                <GlassInputError match="valueMissing">Enter a question.</GlassInputError>
              </Field>
              <label className="field-label" htmlFor="answer-text">
                Answer
              </label>
              <textarea id="answer-text" className="field-textarea" required rows={5} value={editing.answer} onChange={(event) => setEditing({ ...editing, answer: event.target.value })} />
              <GlassDialogFooter>
                <GlassDialogClose type="button">Cancel</GlassDialogClose>
                <GlassButton type="submit" material="tinted" className="bg-lapis text-white">
                  {editing.id === "new" ? "Save Answer" : "Save Changes"}
                </GlassButton>
              </GlassDialogFooter>
            </form>
          </GlassDialogContent>
        ) : null}
      </GlassDialog>

      <GlassDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (open) return;
          setDeleting(null);
          back("add");
        }}
      >
        {deleting ? (
          <GlassDialogContent className="task-editor">
            <GlassDialogTitle>Delete this saved answer?</GlassDialogTitle>
            <GlassDialogDescription>“{deleting.question}” The extension stops offering it. You can’t undo this.</GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose variant="solid" className="!bg-lapis" onClick={() => onAnswers(answers.filter((item) => item.id !== deleting.id), "Answer deleted")}>
                Delete Answer
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        ) : null}
      </GlassDialog>
    </div>
  );
}

/** A new sample token each time you pair or replace, so the old one visibly stops being the one. */
function newToken() {
  const part = () => Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  return `bp-pair-${part()}-${part()}-${part()}`;
}

function Extension({ pairing, onPairing }: { pairing: Pairing; onPairing: (pairing: Pairing, message?: string) => void }) {
  const [asking, setAsking] = useState<"replace" | "unpair" | null>(null);
  const [copied, setCopied] = useState("");
  const [token, setToken] = useState(newToken);
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied("Copied. Paste it into the BearPlans extension, then choose Done.");
    } catch {
      setCopied("Couldn’t copy. Select the token and copy it yourself.");
    }
  }
  return (
    <div className="profile-extension">
      <div className="settings-row">
        <div>
          <p className="row-title">BearPlans extension</p>
          <p className="row-meta">{pairing === "paired" ? "Paired · token saved on this laptop" : pairing === "pairing" ? "Waiting for you to paste the token" : "Not paired"}</p>
        </div>
        {pairing === "unpaired" ? (
          <GlassButton material="tinted" className="bg-lapis text-white" data-pair="main" onClick={() => { setCopied(""); setToken(newToken()); onPairing("pairing"); }}>
            Pair Extension
          </GlassButton>
        ) : pairing === "paired" ? (
          <div className="row-buttons">
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" data-pair="replace" onClick={() => setAsking("replace")}>
              Replace Token
            </GlassButton>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" data-pair="unpair" onClick={() => setAsking("unpair")}>
              Unpair
            </GlassButton>
          </div>
        ) : null}
      </div>

      {pairing === "pairing" ? (
        <div className="pair-steps">
          <p className="field-label" id="pair-token">Pairing token</p>
          <div className="pair-token-row">
            <code className="pair-token" aria-labelledby="pair-token">{token}</code>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => void copy()}>
              Copy Token
            </GlassButton>
          </div>
          <p className="muted" role="status">{copied || "Copy this token, then paste it into the BearPlans extension in your browser."}</p>
          <div className="profile-actions">
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => onPairing("unpaired")}>
              Cancel
            </GlassButton>
            <GlassButton material="tinted" className="bg-lapis text-white" data-pair="done" onClick={() => onPairing("paired", "Extension paired")}>
              Done
            </GlassButton>
          </div>
        </div>
      ) : (
        <p className="muted settings-foot">
          {pairing === "paired"
            ? "The extension can read your details and saved answers to fill applications. It can’t see your plans or focus history."
            : "Pair the extension to let it fill job applications with your details and saved answers."}
        </p>
      )}

      <GlassDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (open || !asking) return;
          const which = asking;
          setAsking(null);
          window.setTimeout(() => document.querySelector<HTMLElement>(`[data-pair="${which}"], [data-pair="main"]`)?.focus(), 50);
        }}
      >
        {asking ? (
          <GlassDialogContent className="task-editor">
            <GlassDialogTitle>{asking === "replace" ? "Replace the extension token?" : "Unpair the extension?"}</GlassDialogTitle>
            <GlassDialogDescription>
              {asking === "replace"
                ? "The old token stops working. You’ll paste the new one into the extension."
                : "The old token stops working, and the extension can’t fill applications until you pair it again."}
            </GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose
                variant="solid"
                className="!bg-lapis"
                onClick={() => {
                  setCopied("");
                  setToken(newToken());
                  onPairing(asking === "replace" ? "pairing" : "unpaired", asking === "replace" ? undefined : "Extension unpaired");
                }}
              >
                {asking === "replace" ? "Replace Token" : "Unpair"}
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        ) : null}
      </GlassDialog>
    </div>
  );
}
