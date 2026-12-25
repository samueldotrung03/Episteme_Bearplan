import { request, type Project, type ProjectView } from "./api";

/** Saves which view the project's page opens in; its name is left alone. */
export function setStartingView(id: string, view: ProjectView): Promise<Project> {
  return request<Project>(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ starting_view: view }) });
}

export function createProjectWithView(name: string, view: ProjectView): Promise<Project> {
  return request<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, starting_view: view }) });
}
