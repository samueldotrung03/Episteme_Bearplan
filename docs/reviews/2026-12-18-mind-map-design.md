# BearPlans Mind Map — design and acceptance handoff

December 18, 2026 · inspected published `main` at `7298f8e` and active
`origin/design-rules` at `c966eb6` on Linux.
**Planning only; implementation not started.** No existing mind-map surface or
graph model was found in the tracked source or documentation. Forest is a focus
reward visualization, not a task graph. Do not repurpose it.

The user requested a neuron-like mind map with dynamic filters as part of a more
useful second brain. These are proposed implementation defaults, not claims of
acceptance. The repository's [gate policy](../../AGENTS.md) prohibits starting
a new application slice while more than three user-owned trial/alpha checks are
open. [Current register](../GATES.md): five unequivocal User rows (G-14, G-16,
G-18, G-04, G-05), plus G-06 (User then Agent). No gate closed or deferred by
this review; no rollout, work on Figma, or code change.

## First slice: a local read-only map, not a second database

Add **Map** beside **Active** and **Done** inside Projects. Keep top-level
navigation, Lists, Forest, and saved records unchanged. Map uses the existing
Projects fetch for all projects and tasks; put the adapter next to the Projects
view. In the first slice use no API additions, graph engine dependency, provider
calls, account data, AI, migration, link editor, external fonts, or persisted
map state. Map unavailability must not impair the app. Refresh from the same
confirmed task records that update the project list. If a project snapshot is
missing or stale, disclose that rather than reporting a complete empty result;
the current all-project refresh preserves earlier values after a partial error.

| Graph object | Source and semantics |
| --- | --- |
| Hub | One synthetic `root:bearplans` node; it is not a saved task. |
| Project | `project:<Project.id>`; title from name. Edges from hub. |
| Task | `task:<Task.id>`; project from project_id; top-level task edge from project, subtask edge from its parent_id. |
| Planned date (if added later) | Existing plan placements by task_id; do not conflate a deadline with a planned day or count one task twice. |

The backend enforces one subtask level; derive edges only from stable IDs and
never from text likeness or AI guesses. A missing parent degrades to the owning
project as unresolved context, never to a made-up relation. Unknown project
records do not get attributed to the wrong branch. Apply at most one graph node
per task ID. Keep external titles/notes as plain text. Do not include note
bodies, connected events, or full source documents in the first slice. No
network/telemetry exports. No Map action mutates any record; use the existing
Projects task editor for any explicit edits later. Undo is not necessary here.

## Dynamic filters and interaction

- **Project** selector (All or one project), **Status** (All/Open/Completed),
  and **Search** (case-insensitive title substring). Filters combine with AND;
  empty search means unrestricted. **Deadline** may add Any/Overdue/Next 7
  days only alongside an available app planning date; compare ISO local dates
  against backend `today`, not UTC midnight. Overdue means due before today
  and incomplete; Next 7 days means today through day six inclusive.
- Include the matching tasks plus only the ancestors necessary to understand
  their path. Ancestors not matching are visibly labeled **Context**, do not
  count as matches, and are never mistaken for open/done results. Empty projects
  appear in the unrestricted overview, not when a task filter is active.
- Stable project ordering and branch geometry prevent task nodes from jumping
  between branches when typing. Large branches start collapsed with a labeled
  count and can expand independently; expansion is presentation-only. If any
  nodes are hidden for size, disclose the count, keep them in the outline, and
  provide project filtering instead of silently truncating work.
- Neuron-like visual: small hub, curved lines to labeled project nodes, then
  finer branches to tasks. Use passive SVG edges and real HTML buttons and
  controls for interactive nodes. Avoid hover-only labels, forced animation,
  non-deterministic layout, or a zoom/drag requirement. Follow the active branch’s `DESIGN_RULES.md`: 44 px
  touch targets, 8 px separation for ungrouped glass controls, 16 px body text,
  4.5:1 normal text/3:1 large text and outline contrast, readable at 200% zoom,
  and viewport safe areas. Use existing Atelier tokens, existing kit controls plus
  local CSS (no kit changes), with glass only on the navigation/control layer,
  not graph content. Preserve the five-item mobile navigation and the current
  More route. Color is not the only status indicator.
- Place a synchronized nested outline alongside the graph on wide windows and
  above or in place of the graph on narrow windows. Use headings and native
  buttons with standard Tab/Enter/Space. Accessible names include project
  context where identical titles would otherwise be ambiguous. Announce
  result count politely without moving focus out of the filter. Keep focus on
  the initiating control when a selected node gets filtered away, and clear its
  detail explicitly. Expose a clear/reset action and separate no-match, no-data,
  loading, and partial-error states.

## Acceptance checks after the gate opens

1. Disposable notebook: create two projects with a task named Review Notes in
   each; add an open and completed subtask beneath one. Projects → Map shows
   distinct IDs and correct parent edges. Filter Project + Open + Search:
   expect only matching tasks, a contextual parent if needed, and the same
   graph and outline result counts. Clearing filters restores the full display.
2. Add fixtures for missing parent, empty project, identical titles,
   Unicode/case-insensitive search, partial refresh, removed selection, date
   boundaries and repeated placement rows if placement is ever added. Confirm
   filter input cannot mutate records or trigger outbound fetches.
3. Frontend unit tests for graph derivation, filter compatibility, identity,
   parent retention and canonical ordering. DOM tests for live counts, reset,
   keyboard-focus preservation, error states, and unchanged Active/Done
   behavior. Check an ordinary-width and 390 px window, both themes, 200% text, visibly focused 44 px targets, Reduced Transparency,
   Increased Contrast, and Reduce Motion. Include stress fixtures (e.g., 1,000 tasks) to verify
   filtering/outline remains responsive and no silent truncation occurs.
4. Record wide+narrow screenshots on disposable data. Run
   `npm --prefix frontend test`, `npm --prefix frontend run typecheck`,
   `npm --prefix frontend run build`, and `python3 tools/check.py` per
   project handoff policy. Verify the same route on packaged macOS Electron
   separately; browser evidence does not establish native acceptance.

## Rollout boundary

Once the gate allows a build, implement model/filter and component in one
frontend worktree, behind the Projects entry only. Keep it reversible with no
data change. A later second-brain slice can propose user-authored notes,
cross-project links, or projected calendar relationships, but must define
relationship ownership, deletion/recovery, backup/migration, permissions and
source evidence before implementation. Do not automatically index personal
mail, files, or calendar into the graph; consent and data scope come first.

**Evidence for this note:** inspected Git HEAD/status, [Projects](../../frontend/src/Projects.tsx),
[App refresh](../../frontend/src/App.tsx), [data contracts](../../frontend/src/api.ts),
[task rules](../../backend/domain/tasks.py), and the project build, UX and gate
guides. Documentation/link/diff checks only; no runtime or native tests run.
