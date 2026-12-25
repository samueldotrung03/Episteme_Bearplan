import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ApiError, ESTIMATE_MAX_MINUTES, ESTIMATE_MIN_MINUTES, INBOX_MAX_PARTS, INBOX_MIN_PARTS, INBOX_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH,
  listInboxItems, listTasks, type InboxAction, type InboxDecisionResult, type InboxItem, type InboxMail, type Project, type Task,
} from "./api";
import { GlassTabs } from "@/components/liquid-glass";
import {
  GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { GlassTextField } from "./GlassTextField";
import { AiProposals } from "./AiProposals";
import { MailNote } from "./Mail";
import { TintedButton } from "./TintedButton";
import { addDays } from "./WeeklyPlanner";
import {
  dayLabel, describeOperation, formOf, linkableTasks, restoreDraft, shorten, suggestParts, suggestTitle, viewOf,
  type FormDraft, type FormKind, type InboxOperation, type InboxView,
} from "./inboxModel";
import {
  INBOX_PENDING_KEY, InboxRecoveryError, checkInboxOperation, readPendingInbox, settledPendingInbox, startInboxOperation, type InboxOutcome,
} from "./inboxRecovery";

const DRAFT_KEY = "bearplans.inbox.draft.v1";
const VIEWS = [{ value: "open", label: "To sort" }, { value: "aside", label: "Set aside" }, { value: "sorted", label: "Sorted" }] as const;
const EMPTY: Record<InboxView, string> = { open: "Nothing to sort", aside: "Nothing set aside", sorted: "Nothing sorted yet" };
const FORM_NAMES: Record<FormKind, string> = { create: "Make a task", split: "Split", link: "Link to a task", defer: "Bring back later", edit: "Edit" };
const SOURCE_NOTES = { current: "", changed: "Source changed", stale: "Source may be out of date", unavailable: "Source no longer available" };
/** These need the current source; the service refuses them until a changed one is reviewed. */
const NEEDS_SOURCE: FormKind[] = ["create", "split", "link"];

const message = (error: unknown) => error instanceof ApiError && error.status === 404
  ? "This version of the BearPlans service does not have the Inbox yet. Update BearPlans and restart it."
  : error instanceof Error ? error.message : "Something went wrong. Try again.";
const composing = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;
/** True when nothing the user is using has focus, so moving it interrupts no one. */
const focusIsIdle = () => {
  const active = document.activeElement;
  return !active || active === document.body || active.matches(":disabled, #inbox-heading, #inbox-list-heading");
};
function readDraft() { try { return localStorage.getItem(DRAFT_KEY) ?? ""; } catch { return ""; } }
function firstPending(): { pending: InboxOperation | null; blocked: string } {
  try { return { pending: readPendingInbox(), blocked: "" }; } catch (error) { return { pending: null, blocked: message(error) }; }
}
/** Without a limit, date fields accept six-digit years. */
const LAST_DAY = "9999-12-24";
const formKey = (id: string, kind: FormKind) => `${id}:${kind}`;

type Notice = { text: string; undo?: InboxItem; today?: boolean };
type Props = {
  visible: boolean; projects: Project[]; selectedProjectId: string | null; today: string | null;
  /** Every known task, to name linked ones. */
  tasks: Task[];
  /** A task was created: refresh the task and planning views. */
  onChanged: () => void;
  /** A list from ChatGPT or Claude was added or undone, so a project may have come or gone too. */
  onListsChanged: () => void;
  /** The day may have changed while the app stayed open. */
  onCheckDay: () => void;
  onOpenToday: () => void;
};

/** Capture first, sort later. Stays mounted across navigation so drafts survive. */
export function Inbox({ visible, projects, selectedProjectId, today, tasks, onChanged, onListsChanged, onCheckDay, onOpenToday }: Props) {
  const [initial] = useState(firstPending);
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState<InboxView>("open");
  const [draft, setDraft] = useState(readDraft);
  const [form, setForm] = useState<{ id: string; kind: FormKind } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FormDraft>>({});
  const [captureError, setCaptureError] = useState("");
  const [formError, setFormError] = useState<{ key: string; text: string } | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<InboxOperation | null>(null);
  const [pending, setPending] = useState(initial.pending);
  const [stillPending, setStillPending] = useState(false);
  const [blocked, setBlocked] = useState(initial.blocked);
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const itemsRef = useRef<InboxItem[] | null>(null);
  const draftRef = useRef(draft);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const sending = useRef(false);
  const reading = useRef(false);
  const epoch = useRef(0);
  const focusNext = useRef<(() => HTMLElement | null | undefined) | null>(null);
  const locked = busy !== null || pending !== null || blocked !== "";

  function putItems(next: InboxItem[]) { itemsRef.current = next; setItems(next); }
  function changeDraft(text: string) {
    draftRef.current = text; setDraft(text);
    try { if (text) localStorage.setItem(DRAFT_KEY, text); else localStorage.removeItem(DRAFT_KEY); } catch { /* The text stays on screen. */ }
  }
  async function load(): Promise<boolean> {
    const turn = ++epoch.current;
    reading.current = true; setLoadError("");
    try {
      const next = await listInboxItems();
      if (turn !== epoch.current) return false;
      putItems(next); return true;
    } catch (error) {
      if (turn === epoch.current) setLoadError(message(error));
      return false;
    } finally { if (turn === epoch.current) reading.current = false; }
  }

  useEffect(() => {
    if (!visible) return;
    if (!sending.current) void load();
    onCheckDay();
    // As on Study: arrow keys in the desktop bar keep their focused link.
    if (!document.activeElement?.matches('.main-navigation-track a[href="#inbox"]')) heading.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    // Coming back to the window: another one may have sorted items, or deferred ones may be due.
    const onFocus = () => { onCheckDay(); if (!sending.current) void load(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  });
  useEffect(() => {
    if (!focusNext.current || busy) return;
    const target = focusNext.current();
    focusNext.current = null;
    if (visible && focusIsIdle()) target?.focus();
  });
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DRAFT_KEY && (event.oldValue ?? "") === draftRef.current) { draftRef.current = event.newValue ?? ""; setDraft(draftRef.current); }
      if (event.key === INBOX_PENDING_KEY || event.key === null) void syncPending();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  });

  /** Another window wrote or cleared the pending record. Wait until it is not mid-save. */
  async function syncPending() {
    if (sending.current) return;
    const before = pendingRef.current;
    let next: InboxOperation | null;
    try { next = await settledPendingInbox(); } catch (error) { setBlocked(message(error)); return; }
    if (sending.current) return;
    setBlocked(""); setPending(next); setStillPending(false);
    if (before && before.body.operation_id !== next?.body.operation_id) resolvedElsewhere(before);
    else if (!next && visible) void load();
  }
  function resolvedElsewhere(operation: InboxOperation) {
    setNotice({ text: "The unconfirmed save was checked in another window. Look in the list before trying it again." });
    if (operation.kind === "decide" && operation.body.action === "create") onChanged();
    void load().then((fresh) => {
      if (!fresh || operation.kind !== "decide") return;
      if (itemsRef.current?.find((item) => item.id === operation.id)?.status !== "open") setForm((current) => current?.id === operation.id ? null : current);
    });
  }

  async function run(operation: InboxOperation, check = false) {
    if (sending.current || (!check && locked)) return;
    sending.current = true;
    setBusy(operation); setNotice(null); setActionError(""); setCaptureError(""); setFormError(null);
    // A read that started before this write must not undo its result.
    let reload = reading.current || !itemsRef.current;
    epoch.current += 1; reading.current = false;
    try {
      const outcome = await (check ? checkInboxOperation(operation.body.operation_id) : startInboxOperation(operation));
      setPending(null); setStillPending(false);
      if (outcome.status === "saved") { applySaved(outcome); reload = true; }
      else if (await applyRejected(outcome, check)) reload = false;
    } catch (error) {
      let stored: InboxOperation | null = null;
      try { stored = readPendingInbox(); setPending(stored); } catch (unreadable) { setBlocked(message(unreadable)); }
      const recovery = error instanceof InboxRecoveryError;
      if (check && recovery && !stored) { resolvedElsewhere(operation); reload = false; }
      else if (recovery) showError(operation, message(error));
      else if (!stored) showError(operation, "The save could not be confirmed. Look in the list before trying it again.");
      else { setStillPending(check); focusNext.current = () => section.current?.querySelector<HTMLElement>(".inbox-check"); }
    } finally { sending.current = false; setBusy(null); }
    // A failed refresh shows its own message; the save above still stands.
    if (reload) void load();
  }

  function applySaved({ operation, item, decision }: Extract<InboxOutcome, { status: "saved" }>) {
    if (operation.kind === "item") {
      if (itemsRef.current) putItems([item, ...itemsRef.current.filter((other) => other.id !== item.id)]);
      if (draftRef.current.trim() === operation.body.text) changeDraft("");
      setView("open"); setNotice({ text: "Added to Inbox." });
      focusNext.current = () => box.current;
      return;
    }
    const { body } = operation;
    const parts = decision?.parts ?? [];
    if (itemsRef.current) {
      const added = new Set(parts.map((part) => part.id));
      putItems(itemsRef.current.filter((other) => !added.has(other.id)).flatMap((other) => other.id === item.id ? [...parts, item] : [other]));
    }
    const saved = formOf(body);
    // The item's other drafts follow this window's own change. One already behind another window's change stays behind.
    setDrafts((current) => Object.fromEntries(Object.entries(current)
      .filter(([key]) => !saved || key !== formKey(item.id, saved.kind))
      .map(([key, kept]) => [key, key.startsWith(`${item.id}:`) && kept.base === body.expected_revision ? { ...kept, base: item.revision } : kept])));
    setForm((current) => current?.id === item.id ? null : current);
    setNotice(savedNotice(body, item, decision));
    focusNext.current = body.action === "edit" || body.action === "refresh" ? () => rowControl(item.id, "edit") : () => listHeading.current;
    if (body.action === "create") onChanged();
  }
  function savedNotice(body: InboxAction, item: InboxItem, decision: InboxDecisionResult | null): Notice {
    switch (body.action) {
      case "edit": return { text: "Saved." };
      case "split": return { text: `Split into ${decision?.parts.length ?? body.parts.length} items.` };
      case "defer": return { text: `Set aside until ${dayLabel(body.until)}.`, undo: item };
      case "park": return { text: "Parked.", undo: item };
      case "dismiss": return { text: "Dismissed.", undo: item };
      case "reopen": return { text: item.status === "opportunity" ? "Moved back to Sorted." : "Moved back to To sort." };
      case "refresh": return { text: "Source marked as reviewed. The text here has not changed." };
      case "link": return { text: "Linked to the task." };
      case "create": {
        const planned = decision?.placement?.planned_date;
        if (planned && planned === today) return { text: "Added to Today.", today: true };
        if (planned) return { text: `Added for ${dayLabel(planned)}.` };
        const project = projects.find(({ id }) => id === decision?.task?.project_id);
        return { text: project ? `Task added to the ${project.name} project.` : "Task added." };
      }
    }
  }
  function showError(operation: InboxOperation, text: string) {
    if (operation.kind === "item") { setCaptureError(text); focusNext.current = () => box.current; return; }
    const kind = formOf(operation.body)?.kind;
    if (kind && form?.id === operation.id && form.kind === kind) setFormError({ key: formKey(operation.id, kind), text });
    else { setActionError(text); focusNext.current = () => rowControl(operation.id, "edit") ?? listHeading.current; }
  }
  /** Nothing was saved. The form's draft now rests on the version the user can see. Keep or restore the user's words; returns whether the list is already fresh. */
  async function applyRejected({ operation, error }: Extract<InboxOutcome, { status: "rejected" }>, check: boolean): Promise<boolean> {
    const conflict = error.status === 409;
    const fresh = conflict || !itemsRef.current ? await load() : false;
    const text = conflict && error.field === "expected_revision" ? `This changed elsewhere. ${message(error)}${fresh ? " The latest version is loaded." : ""}` : message(error);
    if (check && operation.kind === "item") changeDraft(restoreDraft(draftRef.current, operation.body.text));
    const saved = operation.kind === "decide" ? formOf(operation.body) : null;
    if (!saved || operation.kind === "item") { showError(operation, text); return fresh; }
    const item = itemsRef.current?.find(({ id }) => id === operation.id);
    if (!item) { setActionError([text, describeOperation(operation).text].filter(Boolean).join("\n")); return fresh; }
    const key = formKey(item.id, saved.kind);
    setDrafts((current) => ({ ...current, [key]: { ...(current[key] ?? saved.draft), base: conflict && fresh ? item.revision : operation.body.expected_revision } }));
    setForm({ id: item.id, kind: saved.kind }); setFormError({ key, text }); if (check) setView(viewOf(item));
    return fresh;
  }

  const rowControl = (id: string, kind: FormKind) => document.getElementById(`inbox-item-${id}`)
    ?.querySelector<HTMLElement>(kind === "create" ? ".inbox-make" : ".inbox-more");
  const decide = (item: InboxItem, action: InboxAction, revision = item.revision) =>
    void run({ kind: "decide", id: item.id, body: { ...action, operation_id: crypto.randomUUID(), expected_revision: revision } });
  function openForm(item: InboxItem, kind: FormKind) { setForm({ id: item.id, kind }); setFormError(null); setNotice(null); setActionError(""); onCheckDay(); }
  function closeForm(item: InboxItem, kind: FormKind) {
    setForm(null); setFormError(null);
    setDrafts(({ [formKey(item.id, kind)]: _closed, ...rest }) => rest);
    focusNext.current = () => rowControl(item.id, kind);
  }
  function capture(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || locked) return;
    if ([...text].length > INBOX_TEXT_MAX_LENGTH) { setCaptureError(`Keep this to ${INBOX_TEXT_MAX_LENGTH} characters or fewer.`); return; }
    void run({ kind: "item", body: { operation_id: crypto.randomUUID(), text } });
  }

  const saving = busy ?? pending;
  const boxHeld = saving?.kind === "item" && draft.trim() === saving.body.text;
  const open = items?.filter((item) => viewOf(item) === "open").length;
  // An open form keeps its row, even if the item was sorted elsewhere in the meantime.
  const rows = items?.filter((item) => viewOf(item) === view || item.id === form?.id) ?? [];
  const waiting = pending ? describeOperation(pending) : null;
  const waitingItem = pending?.kind === "decide" ? items?.find(({ id }) => id === pending.id) : undefined;

  return <section ref={section} className="inbox-screen" aria-labelledby="inbox-heading" hidden={!visible}>
    <div className="screen-head"><h2 id="inbox-heading" className="inbox-title" ref={heading} tabIndex={-1}>Inbox</h2></div>
    <MailNote visible={visible} onChecked={() => { if (!sending.current) void load(); }} />
    <AiProposals visible={visible} projects={projects} onChanged={onListsChanged} />
    <form className="panel inbox-capture" aria-label="Add to Inbox" onSubmit={capture}>
      <label className="visually-hidden" htmlFor="inbox-new">New item</label>
      <textarea id="inbox-new" ref={box} rows={2} placeholder="What's on your mind?" maxLength={INBOX_TEXT_MAX_LENGTH} value={draft} readOnly={boxHeld}
        aria-describedby={captureError ? "inbox-new-error" : undefined}
        onChange={(event) => { changeDraft(event.target.value); if (captureError) setCaptureError(""); }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || composing(event)) return;
          event.preventDefault();
          if (!event.repeat) capture();
        }} />
      {captureError ? <p id="inbox-new-error" className="error" role="alert">{captureError}</p> : null}
      <div className="inbox-buttons"><TintedButton tone="ink" type="submit" disabled={locked || !draft.trim()}>{busy?.kind === "item" ? "Adding…" : "Add to Inbox"}</TintedButton></div>
    </form>

    {waiting ? <div className="panel inbox-alert" role="alert">
      <p>{stillPending ? "This save is still not confirmed. Check it again in a moment." : "This save is not confirmed. Check it before making other Inbox changes."}</p>
      <p className="inbox-waiting"><span className="row-meta">{waiting.label}</span><span className="inbox-text">{waiting.text || (waitingItem ? shorten(waitingItem.text) : "")}</span></p>
      <TintedButton tone="surface" className="inbox-check" disabled={busy !== null} onClick={() => { if (pending) void run(pending, true); }}>{busy ? "Checking…" : "Check save"}</TintedButton>
    </div> : null}
    {blocked ? <p className="panel inbox-alert" role="alert">{blocked}</p> : null}
    {actionError ? <p className="panel inbox-alert inbox-text" role="alert">{actionError}</p> : null}
    <div className="inbox-notice" role="status">{notice ? <>
      <span>{notice.text}</span>
      {notice.undo ? <button type="button" className="text-link" disabled={locked} onClick={() => { if (notice.undo) decide(notice.undo, { action: "reopen" }); }}>Undo</button> : null}
      {notice.today ? <button type="button" className="text-link" onClick={onOpenToday}>Open Today</button> : null}
    </> : null}</div>

    <GlassTabs aria-label="Inbox view" highlightClassName={GLASS_HIGHLIGHT} value={view} options={VIEWS}
      onValueChange={(next) => { setView(next); if (!locked) { setForm(null); setFormError(null); } }} />
    <div className="panel inbox-panel">
      <div className="panel-head">
        <h3 id="inbox-list-heading" ref={listHeading} tabIndex={-1}>{view === "open" && open ? `${open} to sort` : VIEWS.find(({ value }) => value === view)?.label}</h3>
        {view === "open" || !open ? null : <p className="muted">{open} to sort</p>}
      </div>
      {loadError ? <div className="error-line" role="alert"><p>{items ? `The list could not refresh. ${loadError}` : loadError}</p>
        <TintedButton tone="surface" disabled={busy !== null} onClick={() => void load()}>Retry</TintedButton></div>
        : items === null && visible ? <p className="muted" role="status">Loading…</p> : null}
      {items && rows.length === 0 ? <p className="note">{EMPTY[view]}</p> : null}
      {rows.length ? <ul className="list" aria-labelledby="inbox-list-heading">{rows.map((item) => {
        const kind = form?.id === item.id ? form.kind : null;
        return <InboxRow key={item.id} item={item} parent={items?.find(({ id }) => id === item.parent_id)} task={tasks.find(({ id }) => id === item.task_id)}
          locked={locked} openKind={kind} onOpen={(next) => openForm(item, next)} onDecide={(action) => decide(item, action)}>
          {kind ? <ItemForm key={kind} item={item} kind={kind} draft={drafts[formKey(item.id, kind)] ?? {}} locked={locked}
            busy={busy?.kind === "decide" && busy.id === item.id} error={formError?.key === formKey(item.id, kind) ? formError : null}
            projects={projects} selectedProjectId={selectedProjectId} today={today}
            onDraft={(next) => setDrafts((current) => ({ ...current, [formKey(item.id, kind)]: next }))}
            onCancel={() => closeForm(item, kind)} onSubmit={(action) => decide(item, action, drafts[formKey(item.id, kind)]?.base)} /> : null}
        </InboxRow>;
      })}</ul> : null}
    </div>
  </section>;
}

