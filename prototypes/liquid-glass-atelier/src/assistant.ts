// A stand-in for the live app's local assistant. It reads the sample plan, answers in plain
// sentences, and proposes changes that wait for Apply. It understands a few kinds of request:
// what's due, what to do next, focus time, moving a task to a day, and checking one off.
// When a detail is missing it asks, with choices, as the live app does.
import { TODAY, WEEK_END, WEEK_START, addDays, dayName, duration, estimateOf, weekDates, type FocusSession, type Task } from "./data";

export type ProposalKind = "move" | "complete" | "start" | "stop";
export type ProposalState = "open" | "applied" | "undone" | "dismissed";
export type Proposal = {
  id: string;
  kind: ProposalKind;
  taskId: string;
  summary: string;
  /** For a move: the new planned day. */
  date?: string;
  state: ProposalState;
  /** What the task was before Apply, for Undo. */
  before?: Partial<Task>;
  /** The focus session Apply ended, so Undo can start it again where it stopped. */
  resume?: { taskId: string; estimate: number; seconds: number; paused: boolean; savedId: string | null };
  /** What Undo did, when it says more than “Undone”. */
  undoNote?: string;
  /** From an earlier chat: shown as it ended, with no buttons, since the plan has moved on. */
  past?: string;
};
export type Choice = { value: string; label: string };
export type Question = {
  text: string;
  slot: "task" | "day";
  intent: "move" | "complete";
  choices: Choice[];
  /** Already known: the task, when the day is what's missing. */
  taskId?: string;
  /** Already known: the day, when the task is what's missing. */
  date?: string;
  /** The choice made, once answered. */
  answered?: string;
};
export type Reply = {
  lines: string[];
  list?: string[];
  proposals?: Proposal[];
  question?: Question;
  readOnly: boolean;
  /** What answered, for example “qwen3:8b” or “Claude Code · High effort”. */
  model?: string;
};
export type Turn = { id: string; question: string; reply: Reply | null };

export const SUGGESTIONS = ["What's due this week?", "What should I do next?", "How much did I focus this week?", "Move the essay outline to Friday"];

let next = 0;
const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${(next++).toString(36)}`;

const STOP = new Set(["the", "my", "for", "and", "move", "plan", "put", "mark", "done", "finish", "finished", "complete", "to", "on", "a", "an", "of", "it", "as", "this", "next", "week", "day", "task"]);
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word));

/** The open task whose title shares the most words with the request, if any. */
function findTask(text: string, tasks: Task[]): Task | null {
  const asked = new Set(words(text));
  let best: { task: Task; score: number } | null = null;
  for (const task of tasks.filter((item) => !item.done && !item.hasSteps)) {
    const score = words(task.title).filter((word) => asked.has(word) || [...asked].some((a) => a.length > 4 && word.startsWith(a.slice(0, 5)))).length;
    if (score && (!best || score > best.score)) best = { task, score };
  }
  return best?.task ?? null;
}

/** "Friday", "tomorrow", "today": a day of this week. */
function findDay(text: string): string | null {
  const lower = text.toLowerCase();
  if (/\btoday\b/.test(lower)) return TODAY;
  if (/\btomorrow\b/.test(lower)) return addDays(TODAY, 1);
  return weekDates(WEEK_START).find((date) => lower.includes(dayName(date).toLowerCase())) ?? null;
}

const dayChoices = (): Choice[] =>
  weekDates(WEEK_START)
    .filter((date) => date >= TODAY)
    .map((date) => ({ value: date, label: date === TODAY ? "Today" : dayName(date) }));
const taskChoices = (tasks: Task[]): Choice[] =>
  tasks
    .filter((task) => !task.done && !task.hasSteps)
    .slice(0, 4)
    .map((task) => ({ value: task.id, label: task.title }));

function proposal(kind: ProposalKind, task: Task, date?: string, running?: Task | null): Proposal {
  const summary =
    kind === "move"
      ? `Plan “${task.title}” for ${date === TODAY ? "today" : dayName(date!)}`
      : kind === "complete"
        ? running?.id === task.id
          ? `Mark “${task.title}” as done and end its focus session`
          : `Mark “${task.title}” as done`
        : kind === "stop"
          ? `End the focus session for “${task.title}” early`
          : `Start a ${estimateOf(task)} min focus session for “${task.title}”`;
  return { id: uid("p"), kind, taskId: task.id, summary, date, state: "open" };
}

function moveOrAsk(task: Task | null, date: string | null, tasks: Task[]): Reply {
  if (!task)
    return {
      lines: ["Which task do you mean?"],
      question: { text: "Which task should move?", slot: "task", intent: "move", choices: taskChoices(tasks), date: date ?? undefined },
      readOnly: true,
    };
  if (!date)
    return {
      lines: [`Which day should “${task.title}” move to?`],
      question: { text: "Which day?", slot: "day", intent: "move", choices: dayChoices(), taskId: task.id },
      readOnly: true,
    };
  if (task.plannedDate === date) return { lines: [`“${task.title}” is already planned for ${dayName(date)}.`], readOnly: true };
  const due = task.deadline && task.deadline < date ? ` Its deadline is ${dayName(task.deadline)}, before that day.` : "";
  return { lines: [`Here's the change. It waits for you to apply it.${due}`], proposals: [proposal("move", task, date)], readOnly: false };
}

