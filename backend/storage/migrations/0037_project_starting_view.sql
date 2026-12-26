-- Which view a project's page opens in. A project with no row here opens in Tree.
CREATE TABLE project_views (
    project_id    TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    starting_view TEXT NOT NULL CHECK (starting_view IN ('tree', 'planner', 'mindmap')),
    updated_at    TEXT NOT NULL
);