function InboxRow({ item, parent, task, locked, openKind, onOpen, onDecide, children }: {
  item: InboxItem; parent?: InboxItem; task?: Task; locked: boolean; openKind: FormKind | null;
  onOpen: (kind: FormKind) => void; onDecide: (action: InboxAction) => void; children: React.ReactNode;
}) {
  const name = shorten(item.text);
  const changed = item.source_status === "changed" && item.source_revision !== null;
  const removed = item.status === "linked" && !item.task_id;
  const meta = [
    item.status === "deferred" && item.until ? `Back on ${dayLabel(item.until, false)}` : "",
    item.status === "parked" ? "Parked" : item.status === "dismissed" ? "Dismissed" : item.status === "split" ? "Split into parts" : "",
    item.opportunity ? `Opportunity: ${item.opportunity.name} (${item.opportunity.stage})` : "",
    removed ? "The linked task was removed" : item.task_id ? `Task: ${task?.title ?? "linked"}` : "",
    parent ? `Part of: ${shorten(parent.text, 40)}` : "",
    item.source_status ? SOURCE_NOTES[item.source_status] : "",
  ].filter(Boolean).join(" · ");
  // These take the row away, often before its menu has closed, so the menu hands focus to the list instead.
  const leaving = useRef(false);
  const leave = (action: "park" | "dismiss") => { leaving.current = true; onDecide({ action }); };
  const menu: [string, () => void, boolean?][] = [
    ["Edit", () => onOpen("edit")], ["Split", () => onOpen("split"), changed], ["Link to a task", () => onOpen("link"), changed],
    ["Bring back later", () => onOpen("defer")], ["Park", () => leave("park")], ["Dismiss", () => leave("dismiss")],
  ];
  return <li id={`inbox-item-${item.id}`}>
    <div className="row inbox-row">
      <div className="row-main">
        <div className="row-title inbox-text">{item.text}</div>
        {item.mail ? <MailLines mail={item.mail} /> : null}
        {meta ? <div className="row-meta">{meta}</div> : null}
      </div>
      {item.status === "open" ? <div className="row-actions">
        <TintedButton tone="surface" className="inbox-make" aria-label={`Make a task: ${name}`} aria-expanded={openKind === "create"} disabled={locked || changed} onClick={() => onOpen("create")}>Make a task</TintedButton>
        <GlassDropdownMenu>
          <GlassDropdownMenuTrigger className="inbox-more" data-glass-fill="" aria-label={`More: ${name}`} disabled={locked}>More</GlassDropdownMenuTrigger>
          {/* A choice that opened a form gives focus to that form, not back to this button. */}
          <GlassDropdownMenuContent align="end" finalFocus={() => {
            if (leaving.current) { leaving.current = false; return document.getElementById("inbox-list-heading"); }
            return document.getElementById(`inbox-item-${item.id}`)?.querySelector<HTMLElement>("[data-autofocus]");
          }}>
            {menu.map(([label, choose, disabled]) => <GlassDropdownMenuItem key={label} disabled={disabled} onSelect={choose}>{label}</GlassDropdownMenuItem>)}
          </GlassDropdownMenuContent>
        </GlassDropdownMenu>
      </div> : viewOf(item) === "aside" || removed ? <div className="row-actions">
        <TintedButton tone="surface" aria-label={`Move back: ${name}`} disabled={locked} onClick={() => onDecide({ action: "reopen" })}>Move back</TintedButton>
      </div> : null}
    </div>
    {changed && item.status === "open" ? <div className="error-line inbox-source">
      <span>Check this text against the source before you make a task, split or link it.</span>
      <TintedButton tone="surface" aria-label={`Mark as reviewed: ${name}`} disabled={locked}
        onClick={() => { if (item.source_revision !== null) onDecide({ action: "refresh", evidence_revision: item.source_revision }); }}>Mark as reviewed</TintedButton>
    </div> : null}
    {children}
  </li>;
}

