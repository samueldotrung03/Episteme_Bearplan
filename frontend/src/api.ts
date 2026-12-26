// Typed client for the local BearPlans service. Paths are same-origin.

export const TITLE_MAX_LENGTH = 200;
export const NOTES_MAX_LENGTH = 2000;
export const NAME_MAX_LENGTH = 100;
export const ESTIMATE_MIN_MINUTES = 1;
export const ESTIMATE_MAX_MINUTES = 10080;

/** The view a project's page opens in. */
export type ProjectView = "tree" | "planner" | "mindmap";

export interface Project {
  id: string;
  name: string;
  is_default: boolean;
  /** When the whole project was marked finished; null while it is open. */
  completed_at: string | null;
  /** The service always sends it; treat a missing value as "tree". */
  starting_view?: ProjectView;
  created_at: string;
  updated_at: string;
  revision: number;
}

export interface Task {
  id: string;
  project_id: string;
  parent_id: string | null;
  title: string;
  notes: string;
  deadline: string | null;
  estimate_minutes: number | null;
  /** Derived for a task with subtasks: true only when every subtask is complete. */
  completed: boolean;
  completed_at: string | null;
  subtask_count: number;
  completed_subtask_count: number;
  created_at: string;
  updated_at: string;
  revision: number;
}

/** Fields a task edit may change. Omit one to leave it alone; null clears it. */
export interface TaskEdit {
  title?: string;
  notes?: string | null;
  deadline?: string | null;
  estimate_minutes?: number | null;
}

export interface NewTask extends TaskEdit {
  title: string;
  project_id?: string;
  parent_id?: string;
}

export class ApiError extends Error {
  readonly field?: string;
  readonly status?: number;
  readonly code?: string;
  /** Present on a profile `revision_conflict`, so a retry can save without another read. */
  readonly revision?: number;
  /** The saved profile returned with a `revision_conflict`, when the body included one. */
  readonly profile?: Profile;

  constructor(
    message: string,
    field?: string,
    status?: number,
    code?: string,
    details?: { revision?: number; profile?: Profile },
  ) {
    super(message);
    this.field = field;
    this.status = status;
    this.code = code;
    this.revision = details?.revision;
    this.profile = details?.profile;
  }
}

export interface AssistantStatus {
  available: boolean; read_only: boolean; prompt_version: string;
  models: { name: string; digest: string; details: Record<string, unknown> }[];
}
export interface AssistantSource { tool: string; arguments: Record<string, unknown>; data: Record<string, unknown> }
/** A change the model prepared. Nothing is saved until the user applies it. */
export interface AssistantProposal {
  kind: string; arguments: Record<string, unknown>; summary: string; undoable: boolean;
  expected: { tasks: Record<string, number>; session_id: string | null; session_revision: number | null; preview_token?: string | null;
    /** Revision of the one planned day a move was reviewed against. */
    placements?: Record<string, number>;
    /** Revision of the one Inbox item a card was reviewed against. */
    items?: Record<string, number>;
    /** Revision of the one project a card was reviewed against. */
    projects?: Record<string, number> };
  preview: Record<string, unknown>;
  /** The other thing the words could mean. The person picks one, and only that one is sent. */
  alternative?: AssistantProposal;
}
/** The gate's questions when a change request lacks details; pending is returned on the next turn. */
export interface AssistantClarification {
  questions: string[]; choices: Record<string, { value: string; label: string }[]> | null; pending: Record<string, unknown>;
}
export interface AssistantReply {
  answer: string; sources: AssistantSource[]; proposals?: AssistantProposal[]; model: string; elapsed_seconds: number; read_only: boolean; rounds: number;
  kind?: "answer" | "proposal" | "clarify" | "blocked" | "unsupported" | "stopped";
  clarification?: AssistantClarification | null;
  route?: { intent: string; agents: string[] };
  /** IDs of the tasks this chat is now about, sent back so "it" can name one. */
  recent?: string[];
  /** The Inbox items this reply showed, sent back so "it" or "2" can name one. */
  focus?: AssistantFocus | null;
  /** The reply starts a quiz of the due Study cards. */
  quiz?: boolean;
  /** Ordinary messages the user can send with one press. */
  suggestions?: AssistantSuggestion[];
  /** The request behind this reply's card, sent back while that card is open so it can be corrected. */
  draft?: Record<string, unknown> | null;
  /** This reply takes the place of the earlier card that was still open. */
  replaces?: boolean;
  /** Set when the reply belongs to a goal, such as planning the week. */
  goal?: AssistantGoal | null;
  /** The plan a goal prepared. Nothing is saved until the user applies it. */
  card?: AssistantGoalCard | null;
  /** Answers to a goal's question. */
  choices?: AssistantGoalChoice[];
}
export interface AssistantGoal { run: string; kind: "plan_week" | "catch_up" | "break_down"; /** What the reply asks for, when it is a question. */ asks?: "project" | "days"; /** The answer's exact first sentence, "Ready to review: …", when the reply has a plan. */ ready?: string }
export interface AssistantGoalChoice { label: string; goal_answer: string }
export interface AssistantGoalRow {
  /** The row's place in the saved card; Apply sends these. */
  index: number;
  summary: string; title?: string; minutes?: number; day: string; project_name?: string | null;
  /** The Assistant wrote this title. */
  suggested: boolean;
  no_estimate: boolean; /** Planned after its deadline. */ late: boolean; /** The deadline has already passed. */ overdue?: boolean; moved_from: string | null;
}
export interface AssistantGoalCard {
  id: string; kind: "goal_card"; title: string; rows: AssistantGoalRow[]; undoable: boolean;
  notes: { late?: string[]; /** Ready sentences about days or projects past their weekly budget. */ over_budget?: string[]; did_not_fit?: string[]; left?: string[]; /** Tasks cut off by the row limit. */ more?: string[]; /** New tasks also go to Google. */ google?: boolean; undo?: string | null };
}
export interface AssistantSuggestion { label: string; prompt: string }
/** One row of a `change_list` proposal (arguments.changes). */
export interface AssistantListedChange { kind: string; arguments: Record<string, unknown>; expected: AssistantProposal["expected"]; summary: string }
/** An earlier question and reply of this chat. */
export interface AssistantExchange { question: string; answer: string }
export interface AssistantFocus { area: string; ids: string[] }
export interface AssistantTurn { pending?: Record<string, unknown> | null; choice?: { slot: string; value: string } | null; recent?: string[];
  focus?: AssistantFocus | null; /** The task picked on Track, which only the page knows. */ tracking?: string | null;
  history?: AssistantExchange[]; draft?: Record<string, unknown> | null;
  /** The answer to a goal's question (a typed one has no `answer`; the prompt holds it), or the plan that is still open. */
  goal?: { run: string; answer?: string } | { card: string } | null }