/**
 * Answers a request, or the answer to a question it asked. `running` is the task of the focus session
 * running now, if any: “it” and “this” mean that task, and stopping means ending its session.
 */
export function answer(prompt: string, tasks: Task[], sessions: FocusSession[], pending: Question | null, choice?: string, running: Task | null = null): Reply {
  if (pending && choice) {
    if (pending.slot === "day") return moveOrAsk(tasks.find((task) => task.id === pending.taskId) ?? null, choice, tasks);
    const task = tasks.find((item) => item.id === choice) ?? null;
    if (pending.intent === "complete" && task) return { lines: ["Here's the change. It waits for you to apply it."], proposals: [proposal("complete", task, undefined, running)], readOnly: false };
    return moveOrAsk(task, pending.date ?? null, tasks);
  }

  const lower = prompt.toLowerCase();
  const open = tasks.filter((task) => !task.done && !task.hasSteps);

  // Ending the session that's running; checked first, so “stop … now” isn't read as “what now”.
  const aboutTimer = /\b(session|timer|track|tracking|focus)\b/.test(lower);
  if ((/\b(stop|end|cancel|quit)\b/.test(lower) || (/\bfinish(ed)?\b/.test(lower) && aboutTimer)) && !/\b(move|plan)\b/.test(lower)) {
    if (!running) return { lines: ["No focus session is running right now, so there's nothing to stop."], readOnly: true };
    return {
      lines: ["Here's the change. The time you've focused so far is kept. It waits for you to apply it."],
      proposals: [proposal("stop", running)],
      readOnly: false,
    };
  }
  if (/\bpause\b/.test(lower) && running) return { lines: [`You can pause “${running.title}” with the pause button in the bar at the top, or in Track.`], readOnly: true };

  if (/\b(move|plan|reschedule|put|push)\b/.test(lower)) return moveOrAsk(findTask(prompt, tasks), findDay(prompt), tasks);

  if (/\b(done|finish|finished|complete|completed|check off|tick)\b/.test(lower)) {
    // “I finished it”: with a session running, “it” is that task.
    const task = findTask(prompt, tasks) ?? running;
    if (!task)
      return {
        lines: ["Which task is done?"],
        question: { text: "Which task?", slot: "task", intent: "complete", choices: taskChoices(open.filter((item) => item.plannedDate === TODAY).concat(open)) },
        readOnly: true,
      };
    const ends = running?.id === task.id ? " Its focus session ends too, and the time so far is kept." : "";
    return { lines: [`Here's the change.${ends} It waits for you to apply it.`], proposals: [proposal("complete", task, undefined, running)], readOnly: false };
  }

  if (/\b(due|deadline|deadlines)\b/.test(lower)) {
    const due = tasks
      .filter((task) => !task.done && task.deadline && task.deadline <= WEEK_END)
      .sort((a, b) => a.deadline!.localeCompare(b.deadline!));
    if (!due.length) return { lines: ["Nothing open is due this week."], readOnly: true };
    return {
      lines: [`${due.length} open ${due.length === 1 ? "task is" : "tasks are"} due by Sunday:`],
      list: due.map((task) => `${task.title} · ${task.deadline! < TODAY ? `was due ${dayName(task.deadline!)}` : task.deadline === TODAY ? "due today" : `due ${dayName(task.deadline!)}`}`),
      readOnly: true,
    };
  }

  if (/\b(next|start|now|what should)\b/.test(lower)) {
    const today = open.filter((task) => task.plannedDate === TODAY);
    const pick = today[0] ?? open[0];
    if (!pick) return { lines: ["Everything planned is done. A good time for a break."], readOnly: true };
    const reason = pick.deadline === TODAY ? " It's due today." : today.length ? " It's first in today's order." : "";
    return {
      lines: [`I'd start with “${pick.title}”, about ${estimateOf(pick)} min.${reason}`],
      proposals: [proposal("start", pick)],
      readOnly: false,
    };
  }

  if (/\b(focus|focused|time|hours|minutes|how much)\b/.test(lower)) {
    const week = sessions.filter((session) => session.date >= WEEK_START && session.date <= TODAY);
    const total = week.reduce((sum, session) => sum + session.seconds, 0);
    const today = week.filter((session) => session.date === TODAY).reduce((sum, session) => sum + session.seconds, 0);
    return { lines: [`You've focused ${duration(total)} this week, ${duration(today)} of it today, over ${week.length} ${week.length === 1 ? "session" : "sessions"}.`], readOnly: true };
  }

  return {
    lines: ["I can answer questions about your plan, deadlines and focus time, and suggest changes for you to apply. Try one of the examples."],
    readOnly: true,
  };
}