/** The email behind a suggestion. Its words stay plain text; the only link is BearPlans' own link to Gmail. */
function MailLines({ mail }: { mail: InboxMail }) {
  return <>
    {mail.quote ? <div className="row-meta inbox-quote">“{mail.quote}”</div> : null}
    <div className="row-meta inbox-text">
      {[mail.due ? `Due ${dayLabel(mail.due)}` : "", mail.subject, mail.sender, dayLabel(mail.received, false)].filter(Boolean).join(" · ")}
      {mail.link ? <> · <a className="text-link" href={mail.link} target="_blank" rel="noopener noreferrer">Open in Gmail</a></> : null}
    </div>
  </>;
}

function ItemForm({ item, kind, draft, locked, busy, error, projects, selectedProjectId, today, onDraft, onCancel, onSubmit }: {
  item: InboxItem; kind: FormKind; draft: FormDraft; locked: boolean; busy: boolean; error: { text: string } | null;
  projects: Project[]; selectedProjectId: string | null; today: string | null;
  onDraft: (draft: FormDraft) => void; onCancel: () => void; onSubmit: (action: InboxAction) => void;
}) {
  const uid = useId();
  const root = useRef<HTMLFormElement>(null);
  const focusPart = useRef<number | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [tasksError, setTasksError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const set = (patch: FormDraft) => onDraft({ base: item.revision, ...draft, ...patch });
  const focusFirst = () => root.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();

  useEffect(focusFirst, []);
  useEffect(() => { if (error && !locked && focusIsIdle()) focusFirst(); }, [error, locked]);
  // A refused link may mean the task changed, so its revision is read again.
  useEffect(() => {
    if (kind !== "link") return;
    let live = true;
    setTasks(null); setTasksError("");
    listTasks().then((loaded) => { if (live) setTasks(linkableTasks(loaded.tasks)); }, (failure: unknown) => { if (live) setTasksError(failure instanceof Error ? failure.message : message(failure)); });
    return () => { live = false; };
  }, [kind, attempt, error]);
  useEffect(() => {
    if (focusPart.current === null) return;
    root.current?.querySelectorAll("textarea")[focusPart.current]?.focus();
    focusPart.current = null;
  });

  const suggested = suggestTitle(item.text);
  const title = draft.title ?? suggested.title;
  const openProjects = projects.filter((item) => !item.completed_at);
  const project = draft.project ?? selectedProjectId ?? openProjects[0]?.id ?? "";
  const day = draft.day ?? today ?? "";
  // The day the email gave. One that has passed cannot be a new task's due date.
  const due = draft.due ?? (item.mail?.due && (!today || item.mail.due >= today) ? item.mail.due : "");
  const parts = draft.parts ?? suggestParts(item.text);
  const filled = parts.map((part) => part.trim()).filter(Boolean);
  const partTooLong = filled.some((part) => [...part].length > INBOX_TEXT_MAX_LENGTH);
  const text = draft.text ?? item.text;
  const chosen = tasks?.find(({ id }) => id === draft.task);
  const titleTooLong = [...title.trim()].length > TITLE_MAX_LENGTH;

  function action(): InboxAction | null {
    switch (kind) {
      case "edit": return text.trim() ? { action: "edit", text: text.trim() } : null;
      case "split": return filled.length >= INBOX_MIN_PARTS && !partTooLong ? { action: "split", parts: filled } : null;
      case "defer": return draft.until ? { action: "defer", until: draft.until } : null;
      case "link": return chosen ? { action: "link", task_id: chosen.id, task_revision: chosen.revision } : null;
      case "create": return !title.trim() || titleTooLong ? null : {
        action: "create", title: title.trim(), ...(project ? { project_id: project } : {}), ...(day ? { planned_date: day } : {}),
        ...(due ? { deadline: due } : {}), ...(draft.estimate ? { estimate_minutes: Number(draft.estimate) } : {}),
      };
    }
  }
  const ready = action();
  const waitsForSource = NEEDS_SOURCE.includes(kind) && item.source_status === "changed";
  const label = { create: "Add task", split: `Split into ${filled.length} items`, link: "Link task", defer: "Set aside", edit: "Save" }[kind];
  function movePart(next: string[], focus: number) { focusPart.current = focus; set({ parts: next }); }

  function fields() {
    if (kind === "edit") return <div className="field"><label htmlFor={`${uid}-text`}>Text</label>
      <textarea id={`${uid}-text`} data-autofocus="" rows={3} maxLength={INBOX_TEXT_MAX_LENGTH} value={text} onChange={(event) => set({ text: event.target.value })} /></div>;
    if (kind === "defer") return <div className="field inbox-date"><label htmlFor={`${uid}-until`}>Bring back on</label>
      <input id={`${uid}-until`} data-autofocus="" type="date" required max={LAST_DAY} min={today ? addDays(today, 1) : undefined} value={draft.until ?? ""} onChange={(event) => set({ until: event.target.value })} /></div>;
    if (kind === "split") return <>
      <ol className="inbox-parts">{parts.map((part, index) => <li key={index}>
        <textarea aria-label={`Part ${index + 1}`} data-autofocus={index === 0 ? "" : undefined} rows={1} maxLength={INBOX_TEXT_MAX_LENGTH} value={part}
          onChange={(event) => set({ parts: parts.map((old, at) => at === index ? event.target.value : old) })} />
        <button type="button" className="text-link" aria-label={`Remove part ${index + 1}`} disabled={parts.length <= INBOX_MIN_PARTS}
          onClick={() => movePart(parts.filter((_, at) => at !== index), Math.max(0, index - 1))}>Remove</button>
      </li>)}</ol>
      {partTooLong ? <p className="error">Keep each part to {INBOX_TEXT_MAX_LENGTH} characters or fewer.</p> : null}
      <button type="button" className="text-link" disabled={parts.length >= INBOX_MAX_PARTS} onClick={() => movePart([...parts, ""], parts.length)}>Add a part</button>
    </>;
    if (kind === "link") {
      const wanted = query.trim().toLocaleLowerCase();
      const shown = tasks?.filter((task) => task.id === draft.task || task.title.toLocaleLowerCase().includes(wanted)) ?? [];
      return <>
        <div className="field"><label htmlFor={`${uid}-find`}>Find a task</label>
          <input id={`${uid}-find`} data-autofocus="" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} /></div>
        {tasksError ? <div className="error-line" role="alert"><span>{tasksError}</span><button type="button" className="text-link" onClick={() => setAttempt((count) => count + 1)}>Retry</button></div>
          : !tasks ? <p className="muted" role="status">Loading tasks…</p>
          : shown.length === 0 ? <p className="muted">{tasks.length ? "No tasks match." : "No unfinished tasks."}</p>
          : <fieldset className="inbox-tasks"><legend className="visually-hidden">Task</legend>{shown.map((task) => <label key={task.id}>
            <input type="radio" name={`${uid}-task`} value={task.id} checked={draft.task === task.id} onChange={() => set({ task: task.id })} />
            <span>{task.title} <span className="row-meta">{projects.find(({ id }) => id === task.project_id)?.name}</span></span>
          </label>)}</fieldset>}
      </>;
    }
    return <>
      <div className="field"><label htmlFor={`${uid}-title`}>Title</label>
        <GlassTextField id={`${uid}-title`} data-autofocus="" clearLabel="Clear title" value={title} disabled={locked} required onValueChange={(next) => set({ title: next })}
          aria-invalid={titleTooLong || undefined} aria-describedby={titleTooLong || suggested.cut ? `${uid}-title-note` : undefined} />
        {titleTooLong ? <p id={`${uid}-title-note`} className="error">Keep the title to {TITLE_MAX_LENGTH} characters or fewer.</p>
          : suggested.cut ? <p id={`${uid}-title-note`} className="muted">The title was cut to {TITLE_MAX_LENGTH} characters. The full text stays in the Inbox.</p> : null}</div>
      <div className="inbox-fields">
        <div className="field"><label htmlFor={`${uid}-project`}>Project</label>
          <select id={`${uid}-project`} value={project} onChange={(event) => set({ project: event.target.value })}>
            {openProjects.some(({ id }) => id === project) ? null : <option value={project}>{project ? "Project unavailable" : "Default project"}</option>}
            {openProjects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></div>
        <div className="field"><label htmlFor={`${uid}-day`}>Day</label>
          <input id={`${uid}-day`} type="date" max={LAST_DAY} value={day} onChange={(event) => set({ day: event.target.value })} /></div>
        <div className="field"><label htmlFor={`${uid}-due`}>Due date (optional)</label>
          <input id={`${uid}-due`} type="date" max={LAST_DAY} value={due} onChange={(event) => set({ due: event.target.value })} /></div>
        <div className="field"><label htmlFor={`${uid}-estimate`}>Estimate in minutes (optional)</label>
          <input id={`${uid}-estimate`} type="number" min={ESTIMATE_MIN_MINUTES} max={ESTIMATE_MAX_MINUTES} step={1} value={draft.estimate ?? ""} onChange={(event) => set({ estimate: event.target.value })} /></div>
      </div>
    </>;
  }

  return <form ref={root} className="inbox-form" aria-label={`${FORM_NAMES[kind]}: ${shorten(item.text)}`}
    onSubmit={(event) => { event.preventDefault(); if (ready && !locked && !waitsForSource) onSubmit(ready); }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || locked || composing(event)) return;
      event.preventDefault(); event.stopPropagation(); onCancel();
    }}>
    <fieldset disabled={locked}>
      {fields()}
      {error ? <p className="error" role="alert">{error.text}</p> : null}
      <div className="inbox-buttons">
        <TintedButton tone="surface" type="button" disabled={locked} onClick={onCancel}>Cancel</TintedButton>
        <TintedButton tone="accent" type="submit" disabled={locked || !ready || waitsForSource}>{busy ? "Saving…" : label}</TintedButton>
      </div>
    </fieldset>
  </form>;
}