export interface AssistantActionResult { operation_id: string; kind: string; summary: string; applied_at: string; undoable: boolean; replayed: boolean; task?: { id: string; title?: string }; focus?: AssistantFocus;
  /** What a `change_list` saved, in order. */
  changes?: { kind: string; summary: string; task?: { id: string; title?: string } }[];
  /** The project a project card saved, and how many tasks that ticked or unticked. */
  project?: Project; completed_tasks?: number; reopened_tasks?: number }
export interface AssistantUndoResult { operation_id: string; action_operation_id: string; undone_at: string; summary: string; replayed: boolean;
  /** After undoing a project card; null once a created project is removed. */
  project?: Project | null }
export function applyAssistantAction(proposal: AssistantProposal, operationId: string): Promise<AssistantActionResult> {
  return request<AssistantActionResult>("/api/assistant/actions/apply", json("POST", { proposal, operation_id: operationId }));
}
/** Saves the kept rows of a goal card together. A retry must send the same rows and operation ID. */
export function applyAssistantCard(cardId: string, rows: number[], operationId: string): Promise<AssistantActionResult> {
  return request<AssistantActionResult>(`/api/assistant/cards/${encodeURIComponent(cardId)}/apply`, json("POST", { rows, operation_id: operationId }));
}
export function undoAssistantAction(operationId: string, undoOperationId: string): Promise<AssistantUndoResult> {
  return request<AssistantUndoResult>(`/api/assistant/actions/${encodeURIComponent(operationId)}/undo`, json("POST", { undo_operation_id: undoOperationId }));
}
export function getAssistantStatus(signal?: AbortSignal): Promise<AssistantStatus> {
  return request<AssistantStatus>("/api/assistant/status", { signal });
}
export function askAssistant(model: string, prompt: string, context: { project_id: string | null; date: string | null }, signal?: AbortSignal, turn: AssistantTurn = {}): Promise<AssistantReply> {
  const body = { model, prompt, context, ...(turn.pending ? { pending: turn.pending } : {}), ...(turn.choice ? { choice: turn.choice } : {}),
    ...(turn.recent ? { recent: turn.recent } : {}), ...(turn.focus ? { focus: turn.focus } : {}), ...(turn.tracking ? { tracking: turn.tracking } : {}),
    ...(turn.history?.length ? { history: turn.history } : {}), ...(turn.draft ? { draft: turn.draft } : {}), ...(turn.goal ? { goal: turn.goal } : {}) };
  return request<AssistantReply>("/api/assistant/chat", { ...json("POST", body), signal });
}

export interface StatisticsState {
  today: string;
  timezone: string;
  completion: { completed: number; total: number; percent: number };
  active_microseconds: number;
  session_count: number;
  days: { date: string; active_microseconds: number; completed: number }[];
  projects: { project_id: string; name: string; completion: StatisticsState["completion"]; active_microseconds: number }[];
  tasks: { task_id: string; project_id: string; title: string; parent_title: string | null; current_leaf: boolean; completed: boolean | null;
    estimate_minutes: number | null; active_microseconds: number; session_count: number; missed_count?: number }[];
  missed?: number;
  weeks?: { week_start: string; week_end: string; completed: number; total: number; missed: number }[];
}

export function getStatistics(signal?: AbortSignal, query?: { start?: string; end?: string; projectIds?: string[] }): Promise<StatisticsState> {
  const params = new URLSearchParams();
  if (query?.start) params.set("start", query.start);
  if (query?.end) params.set("end", query.end);
  for (const id of query?.projectIds ?? []) params.append("project_id", id);
  const search = params.toString();
  return request<StatisticsState>(`/api/statistics${search ? `?${search}` : ""}`, { signal });
}

export interface IntervalEdit { id: string; active_microseconds: number }
export interface CorrectionDraft { expected_revision: number; reason: string; intervals: IntervalEdit[] }
export interface SavedSession {
  id: string; task_title: string; project_name: string; parent_title: string | null; finished_at: string;
  duration_minutes: number; active_microseconds: number; outcome: string; revision: number;
  blocked_reason: string | null; coin_contribution: number | null;
  intervals: (IntervalEdit & { started_at: string; ended_at: string | null; maximum_microseconds: number })[];
  history: { operation_id: string; reason: string; created_at: string; before: IntervalEdit[]; after: IntervalEdit[] }[];
}
export interface CorrectionPreview {
  session_id: string; preview_token: string; before_microseconds: number; after_microseconds: number;
  coin_delta: number; balance_before: number; balance_after: number; coin_contribution_after: number | null;
  tree_before: string | null; tree_after: string | null; timezone: string;
  days: { date: string; before_microseconds: number; after_microseconds: number;
    day_total_before_microseconds: number; day_total_after_microseconds: number; qualified_before: boolean; qualified_after: boolean }[];
}
export interface PendingCorrection { session_id: string; draft: CorrectionDraft; preview_token: string; operation_id: string }
export interface CorrectionResult { operation_id: string; session_id: string; revision: number; active_microseconds: number;
  coin_delta: number; balance_at_save: number; tree_outcome: string | null }