/** A conversation kept in the chat list. `created` is a date (YYYY-MM-DD). */
export type Chat = { id: string; title?: string; created: string; turns: Turn[] };

/** A chat's name: the one you gave it, else its first question. */
export function chatTitle(chat: Chat) {
  if (chat.title?.trim()) return chat.title.trim();
  const first = chat.turns[0]?.question ?? "New chat";
  return first.length > 48 ? `${first.slice(0, 47).trimEnd()}…` : first;
}

const daysBefore = (date: string) => Math.round((Date.parse(TODAY) - Date.parse(date)) / 86_400_000);
const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** The live app's groups: Today, Previous 7 days, Previous 30 days, then by month. */
export function chatGroup(chat: Chat) {
  const days = daysBefore(chat.created);
  if (days < 1) return "Today";
  if (days <= 7) return "Previous 7 days";
  if (days <= 30) return "Previous 30 days";
  return month.format(new Date(`${chat.created}T00:00:00Z`));
}

/** Chats whose title, questions or answers contain the words, each with a short snippet around the match. */
export function searchChats(chats: Chat[], query: string) {
  const needle = query.trim().toLowerCase();
  return chats.flatMap((chat) => {
    const title = chatTitle(chat);
    const texts = [title, ...chat.turns.flatMap((turn) => [turn.question, ...(turn.reply?.lines ?? []), ...(turn.reply?.list ?? [])])];
    const hit = texts.find((text) => text.toLowerCase().includes(needle));
    if (hit === undefined) return [];
    const at = hit.toLowerCase().indexOf(needle);
    const start = Math.max(0, at - 24);
    const end = at + needle.length + 40;
    const snippet = `${start > 0 ? "…" : ""}${hit.slice(start, end)}${end < hit.length ? "…" : ""}`;
    return [{ chat, snippet: hit === title ? null : snippet }];
  });
}

/** Earlier chats for the sample week. */
export const SAMPLE_CHATS: Chat[] = [
  {
    id: "c-today",
    created: TODAY,
    turns: [
      {
        id: "h1",
        question: "What's due before the weekend?",
        reply: {
          lines: ["3 open tasks are due by Saturday:"],
          list: ["Problem set 6, questions 1 to 4 · due today", "Draft the essay outline · due Friday", "Lab report figures · due Saturday"],
          readOnly: true,
          model: "qwen3:8b",
        },
      },
    ],
  },
  {
    id: "c-spanish",
    title: "Spanish quiz week",
    created: addDays(TODAY, -2),
    turns: [
      {
        id: "h2",
        question: "Move the Spanish quiz study to Friday",
        reply: {
          lines: ["Here's the change. It waits for you to apply it."],
          proposals: [{ id: "hp2", kind: "move", taskId: "w4", summary: "Plan “Study for the Spanish quiz” for Friday", date: "2026-12-11", state: "applied", past: "Applied on Tuesday." }],
          readOnly: false,
          model: "qwen3:8b",
        },
      },
      {
        id: "h3",
        question: "How much did I focus this week?",
        reply: { lines: ["You've focused 2 h 10 min this week, 45 min of it today, over 4 sessions."], readOnly: true, model: "qwen3:8b" },
      },
    ],
  },
  {
    id: "c-november",
    created: addDays(TODAY, -19),
    turns: [
      {
        id: "h4",
        question: "What should I do next?",
        reply: {
          lines: ["I'd start with “Reading response 2”, about 25 min. It's due today."],
          proposals: [{ id: "hp4", kind: "start", taskId: "past-reading-2", summary: "Start a 25 min focus session for “Reading response 2”", state: "dismissed", past: "Dismissed. Nothing was changed." }],
          readOnly: false,
          model: "qwen3:4b",
        },
      },
    ],
  },
];
