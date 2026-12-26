import { useCallback, useEffect, useMemo, useState } from "react";
import { request, type Task } from "./api";

export type IdeaDetail = "level" | "deadline" | "estimate";

/** A thought on the mindmap. It becomes a task once it has a level, a due date and a time estimate. */
export interface Idea {
  id: string;
  project_id: string;
  title: string;
  /** It will be a main task. False with no parent means the level is not chosen yet. */
  top_level: boolean;
  parent_id: string | null;
  deadline: string | null;
  estimate_minutes: number | null;
  missing: IdeaDetail[];
  created_at: string;
  updated_at: string;
}

/** Omit a field to leave it alone; null clears it. Setting a parent clears `top_level`, and the reverse. */
export interface IdeaDetails {
  top_level?: boolean;
  parent_id?: string | null;
  deadline?: string | null;
  estimate_minutes?: number | null;
}
export type IdeaEdit = IdeaDetails & { title?: string };

const ideaPath = (id: string) => `/api/ideas/${encodeURIComponent(id)}`;
const projectPath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/ideas`;

export async function getIdeas(projectId: string, signal?: AbortSignal): Promise<Idea[]> {
  return (await request<{ ideas: Idea[] }>(projectPath(projectId), { signal })).ideas;
}
export function createIdea(projectId: string, title: string): Promise<Idea> {
  return request<Idea>(projectPath(projectId), { method: "POST", body: JSON.stringify({ title }) });
}
export function editIdea(id: string, edit: IdeaEdit): Promise<Idea> {
  return request<Idea>(ideaPath(id), { method: "PATCH", body: JSON.stringify(edit) });
}
export async function deleteIdea(id: string): Promise<void> {
  await request<null>(ideaPath(id), { method: "DELETE" });
}
/** Turns an idea into a task. The service refuses while a detail is missing. */
export async function finishIdea(id: string, details: IdeaDetails): Promise<Task> {
  return (await request<{ task: Task }>(`${ideaPath(id)}/finish`, { method: "POST", body: JSON.stringify(details) })).task;
}

export type ProjectIdeas = {
  list: readonly Idea[];
  /** The first read has not come back yet, so whether there are ideas is not known. */
  loading: boolean;
  /** Why the ideas could not be read. */
  error: unknown;
  retry: () => void;
  /** Takes in what the service saved. */
  change: (update: (list: readonly Idea[]) => readonly Idea[]) => void;
};

const NONE: readonly Idea[] = [];

/** The ideas of the open project; none while no project is open. */
export function useProjectIdeas(projectId: string | null): ProjectIdeas {
  const [read, setRead] = useState<{ projectId: string; list: readonly Idea[]; error: unknown } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!projectId) { setRead(null); return; }
    const controller = new AbortController();
    getIdeas(projectId, controller.signal).then(
      (list) => { if (!controller.signal.aborted) setRead({ projectId, list, error: null }); },
      (error: unknown) => { if (!controller.signal.aborted) setRead({ projectId, list: NONE, error }); },
    );
    return () => controller.abort();
  }, [projectId, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const change = useCallback<ProjectIdeas["change"]>((update) => {
    setRead((current) => (current && current.projectId === projectId ? { ...current, list: update(current.list) } : current));
  }, [projectId]);
  const current = read?.projectId === projectId ? read : null;
  return useMemo(() => ({ list: current?.list ?? NONE, loading: projectId !== null && !current, error: current?.error ?? null, retry, change }),
    [current, projectId, retry, change]);
}