export async function getSavedSessions(signal?: AbortSignal): Promise<SavedSession[]> {
  return (await request<{ sessions: SavedSession[] }>("/api/sessions", { signal })).sessions;
}
export function previewCorrection(id: string, draft: CorrectionDraft): Promise<CorrectionPreview> {
  return request<CorrectionPreview>(`/api/sessions/${encodeURIComponent(id)}/correction/preview`, json("POST", draft));
}
export function applyCorrection(pending: PendingCorrection): Promise<CorrectionResult> {
  return request<CorrectionResult>(`/api/sessions/${encodeURIComponent(pending.session_id)}/correction`, json("POST", {
    ...pending.draft, preview_token: pending.preview_token, operation_id: pending.operation_id,
  }));
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError("Cannot reach the BearPlans service. Is it still running?");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as { error?: {
      message?: unknown; field?: unknown; code?: unknown; revision?: unknown; profile?: unknown;
    } } | null)?.error;
    const message = typeof error?.message === "string" ? error.message : `The service returned an error (${response.status}).`;
    const revision = typeof error?.revision === "number" && Number.isInteger(error.revision) ? error.revision : undefined;
    const profile = conflictProfile(error?.profile);
    const details = revision !== undefined || profile ? { revision, profile } : undefined;
    throw new ApiError(message, typeof error?.field === "string" ? error.field : undefined,
      response.status, typeof error?.code === "string" ? error.code : undefined, details);
  }
  return body as T;
}

