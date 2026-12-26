import { request, type Project, type ProjectView } from "./api";

/** Saves a project's name, the view it opens in, or both in one request. */
export function editProject(id: string, edit: { name: string; starting_view?: ProjectView } | { name?: string; starting_view: ProjectView }): Promise<Project> {
  return request<Project>(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(edit) });
}

export function createProjectWithView(name: string, view: ProjectView): Promise<Project> {
  return request<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, starting_view: view }) });
}