/** A conflict profile is usable only when it has the revision and name the form already understands. */
function conflictProfile(value: unknown): Profile | undefined {
  if (!value || typeof value !== "object") return undefined;
  const profile = value as Partial<Profile>;
  if (typeof profile.revision !== "number" || !Number.isInteger(profile.revision)) return undefined;
  if (typeof profile.full_name !== "string") return undefined;
  return profile as Profile;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export async function listProjects(signal?: AbortSignal): Promise<Project[]> {
  return (await request<{ projects: Project[] }>("/api/projects", { signal })).projects;
}

/** Saves tasks without a project here from now on; returns every project, since the old default changes too. */
export async function makeDefaultProject(id: string): Promise<Project[]> {
  return (await request<{ projects: Project[] }>(`/api/projects/${encodeURIComponent(id)}/make-default`, json("POST", {}))).projects;
}

/** An open task that finishing its project would mark done. */
export interface OpenTask { id: string; title: string; parent_title: string | null }
/** The unfinished countdown that finishing a project stops and saves. */
export interface StoppedCountdown { task_id: string; task_title: string }
export interface FinishPreview { project: Project; open_tasks: OpenTask[]; countdown: StoppedCountdown | null; completed: number; total: number; /** Ideas that are not tasks yet. The project cannot be finished while it has any. */ open_ideas: number; preview_token: string }

export function finishPreview(id: string): Promise<FinishPreview> {
  return request<FinishPreview>(`/api/projects/${encodeURIComponent(id)}/finish-preview`);
}

/** Marks the project's open tasks done and finishes it. A 409 `project_conflict` means it changed since the preview, or still has ideas. */
export function finishProject(id: string, previewToken: string): Promise<{ project: Project; completed_tasks: number }> {
  return request(`/api/projects/${encodeURIComponent(id)}/finish`, json("POST", { preview_token: previewToken }));
}

/** Reopens the project and exactly the tasks that finishing it marked done. */
export function reopenProject(id: string): Promise<{ project: Project; reopened_tasks: number }> {
  return request(`/api/projects/${encodeURIComponent(id)}/reopen`, json("POST", {}));
}

export interface TaskList {
  tasks: Task[];
  progress: { completed: number; total: number };
}

export async function listTasks(projectId?: string, signal?: AbortSignal): Promise<TaskList> {
  const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  return request<TaskList>(`/api/tasks${query}`, { signal });
}

export function createTask(task: NewTask): Promise<Task> {
  return request<Task>("/api/tasks", json("POST", task));
}

export interface TaskCapture extends NewTask { operation_id: string; planned_date: string | null }
export interface TaskCaptureResult { task: Task; placement: Placement | null }

/** An unparseable success is uncertain: the service may already have committed. */
export async function captureTask(capture: TaskCapture): Promise<TaskCaptureResult> {
  const result = await request<TaskCaptureResult>("/api/task-captures", json("POST", capture));
  if (!result || typeof result !== "object" || !result.task || typeof result.task.id !== "string"
      || !(result.placement === null || (typeof result.placement === "object" && typeof result.placement.id === "string"))) {
    throw new ApiError("Could not confirm the saved task. Retry the same request.");
  }
  return result;
}

export function updateTask(id: string, edit: TaskEdit): Promise<Task> {
  return request<Task>(`/api/tasks/${encodeURIComponent(id)}`, json("PATCH", edit));
}

export function setTaskCompletion(id: string, complete: boolean): Promise<Task> {
  return request<Task>(`/api/tasks/${encodeURIComponent(id)}/completion`, json("PUT", { complete }));
}

/** Moves a task and its subtasks under another task, or to the top level with null. Undo by moving back to `previous_parent_id`. */
export function moveTask(id: string, parentId: string | null): Promise<{ task: Task; previous_parent_id: string | null }> {
  return request(`/api/tasks/${encodeURIComponent(id)}/move`, json("POST", { parent_id: parentId }));
}

/** What removing a task would change elsewhere. `idea_titles` holds at most three. */
export interface RemovalInfo {
  ideas_under: number;
  idea_titles: string[];
}
export function getRemovalInfo(id: string, signal?: AbortSignal): Promise<RemovalInfo> {
  return request<RemovalInfo>(`/api/tasks/${encodeURIComponent(id)}/removal`, { signal });
}

export function removeSubtask(id: string): Promise<Task> {
  return request<Task>(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export interface Placement {
  id: string;
  task_id: string;
  planned_date: string;
  /** Optional local start time "HH:MM"; a timed task gets a Google Calendar event. */
  start_time?: string | null;
  /** Zero-based order within the planned day. Null on closed weeks saved before ordering. */
  position?: number | null;
  created_at: string;
  updated_at: string;
  revision: number;
}

/** One placement in the day order the client last read. */
export interface PlacementOrderEntry {
  id: string;
  revision: number;
}

/** One live completed leaf on GET /api/planning. The same id may appear in more than one week. */
export interface DoneTask {
  id: string;
  title: string;
  project_id: string;
  project_name: string;
  parent_id: string | null;
  parent_title: string | null;
  completed_at: string | null;
  deadline: string | null;
  estimate_minutes: number | null;
  planned_dates: string[];
}

/** A Monday–Sunday planned week, filed under the Monday's month. */
export interface DoneWeek {
  week_start: string;
  week_end: string;
  year: number;
  month: number;
  completed: number;
  tasks: DoneTask[];
}

/** Read-only bCourses badge for one task. `due_changed` is a pending source review. */
export interface SourceMarker {
  source: "bcourses";
  label: string;
  due_changed: boolean;
}

export interface Planning {
  today: string;
  timezone: string;
  week_start: string;
  week_end: string;
  tasks: Task[];
  /** Current open-week placements, including dates outside the displayed week. */
  placements: Placement[];
  closed_week?: ClosedWeek | null;
  closed_weeks?: ClosedWeekSummary[];
  /** Events from followed Google calendars in this week (read-only). */
  calendar_events?: GoogleEvent[];
  /** Unfinished leaf tasks whose latest plan is before today (B1; independent of the displayed week). */
  earlier_unfinished?: EarlierUnfinishedTask[];
  /** Nonempty planned weeks of completed leaves, newest Monday first. Independent of `week`. */
  done_weeks?: DoneWeek[];
  /** Distinct completed leaves that appear in `done_weeks`. Do not sum `done_weeks[].completed`. */
  done_completed?: number;
  /** Completed leaves with no saved planned date. */
  done_unplanned?: DoneTask[];
  /** bCourses badges keyed by task id. `{}` when none remain. */
  source_markers?: Record<string, SourceMarker>;
}

/** GET /api/planning JSON body. Done and badge fields are optional and default to empty. */
export type PlanningResponse = Planning;

export interface EarlierUnfinishedTask {
  id: string;
  title: string;
  project_id: string;
  project_name: string;
  parent_id: string | null;
  parent_title: string | null;
  /** YYYY-MM-DD, the latest saved placement before today. */
  last_planned_date: string;
  deadline: string | null;
  estimate_minutes: number | null;
}

export interface HistoricalTask extends Task {
  project_name: string;
  parent_title: string | null;
}

export interface ClosedWeek {
  snapshot_version: 1;
  week_start: string;
  week_end: string;
  closed_at: string | null;
  timezone: string;
  tasks: HistoricalTask[];
  placements: Placement[];
  completed: number;
  total: number;
}

export interface ClosedWeekSummary {
  week_start: string;
  week_end: string;
  closed_at: string;
  completed: number;
  total: number;
}

export interface ClosePreview { preview_token: string; snapshot: ClosedWeek }
export interface CarryoverCandidate {
  task_id: string;
  snapshot_task: HistoricalTask;
  task: Task | null;
  eligible: boolean;
  reason: string | null;
  existing_planned_date: string | null;
  suggested_date?: string | null;
  start_time?: string | null;
}
export interface CarryoverOptions {
  week_start: string;
  destination_start: string;
  destination_end: string;
  candidates: CarryoverCandidate[];
}
export interface CarryoverSelection { task_id: string; planned_date: string }
export interface CarryoverPreview {
  preview_token: string;
  week_start: string;
  destination_start: string;
  destination_end: string;
  items: (CarryoverSelection & { task: Task; project_name: string; parent_title: string | null; start_time?: string | null })[];
}

const weekPath = (week: string) => `/api/weeks/${encodeURIComponent(week)}`;
export function previewCloseWeek(week: string): Promise<ClosePreview> {
  return request<ClosePreview>(`${weekPath(week)}/close-preview`);
}
export function closeWeek(week: string, previewToken: string): Promise<ClosedWeek> {
  return request<ClosedWeek>(`${weekPath(week)}/close`, json("POST", { preview_token: previewToken }));
}
export function getCarryover(week: string): Promise<CarryoverOptions> {
  return request<CarryoverOptions>(`${weekPath(week)}/carryover`);
}
export function previewCarryover(week: string, selections: CarryoverSelection[]): Promise<CarryoverPreview> {
  return request<CarryoverPreview>(`${weekPath(week)}/carryover-preview`, json("POST", { selections }));
}
export function applyCarryover(week: string, operationId: string, previewToken: string, selections: CarryoverSelection[]): Promise<{ operation_id: string; week_start: string; placements: Placement[] }> {
  return request(`${weekPath(week)}/carryover`, json("POST", { operation_id: operationId, preview_token: previewToken, selections }));
}

export async function getPlanning(week?: string, signal?: AbortSignal): Promise<PlanningResponse> {
  const plan = await request<PlanningResponse>(`/api/planning${week ? `?week=${encodeURIComponent(week)}` : ""}`, { signal });
  return {
    ...plan,
    done_weeks: plan.done_weeks ?? [],
    done_completed: plan.done_completed ?? 0,
    done_unplanned: plan.done_unplanned ?? [],
    source_markers: plan.source_markers ?? {},
  };
}

export function assignTask(taskId: string, plannedDate: string): Promise<Placement> {
  return request<Placement>("/api/placements", json("POST", { task_id: taskId, planned_date: plannedDate }));
}

export function movePlacement(id: string, plannedDate: string): Promise<Placement> {
  return request<Placement>(`/api/placements/${encodeURIComponent(id)}`, json("PATCH", { planned_date: plannedDate }));
}

/** Move within a day, or to a position on another day. Same-day calls send the same list for both orders.
 * The body never includes start_time, so a timed placement keeps the time it already has. */
export function orderPlacement(
  id: string,
  plannedDate: string,
  position: number,
  sourceOrder: PlacementOrderEntry[],
  destinationOrder: PlacementOrderEntry[],
): Promise<Placement> {
  return request<Placement>(`/api/placements/${encodeURIComponent(id)}/order`, json("PUT", {
    planned_date: plannedDate,
    position,
    source_order: sourceOrder,
    destination_order: destinationOrder,
  }));
}

export function setPlacementTime(id: string, startTime: string | null): Promise<Placement> {
  return request<Placement>(`/api/placements/${encodeURIComponent(id)}/time`, json("PUT", { start_time: startTime }));
}

export function removePlacement(id: string): Promise<{ removed: string }> {
  return request<{ removed: string }>(`/api/placements/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export interface TimerRecovery {
  id: string;
  kind: "service_restart" | "sleep" | "clock_change" | "checkpoint_gap";
  reason: string;
  checkpoint_at: string;
  detected_at: string;
  confirmed_active_seconds: number;
  measured_sleep_seconds: number | null;
  resolved_at: string | null;
  resolution: "resume" | "finish" | null;
}

export type TreeSpecies = "pine" | "birch" | "oak" | "cherry";

export interface ShopSpecies {
  id: TreeSpecies;
  name: string;
  price: number;
  owned: boolean;
}

export interface CoinEntry {
  id: string;
  kind: "session_award" | "purchase" | "session_adjustment";
  amount: number;
  session_id: string | null;
  species: TreeSpecies | null;
  created_at: string;
}

export interface ShopState {
  balance: number;
  coins_per_minute: number;
  species: ShopSpecies[];
  recent_entries: CoinEntry[];
}

export function getShop(signal?: AbortSignal): Promise<ShopState> {
  return request<ShopState>("/api/shop", { signal });
}

export interface StreakDay {
  date: string;
  active_microseconds: number;
  qualified: boolean;
}

export interface StreakState {
  today: string;
  timezone: string;
  threshold_microseconds: number;
  current_streak: number;
  streak_through: string | null;
  days: StreakDay[];
}

export function getStreaks(signal?: AbortSignal): Promise<StreakState> {
  return request<StreakState>("/api/streaks", { signal });
}

export interface ChainDay {
  date: string;
  active_microseconds: number;
  reviews: number;
  active: boolean;
  passed: boolean;
}

/** Forgiving daily chain: 25 focus minutes or one Study review, two free passes each Monday-Sunday week. */
export interface ChainState {
  today: string;
  timezone: string;
  focus_goal_microseconds: number;
  free_passes_per_week: number;
  chain_days: number;
  chain_through: string | null;
  passes_left_this_week: number;
  today_active: boolean;
  active_days_total: number;
  days: ChainDay[];
}

export function getChain(signal?: AbortSignal): Promise<ChainState> {
  return request<ChainState>("/api/chain", { signal });
}

export function purchaseSpecies(species: TreeSpecies, expectedPrice: number, operationId: string): Promise<{ operation_id: string; species: TreeSpecies; price: number; balance: number }> {
  return request("/api/shop/purchases", json("POST", { species, expected_price: expectedPrice, operation_id: operationId }));
}

export interface TreeProgress {
  id: string;
  species: TreeSpecies;
  stage: "seedling" | "sapling" | "mature";
  progress: number;
  outcome: "mature" | "unfinished" | null;
}

export interface ForestTree extends TreeProgress {
  session_id: string;
  task_title: string;
  project_name: string;
  parent_title: string | null;
  started_at: string;
  finished_at: string;
  duration_minutes: number;
  active_seconds: number;
}

export async function getForest(signal?: AbortSignal): Promise<ForestTree[]> {
  return (await request<{ trees: ForestTree[] }>("/api/forest", { signal })).trees;
}

export interface TimerSession {
  id: string;
  start_operation_id: string;
  task_id: string;
  task_title: string;
  project_id: string;
  project_name: string;
  parent_title: string | null;
  state: "running" | "paused" | "needs_review" | "finished";
  duration_minutes: number;
  requested_seconds: number;
  active_seconds: number;
  remaining_seconds: number;
  started_at: string;
  checkpoint_at: string;
  deadline_at: string | null;
  finished_at: string | null;
  outcome: "completed" | "finished_early" | "interrupted" | null;
  review_reason: string | null;
  recovery?: TimerRecovery | null;
  tree: TreeProgress | null;
  coin_award: number | null;
  revision: number;
}

export interface TimerState {
  server_now: string;
  active_session: TimerSession | null;
  last_session: TimerSession | null;
}

export interface TimerControl {
  operation_id: string;
  expected_revision: number;
  discard_uncertain?: boolean;
}

export function getTimer(signal?: AbortSignal): Promise<TimerState> {
  return request<TimerState>("/api/timer", { signal });
}

export function startTimer(operationId: string, taskId: string, durationMinutes: number, species: TreeSpecies = "pine"): Promise<TimerState> {
  // Pine is also the service default. Omitting it keeps tracking available when
  // the browser has updated but the local service has not restarted yet.
  return request<TimerState>("/api/timer/start", json("POST", { operation_id: operationId, task_id: taskId, duration_minutes: durationMinutes,
    ...(species === "pine" ? {} : { species }) }));
}

export function controlTimer(id: string, action: "pause" | "resume" | "finish", control: TimerControl): Promise<TimerState> {
  return request<TimerState>(`/api/timer/${encodeURIComponent(id)}/${action}`, json("POST", control));
}

export function recoverTimer(id: string, resolution: "resume" | "finish", control: TimerControl): Promise<TimerState> {
  return request<TimerState>(`/api/timer/${encodeURIComponent(id)}/recover`, json("POST", { ...control, resolution, discard_uncertain: true }));
}

export interface BCoursesCourse {
  course_id: string;
  name: string;
  course_code: string;
  term: string;
  followed: boolean;
  in_source: boolean;
  project_id: string | null;
}

export interface BCoursesAssignment {
  assignment_id: string;
  course_id: string;
  course_name: string;
  title: string;
  /** UTC instant from bCourses, or null when no due date is published. */
  due_at: string | null;
  /** The due date's day in BearPlans' calendar (what a task deadline gets). */
  due_date: string | null;
  html_url: string;
  points_possible: number | null;
  in_source: boolean;
  status: "new" | "added" | "dismissed";
  task_id: string | null;
  due_changed: boolean;
  accepted_due_date: string | null;
}

interface ProviderSyncEvidence {
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

type GoogleSetup = "missing" | "unusable" | "configured";

interface CredentialStatus {
  set: boolean;
  saved_at: string | null;
  checked_at: string | null;
  check_ok: boolean | null;
  check_message: string | null;
}

export interface ConnectionsState {
  folder: string;
  bcourses: CredentialStatus;
  google: CredentialStatus & { setup: GoogleSetup; connected: boolean; revoked: boolean | null };
}

export function getConnections(signal?: AbortSignal): Promise<ConnectionsState> {
  return request("/api/connections", { signal });
}

export function saveBCoursesToken(token: string): Promise<ConnectionsState> {
  return request("/api/connections/bcourses", json("PUT", { token }));
}

export function checkBCoursesToken(): Promise<ConnectionsState> {
  return request("/api/connections/bcourses/check", { method: "POST" });
}

export function removeBCoursesToken(): Promise<ConnectionsState> {
  return request("/api/connections/bcourses", { method: "DELETE" });
}

export function saveGoogleClient(clientFile: string): Promise<ConnectionsState> {
  return request("/api/connections/google", json("PUT", { client_file: clientFile }));
}

export interface MailboxState {
  mailbox: Mailbox; connected: boolean; address: string | null; needs_sign_in: boolean;
  sign_in_attempt_id: string | null; sign_in_error: string | null; last_success_at: string | null; error: string | null;
}
export interface MailState { setup: "missing" | "unusable" | "configured"; checking: boolean; mailboxes: MailboxState[] }

export function getMail(signal?: AbortSignal): Promise<MailState> {
  return request("/api/mail/state", { signal, cache: "no-store" });
}
export function saveMailClient(clientFile: string): Promise<MailState> {
  return request("/api/mail/client", json("PUT", { client_file: clientFile }));
}
export function checkMail(): Promise<MailState> {
  return request("/api/mail/check", { method: "POST" });
}
export function connectMail(mailbox: Mailbox): Promise<{ url: string; attempt_id: string }> {
  return request(`/api/mail/${mailbox}/connect`, { method: "POST" });
}
export function cancelMailSignIn(mailbox: Mailbox, attemptId: string): Promise<MailState> {
  return request(`/api/mail/${mailbox}/cancel`, json("POST", { attempt_id: attemptId }));
}
export function disconnectMail(mailbox: Mailbox, deleteSuggestions: boolean): Promise<MailState & { revoked: boolean | null }> {
  return request(`/api/mail/${mailbox}/disconnect`, json("POST", { delete_suggestions: deleteSuggestions }));
}

export interface BCoursesState {
  configured: boolean;
  sync: ProviderSyncEvidence;
  courses: BCoursesCourse[];
  assignments: BCoursesAssignment[];
}

export function getBCourses(signal?: AbortSignal): Promise<BCoursesState> {
  return request("/api/bcourses", { signal });
}
export function refreshBCourses(): Promise<BCoursesState> {
  return request("/api/bcourses/refresh", { method: "POST" });
}
export function followBCourses(courseIds: string[]): Promise<BCoursesState> {
  return request("/api/bcourses/courses", json("PUT", { course_ids: courseIds }));
}
export function addBCoursesAssignment(id: string): Promise<{ assignment: BCoursesAssignment; task: Task; project_created: boolean }> {
  return request(`/api/bcourses/assignments/${encodeURIComponent(id)}/add`, { method: "POST" });
}
export function dismissBCoursesAssignment(id: string, dismissed: boolean): Promise<BCoursesAssignment> {
  return request(`/api/bcourses/assignments/${encodeURIComponent(id)}/dismissed`, json("PUT", { dismissed }));
}
export function resolveBCoursesDueDate(id: string, useNew: boolean): Promise<BCoursesAssignment> {
  return request(`/api/bcourses/assignments/${encodeURIComponent(id)}/due-date`, json("POST", { use_new: useNew }));
}

interface GoogleSyncStatus extends ProviderSyncEvidence {
  paused_at: string | null;
  syncing: boolean;
  account_status: "unverified" | "verified" | "different_account" | "unowned_links";
  account_review_key: string | null;
  other_account: boolean;
  pending_create_unverified?: boolean;
  pending_create?: { kind: "task_list" | "task" | "calendar" | "event"; review_key: string; context: string } | null;
  synced_lists: number;
  synced_tasks: number;
  synced_events: number;
}

export interface GoogleState {
  setup: GoogleSetup;
  activity: "idle" | "syncing" | "refreshing_calendars";
  connection_changing: boolean;
  pausing: boolean;
  configured: boolean;
  /** A matching grant is saved locally. This does not establish live access. */
  connected: boolean;
  sign_in_pending: boolean;
  sign_in_attempt_id: string | null;
  sign_in_error: string | null;
  missing_permissions: string[];
  tasks: GoogleSyncStatus;
  status: "not_set_up" | "signed_out" | "signing_in" | "needs_attention" | "pausing" | "paused" | "syncing" | "not_synced" | "working";
  /** Only meaningful on a response to Disconnect. */
  revoked: boolean | null;
}

export function getGoogle(signal?: AbortSignal): Promise<GoogleState> {
  return request("/api/google", { signal });
}
export function connectGoogle(): Promise<{ url: string; attempt_id: string }> {
  return request("/api/google/connect", { method: "POST" });
}
export function cancelGoogleSignIn(attemptId: string): Promise<{ cancelled: boolean }> {
  return request("/api/google/cancel-sign-in", json("POST", { attempt_id: attemptId }));
}

export function disconnectGoogle(): Promise<GoogleState> {
  return request("/api/google/disconnect", { method: "POST" });
}
export function useGoogleAccount(reviewKey: string): Promise<GoogleState> {
  return request("/api/google/use-this-account", json("POST", { review_key: reviewKey }));
}
export function verifyGoogleCreate(): Promise<GoogleState> {
  return request("/api/google/verify-pending-create", { method: "POST" });
}
export function resolveGoogleCreate(reviewKey: string): Promise<GoogleState> {
  return request("/api/google/resolve-uncertain-create", json("POST", { review_key: reviewKey, accept_possible_duplicate: true }));
}
export function setGoogleSyncPaused(paused: boolean): Promise<GoogleState> {
  return request(paused ? "/api/google/pause" : "/api/google/resume", { method: "POST" });
}
export function syncGoogleTasks(): Promise<GoogleState> {
  return request("/api/google/tasks/sync", { method: "POST" });
}

export interface GoogleCalendar {
  account_key: string;
  calendar_id: string;
  summary: string;
  color: string;
  is_primary: boolean;
  followed: boolean;
}

export interface GoogleEvent {
  account_key: string;
  calendar_id: string;
  calendar_summary: string;
  color: string;
  event_id: string;
  summary: string;
  location: string;
  html_link: string;
  all_day: boolean;
  start_at: string | null;
  end_at: string | null;
  first_day: string;
  last_day: string;
  /** The BearPlans task made from this event, if any. */
  task_id: string | null;
}

export function getGoogleCalendars(signal?: AbortSignal): Promise<GoogleCalendar[]> {
  return request("/api/google/calendars", { signal });
}
export function refreshGoogleCalendars(options?: { automatic: true; signal: AbortSignal }): Promise<GoogleCalendar[]> {
  const path = options ? "/api/google/calendars/refresh?automatic=true" : "/api/google/calendars/refresh";
  return request(path, { method: "POST", signal: options?.signal });
}
export function followGoogleCalendars(accountKey: string, calendarIds: string[]): Promise<GoogleCalendar[]> {
  return request("/api/google/calendars", json("PUT", { account_key: accountKey, calendar_ids: calendarIds }));
}
export function getGoogleEvents(start: string, end: string, signal?: AbortSignal): Promise<GoogleEvent[]> {
  return request(`/api/google/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`, { signal });
}
export function addGoogleEvent(accountKey: string, calendarId: string, eventId: string): Promise<{ event: GoogleEvent; task: Task; planned: boolean }> {
  return request("/api/google/events/add", json("POST", { account_key: accountKey, calendar_id: calendarId, event_id: eventId }));
}
export function getGoogleChanges(signal?: AbortSignal): Promise<{ version: number }> {
  return request("/api/google/changes", { signal });
}

export const RESUME_TEXT_MAX_LENGTH = 50_000;
export const ANSWER_QUESTION_MAX_LENGTH = 1_000;
export const ANSWER_TEXT_MAX_LENGTH = 10_000;

export interface EducationEntry {
  school: string;
  degree: string;
  major: string;
  gpa: string;
  start_date: string;
  end_date: string;
}

export interface ExperienceEntry {
  company: string;
  title: string;
  location: string;
  start_date: string;
  end_date: string;
  summary: string;
}

/** Job-application profile. Empty string means not set. `revision` is server-owned. */
export interface Profile {
  revision: number;
  full_name: string;
  preferred_name: string;
  first_name: string;
  last_name: string;
  pronouns: string;
  email: string;
  phone: string;
  address_line: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  linkedin_url: string;
  github_url: string;
  portfolio_url: string;
  other_urls: string[];
  work_authorization: string;
  requires_sponsorship: boolean | null;
  willing_to_relocate: boolean | null;
  earliest_start_date: string;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: string[];
  resume_text: string;
  updated_at: string | null;
}

/** Body for PUT /api/profile. `updated_at` stays server-owned. */
export type ProfileSave = Omit<Profile, "updated_at">;

export interface SavedAnswer {
  id: string;
  question: string;
  answer: string;
  created_at: string;
  updated_at: string;
}

export interface ExtensionPairingStatus {
  paired: boolean;
  token_hint: string | null;
  paired_at: string | null;
}

/** Returned only by POST /api/extension/pairing. The full token is shown once and not stored. */
export interface ExtensionPairingToken {
  token: string;
  token_hint: string;
  paired_at: string;
}

export function getProfile(signal?: AbortSignal): Promise<Profile> {
  return request<Profile>("/api/profile", { signal });
}

export function saveProfile(profile: ProfileSave): Promise<Profile> {
  return request<Profile>("/api/profile", json("PUT", profile));
}

export async function listAnswers(signal?: AbortSignal): Promise<SavedAnswer[]> {
  return (await request<{ answers: SavedAnswer[] }>("/api/answers", { signal })).answers;
}

export function createAnswer(question: string, answer: string): Promise<SavedAnswer> {
  return request<SavedAnswer>("/api/answers", json("POST", { question, answer }));
}

export function updateAnswer(id: string, edit: { question?: string; answer?: string }): Promise<SavedAnswer> {
  return request<SavedAnswer>(`/api/answers/${encodeURIComponent(id)}`, json("PATCH", edit));
}

export async function deleteAnswer(id: string): Promise<void> {
  await request<unknown>(`/api/answers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getExtensionPairing(signal?: AbortSignal): Promise<ExtensionPairingStatus> {
  return request<ExtensionPairingStatus>("/api/extension/pairing", { signal });
}

export function pairExtension(): Promise<ExtensionPairingToken> {
  return request<ExtensionPairingToken>("/api/extension/pairing", { method: "POST" });
}

export async function unpairExtension(): Promise<void> {
  await request<unknown>("/api/extension/pairing", { method: "DELETE" });
}

// Manual Study workspace. Queue payloads intentionally omit answers until reveal.
export type StudyRating = "again" | "hard" | "good" | "easy";
export interface StudyCard {
  id: string; front: string; back: string; due_at: string; revision: number;
  archived: boolean; created_at: string; updated_at: string;
}
export type DueStudyCard = Pick<StudyCard, "id" | "front" | "due_at" | "revision">;
export interface StudyQueue { cards: DueStudyCard[]; total_due: number; as_of: string }
export interface StudyReview {
  id: string; card_id: string; rating: StudyRating; reviewed_at: string;
  previous_due_at: string; next_due_at: string; predicted_recall: number | null;
}
export interface StudyCardDraft { front: string; back: string; operation_id: string }
export interface StudyCardPatch {
  expected_revision: number; operation_id: string; front?: string; back?: string; archived?: boolean;
}
export interface StudyReviewDraft { expected_revision: number; operation_id: string; rating: StudyRating }
export async function listStudyCards(signal?: AbortSignal): Promise<StudyCard[]> {
  return (await request<{cards: StudyCard[]}>("/api/study/cards", { signal, cache: "no-store" })).cards;
}
export function createStudyCard(draft: StudyCardDraft): Promise<StudyCard> {
  return request<StudyCard>("/api/study/cards", json("POST", draft));
}
export function updateStudyCard(id: string, patch: StudyCardPatch): Promise<StudyCard> {
  return request<StudyCard>(`/api/study/cards/${encodeURIComponent(id)}`, json("PATCH", patch));
}
export function getStudyQueue(signal?: AbortSignal): Promise<StudyQueue> {
  return request<StudyQueue>("/api/study/queue", { signal, cache: "no-store" });
}
export function revealStudyAnswer(id: string, revision: number): Promise<{card_id: string; revision: number; back: string}> {
  return request(`/api/study/cards/${encodeURIComponent(id)}/answer?revision=${encodeURIComponent(revision)}`, { cache: "no-store" });
}
export function reviewStudyCard(id: string, draft: StudyReviewDraft): Promise<{card: StudyCard; review: StudyReview}> {
  return request(`/api/study/cards/${encodeURIComponent(id)}/reviews`, json("POST", draft));
}

// Inbox: captured items and one explicit decision at a time. Item text is never put in a URL.
export const INBOX_TEXT_MAX_LENGTH = 2000;
export const INBOX_MIN_PARTS = 2;
export const INBOX_MAX_PARTS = 20;
export type InboxStatus = "open" | "deferred" | "parked" | "dismissed" | "linked" | "split" | "opportunity";
export interface InboxItem {
  id: string; parent_id: string | null; original: string; text: string; status: InboxStatus;
  until: string | null; task_id: string | null;
  evidence_id: string | null; evidence_revision: number | null;
  source_status: "current" | "changed" | "stale" | "unavailable" | null; source_revision: number | null;
  /** Read-only here: this screen does not create or edit opportunities. */
  opportunity: { name: string; stage: string } | null;
  next_action: string | null; revision: number; created_at: string; updated_at: string;
  /** Set when morning email suggested this item. */
  mail?: InboxMail | null;
}
export type Mailbox = "personal" | "berkeley";
/** The email's own words are untrusted: show them as plain text only. */
export interface InboxMail {
  mailbox: Mailbox; subject: string; sender: string; received: string; quote: string; due: string | null; link: string | null;
}
export interface InboxItemDraft { operation_id: string; text: string }
export type InboxAction =
  | { action: "edit"; text: string }
  | { action: "split"; parts: string[] }
  | { action: "defer"; until: string }
  | { action: "create"; title: string; deadline?: string; estimate_minutes?: number; project_id?: string; planned_date?: string }
  | { action: "link"; task_id: string; task_revision: number }
  | { action: "refresh"; evidence_revision: number }
  | { action: "park" | "dismiss" | "reopen" };
export type InboxDecision = InboxAction & { operation_id: string; expected_revision: number };
export interface InboxDecisionResult { item: InboxItem; parts: InboxItem[]; task: Task | null; placement: Placement | null }

const isInboxItem = (value: unknown): value is InboxItem => {
  const item = value as Partial<InboxItem> | null;
  return !!item && typeof item === "object" && typeof item.id === "string" && typeof item.text === "string"
    && typeof item.status === "string" && typeof item.revision === "number";
};
export async function listInboxItems(signal?: AbortSignal): Promise<InboxItem[]> {
  const body = await request<{ items?: unknown } | null>("/api/inbox/items", { signal, cache: "no-store" });
  if (!Array.isArray(body?.items) || !body.items.every(isInboxItem)) throw new ApiError("The Inbox could not be read.");
  return body.items;
}
/** An unreadable success is uncertain: the service may already have saved it. */
export async function createInboxItem(draft: InboxItemDraft): Promise<InboxItem> {
  const item = await request<unknown>("/api/inbox/items", json("POST", draft));
  if (!isInboxItem(item)) throw new ApiError("Could not confirm the saved item.");
  return item;
}
export async function decideInboxItem(id: string, decision: InboxDecision): Promise<InboxDecisionResult> {
  const result = await request<InboxDecisionResult | null>(`/api/inbox/items/${encodeURIComponent(id)}/decide`, json("POST", decision));
  if (!isInboxItem(result?.item) || !Array.isArray(result.parts) || !result.parts.every(isInboxItem)) {
    throw new ApiError("Could not confirm the saved decision.");
  }
  return result;
}

/** ChatGPT and Claude on this computer. The connector's token is never part of this. */
export interface AiConnection { connected: boolean; connected_at: string | null; command: string | null; args: string[] }
/** Everything in a list came from an AI app: show it as plain text only. */
export interface AiProposedTask { title: string; notes: string; deadline: string | null; estimate_minutes: number | null; planned_date: string | null }
export interface AiProposal {
  id: string; client: string; project_name: string | null; project_matches: Project[]; tasks: AiProposedTask[];
  status: "waiting" | "added" | "dismissed" | "undone"; created_at: string; decided_at: string | null;
}
/** Added in the last hour and not used since, so Undo can still take it back. */
export interface AiUndoable { id: string; project_name: string; task_count: number }
export interface AiLists { proposals: AiProposal[]; undoable: AiUndoable[] }
export interface AiAddResult { proposal: AiProposal; project: Project; tasks: Task[] }

const isAiProposal = (value: unknown): value is AiProposal => {
  const list = value as Partial<AiProposal> | null;
  return !!list && typeof list === "object" && typeof list.id === "string" && typeof list.client === "string"
    && typeof list.status === "string" && Array.isArray(list.tasks) && Array.isArray(list.project_matches);
};
async function confirmed(path: string, body: unknown): Promise<AiProposal> {
  const list = await request<unknown>(path, json("POST", body));
  if (!isAiProposal(list)) throw new ApiError("Could not confirm the save.");
  return list;
}
const proposalPath = (id: string, action: string) => `/api/ai/proposals/${encodeURIComponent(id)}/${action}`;

export function getAiConnection(signal?: AbortSignal): Promise<AiConnection> {
  return request<AiConnection>("/api/ai/connection", { signal, cache: "no-store" });
}
export function connectAi(): Promise<AiConnection> { return request<AiConnection>("/api/ai/connection", { method: "POST" }); }
export async function disconnectAi(): Promise<void> { await request<null>("/api/ai/connection", { method: "DELETE" }); }
export async function getAiProposals(signal?: AbortSignal): Promise<AiLists> {
  const body = await request<{ proposals?: unknown; undoable?: unknown } | null>("/api/ai/proposals", { signal, cache: "no-store" });
  if (!Array.isArray(body?.proposals) || !body.proposals.every(isAiProposal) || !Array.isArray(body.undoable)) throw new ApiError("The lists could not be read.");
  return { proposals: body.proposals, undoable: body.undoable as AiUndoable[] };
}
/** Resend the same operation_id after an uncertain answer: the service then returns the first result. */
export async function addAiProposal(id: string, body: { operation_id: string; selected: number[]; project_id: string | null }): Promise<AiAddResult> {
  const result = await request<AiAddResult | null>(proposalPath(id, "add"), json("POST", body));
  if (!isAiProposal(result?.proposal) || typeof result.project?.name !== "string" || !Array.isArray(result.tasks)) throw new ApiError("Could not confirm the save.");
  return result;
}
export const dismissAiProposal = (id: string, operationId: string) => confirmed(proposalPath(id, "dismiss"), { operation_id: operationId });
export const undoAiProposal = (id: string, operationId: string) => confirmed(proposalPath(id, "undo"), { operation_id: operationId });
