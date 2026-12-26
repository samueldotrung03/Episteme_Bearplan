import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { vi } from "vitest";
import type { Placement, Project, Task } from "./api";
import { useClosedWeeks, type ClosedPlacement } from "./closedWeeksApi";
import { PLANNER_START, ProjectPlanner, type ProjectPlannerProps } from "./ProjectPlanner";

const at = "2027-01-01T12:00:00Z";
const essay: Project = { id: "p1", name: "Essay", is_default: true, completed_at: null, starting_view: "planner", created_at: at, updated_at: at, revision: 1 };
const lab: Project = { ...essay, id: "p2", name: "Lab", is_default: false };
function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id, title, parent_id: null, project_id: "p1", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
  };
}
const placement = (id: string, task_id: string, planned_date: string): Placement => ({ id, task_id, planned_date, created_at: at, updated_at: at, revision: 1 });

const research = task("a", "Research", { deadline: "2027-01-15", subtask_count: 3, completed_subtask_count: 2 });
const notes = task("b", "Take notes", { parent_id: "a", deadline: "2027-01-14", estimate_minutes: 120 });
const search = task("c", "Library search", { parent_id: "a", deadline: "2027-01-06", completed: true });
const outline = task("d", "Outline", { deadline: "2027-03-02" });
const tasks = [research, notes, search, outline];
const placements = [placement("x", "b", "2027-01-12"), placement("y", "z", "2027-01-13")];
const report = task("z", "Lab report", { project_id: "p2", deadline: "2027-01-20" });
const progress = { completed: 0, total: 1 };

const onEditTask = vi.fn();
beforeEach(() => { onEditTask.mockClear(); });

function Planner({ closedCount = 1, ...over }: Partial<ProjectPlannerProps> & { closedCount?: number }) {
  const [all, setAll] = useState(false);
  const [shown, setShown] = useState(PLANNER_START);
  const closedWeeks = useClosedWeeks(closedCount);
  return <ProjectPlanner project={essay} tasks={tasks} today="2027-01-11" placements={placements} projects={[essay, lab]}
    tasksByProject={{ p1: { tasks, progress }, p2: { tasks: [report], progress } }} allProjects={all} onAllProjects={setAll} shown={shown} onShown={setShown} closedWeeks={closedWeeks} onEditTask={onEditTask} {...over} />;
}
const heading = (name: string) => screen.getByRole("heading", { level: 3, name });
const press = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("button", { name }));
/** The day whose spoken date starts so. */
const day = (spoken: string) => screen.getByText((text) => text === spoken || text === `${spoken}, today`).closest("li")!;

test("opens on today's month, with today marked", () => {
  render(<Planner />);
  expect(heading("January 2027")).toBeInTheDocument();
  expect(day("Monday, January 11")).toHaveAttribute("aria-current", "date");
  expect(day("Tuesday, January 12")).not.toHaveAttribute("aria-current");
});

test("previous, next and Today move by month, across the year", async () => {
  const user = userEvent.setup();
  render(<Planner />);
  await press(user, "Previous month");
  expect(heading("December 2026")).toBeInTheDocument();
  await press(user, "Next month");
  await press(user, "Next month");
  expect(heading("February 2027")).toBeInTheDocument();
  await press(user, "Today");
  expect(heading("January 2027")).toBeInTheDocument();
});

test("due, planned, parent and finished tasks each say what they are", () => {
  render(<Planner />);
  expect(within(day("Tuesday, January 12")).getByRole("button", { name: /^Take notes Planned · 2 h$/ })).toBeInTheDocument();
  expect(within(day("Thursday, January 14")).getByRole("button", { name: /^Take notes Due$/ })).toBeInTheDocument();
  expect(within(day("Friday, January 15")).getByRole("button", { name: /^Research Due · 2 of 3 done$/ })).toBeInTheDocument();
  expect(within(day("Wednesday, January 6")).getByRole("button", { name: /^Library search Due, Done$/ })).toBeInTheDocument();
});

const chipIn = (spoken: string, name: RegExp) => within(day(spoken)).getByRole("button", { name });
const mark = (chip: HTMLElement) => chip.querySelector(".planner-mark")?.getAttribute("data-mark");
const has = (chip: HTMLElement, icon: "flag" | "icon") => chip.querySelector(`.planner-${icon}`) !== null;

test("every chip has its main task's shape, and a parent's due date a flag as well", () => {
  render(<Planner />);
  const parent = chipIn("Friday, January 15", /^Research/);
  expect(has(parent, "flag")).toBe(true);
  expect(mark(parent)).toBe("circle");
  const due = chipIn("Thursday, January 14", /^Take notes/);
  expect(has(due, "flag")).toBe(false);
  expect(mark(due)).toBe("circle");
});

test("a finished parent is quiet and checked, and keeps its flag and its count", () => {
  render(<Planner tasks={[{ ...research, completed: true, completed_subtask_count: 3 }]} />);
  const parent = chipIn("Friday, January 15", /^Research Due · 3 of 3 done$/);
  expect(parent).toHaveAttribute("data-done");
  expect(has(parent, "icon")).toBe(true);
  expect(has(parent, "flag")).toBe(true);
});

test("a finished task's due date and planned day still say which they are, in sight", () => {
  render(<Planner placements={[placement("x", "c", "2027-01-05")]} />);
  const due = chipIn("Wednesday, January 6", /^Library search/);
  const planned = chipIn("Tuesday, January 5", /^Library search/);
  expect(within(due).getByText("Due, Done")).not.toHaveClass("visually-hidden");
  expect(within(planned).getByText("Planned, Done")).not.toHaveClass("visually-hidden");
  for (const chip of [due, planned]) expect(has(chip, "icon")).toBe(true);
});

test("in All projects a chip's name ends with its project, with no space before the comma", () => {
  render(<Planner allProjects placements={[placement("x", "b", "2027-01-12")]} />);
  const chip = chipIn("Tuesday, January 12", /^Take notes Planned · 2 h, Essay$/);
  expect(chip).toHaveAttribute("title", "Take notes, in Research");
});

test("a chip opens its task", async () => {
  const user = userEvent.setup();
  render(<Planner />);
  await user.click(screen.getByRole("button", { name: /^Research/ }));
  expect(onEditTask).toHaveBeenCalledExactlyOnceWith(research);
});

test("Year shows twelve months, moves by year, and a month opens in Month", async () => {
  const user = userEvent.setup();
  render(<Planner />);
  await user.click(screen.getByRole("radio", { name: "Year" }));
  expect(heading("2027")).toBeInTheDocument();
  const months = screen.getAllByRole("heading", { level: 4 });
  expect(months).toHaveLength(12);
  const january = months[0].closest("li")!;
  expect(within(january).getByText("1 task, 1 parent due")).toBeInTheDocument();
  expect(within(january).getByText("January 12: 1 planned")).toBeInTheDocument();
  expect(within(january).getByText("January 14: 1 due")).toBeInTheDocument();
  expect(within(january).getByText("January 6: all done")).toBeInTheDocument();
  expect(within(months[1].closest("li")!).getByText("No tasks")).toBeInTheDocument();

  await press(user, "Next year");
  expect(heading("2028")).toBeInTheDocument();
  expect(screen.getByText("No due dates or planned days in 2028")).toBeInTheDocument();
  await press(user, "Previous year");
  await press(user, "March");
  expect(heading("March 2027")).toHaveFocus();
  expect(screen.getByRole("radio", { name: "Month" })).toBeChecked();
  expect(screen.getByRole("button", { name: /^Outline/ })).toBeInTheDocument();
});

test("today says when it has nothing, and no other day does", () => {
  render(<Planner />);
  expect(within(day("Monday, January 11")).getByText("Nothing today")).toBeInTheDocument();
  expect(screen.getAllByText("Nothing today")).toHaveLength(1);
});

test("a title that may be cut is whole in its tooltip, on the chip and in the legend, and a subtask's says what it is under", () => {
  const long = task("e", "Read the three key papers on retrieval practice", { parent_id: "b", deadline: "2027-01-19" });
  render(<Planner tasks={[...tasks, long]} />);
  expect(chipIn("Friday, January 15", /^Research/)).toHaveAttribute("title", "Research");
  expect(chipIn("Thursday, January 14", /^Take notes/)).toHaveAttribute("title", "Take notes, in Research");
  expect(chipIn("Tuesday, January 19", /^Read the three key papers on retrieval practice Due$/)).toHaveAttribute("title", "Read the three key papers on retrieval practice, in Research › Take notes");
  expect(within(screen.getByRole("list", { name: "Main tasks" })).getByTitle("Research")).toBeInTheDocument();
});

describe("focus after the editor, when what opened it has gone", () => {
  const page = (over: Partial<ProjectPlannerProps>, editing: boolean) => <>
    <Planner {...over} />{editing ? <div role="dialog" aria-label="Editor"><button type="button">Save</button></div> : null}
  </>;

  test("goes to the month's heading, and not before the editor has closed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page({}, false));
    await user.click(screen.getByRole("button", { name: /^Research/ }));
    rerender(page({}, true));
    const save = screen.getByRole("button", { name: "Save" });
    save.focus();
    rerender(page({ tasks: [notes, outline] }, true));
    await Promise.resolve();
    expect(save).toHaveFocus();
    rerender(page({ tasks: [notes, outline] }, false));
    await waitFor(() => expect(heading("January 2027")).toHaveFocus());
  });

  test("goes there too when the chip had the focus back before it went", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page({}, false));
    await user.click(screen.getByRole("button", { name: /^Research/ }));
    expect(screen.getByRole("button", { name: /^Research/ })).toHaveFocus();
    rerender(page({ tasks: [notes, outline] }, false));
    await waitFor(() => expect(heading("January 2027")).toHaveFocus());
  });

  /** Opens the stand-in editor from a button, saves these tasks and closes it. */
  async function editFrom(user: ReturnType<typeof userEvent.setup>, opener: HTMLElement, before: Partial<ProjectPlannerProps>, after: Partial<ProjectPlannerProps>, rerender: (ui: ReactElement) => void) {
    await user.click(opener);
    rerender(page(before, true));
    screen.getByRole("button", { name: "Save" }).focus();
    rerender(page(after, true));
    rerender(page(after, false));
  }

  test("goes to the heading also when the dialog gave the focus to a neighbouring chip", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page({}, false));
    await editFrom(user, screen.getByRole("button", { name: /^Research/ }), {}, { tasks: [notes, outline] }, rerender);
    chipIn("Thursday, January 14", /^Take notes/).focus();
    await waitFor(() => expect(heading("January 2027")).toHaveFocus());
  });

  test("goes back to a chip that is still there, and to the heading if a late save then moves it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page({}, false));
    await editFrom(user, screen.getByRole("button", { name: /^Research/ }), {}, {}, rerender);
    chipIn("Thursday, January 14", /^Take notes/).focus();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Research/ })).toHaveFocus());
    rerender(page({ tasks: [notes, outline] }, false));
    await waitFor(() => expect(heading("January 2027")).toHaveFocus());
  });

  test("stays where the user has since put it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page({}, false));
    await editFrom(user, screen.getByRole("button", { name: /^Research/ }), {}, {}, rerender);
    await press(user, "Today");
    rerender(page({ tasks: [notes, outline] }, false));
    await Promise.resolve();
    expect(screen.getByRole("button", { name: "Today" })).toHaveFocus();
  });

  test.each([
    { left: 4, where: "the day's “+N more” button while it is there" },
    { left: 3, where: "the heading once the day has room for all" },
  ])("from the “+N more” list it goes to $where", async ({ left }) => {
    const user = userEvent.setup();
    const many = ["One", "Two", "Three", "Four", "Five"].map((title) => task(title, title, { deadline: "2027-01-20" }));
    const before = { tasks: many, placements: [] };
    const after = { tasks: many.slice(0, left), placements: [] };
    const { rerender } = render(page(before, false));
    await user.click(screen.getByRole("button", { name: "+3 more on Wednesday, January 20" }));
    const list = await screen.findByRole("dialog", { name: "Wednesday, January 20, 2027" });
    await user.click(within(list).getByRole("button", { name: /^Five/ }));
    await waitFor(() => expect(onEditTask).toHaveBeenCalledOnce());
    // The list has let go of the page once the page's own buttons can be reached.
    await waitFor(() => expect(chipIn("Wednesday, January 20", /^One/)).toBeInTheDocument());
    rerender(page(before, true));
    screen.getByRole("button", { name: "Save" }).focus();
    rerender(page(after, true));
    rerender(page(after, false));
    chipIn("Wednesday, January 20", /^One/).focus();
    await waitFor(() => expect(left === 4 ? screen.getByRole("button", { name: "+2 more on Wednesday, January 20" }) : heading("January 2027")).toHaveFocus());
  });
});

test("a six-week month says so to the layout, and its days show one chip before “+N more”", () => {
  const may = ["One", "Two", "Three"].map((title) => task(title, title, { deadline: "2027-05-14" }));
  render(<Planner today="2027-05-03" tasks={may} placements={[]} />);
  const cell = day("Friday, May 14");
  expect(cell.closest("ol")).toHaveAttribute("data-weeks", "6");
  expect(within(cell).getAllByRole("button")).toHaveLength(2);
  expect(within(cell).getByRole("button", { name: /^One/ })).toBeInTheDocument();
  expect(within(cell).getByRole("button", { name: "+2 more on Friday, May 14" })).toBeInTheDocument();
});

test("a full day offers the rest, in a list that opens a task", async () => {
  const user = userEvent.setup();
  const many = ["One", "Two", "Three", "Four", "Five"].map((title) => task(title, title, { deadline: "2027-01-20" }));
  render(<Planner tasks={many} placements={[]} />);
  const cell = day("Wednesday, January 20");
  expect(within(cell).getByRole("button", { name: /^Two/ })).toBeInTheDocument();
  expect(within(cell).queryByRole("button", { name: /^Three/ })).not.toBeInTheDocument();
  await user.click(within(cell).getByRole("button", { name: "+3 more on Wednesday, January 20" }));
  const dialog = await screen.findByRole("dialog", { name: "Wednesday, January 20, 2027" });
  expect(within(within(dialog).getByRole("list", { name: "Tasks" })).getAllByRole("button")).toHaveLength(5);
  await user.click(within(dialog).getByRole("button", { name: /^Four/ }));
  await waitFor(() => expect(onEditTask).toHaveBeenCalledExactlyOnceWith(many[3]));
});

test("three tasks on a day all show", () => {
  render(<Planner tasks={["One", "Two", "Three"].map((title) => task(title, title, { deadline: "2027-01-20" }))} placements={[]} />);
  expect(within(day("Wednesday, January 20")).getAllByRole("button")).toHaveLength(3);
});

test("All projects shows every project's tasks, names them in the legend, and still opens each task", async () => {
  const user = userEvent.setup();
  render(<Planner />);
  expect(within(screen.getByRole("list", { name: "Main tasks" })).getByText("Research")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Lab report/ })).not.toBeInTheDocument();
  await press(user, "Project shown: Essay");
  await user.click(await screen.findByRole("menuitemradio", { name: "All projects" }));
  const legend = await screen.findByRole("list", { name: "Projects" });
  expect(within(legend).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Essay", "Lab"]);
  await user.click(screen.getByRole("button", { name: /^Lab report Due.*Lab$/ }));
  expect(onEditTask).toHaveBeenCalledExactlyOnceWith(report);
});

test("a project whose tasks are missing is named, not left out in silence", () => {
  render(<Planner allProjects tasksByProject={{ p1: { tasks, progress } }} />);
  expect(screen.getByText("Tasks not read yet: Lab")).toBeInTheDocument();
});

test("an empty month says so, and where planned days come from is stated", () => {
  render(<Planner tasks={[]} placements={[]} />);
  expect(screen.getByText("No due dates or planned days in January 2027")).toBeInTheDocument();
  expect(screen.getByText("Planned days come from your open plan. Turn on Closed weeks to see days from weeks you have closed.")).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Main tasks" })).not.toBeInTheDocument();
});

test("without the service's date there is no calendar to guess at", () => {
  render(<Planner today={undefined} />);
  expect(screen.getByText("The calendar shows here once your plan is read.")).toBeInTheDocument();
});

describe("closed weeks", () => {
  const recorded = (task_id: string, title: string, date: string, over: Partial<ClosedPlacement> = {}): ClosedPlacement =>
    ({ task_id, title, date, project_id: "p1", project_name: "Essay", done: false, ...over });
  const all = [
    recorded("b", "Take first notes", "2027-01-05"),
    recorded("gone", "Dropped step", "2027-01-05", { done: true }),
    recorded("z", "Lab setup", "2027-01-05", { project_id: "p2", project_name: "Lab" }),
    recorded("d", "Outline ideas", "2026-12-09"),
  ];
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  /** Answers as the service does: what is in the range. */
  const serve = (placements = all) => vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const range = new URL(String(input), "http://x").searchParams;
    return answer({ placements: placements.filter(({ date }) => date >= range.get("from")! && date <= range.get("to")!) });
  });
  const asked = (fetched: ReturnType<typeof serve>) => fetched.mock.calls.map(([input]) => String(input));
  // jsdom has no pointer capture, which the switch itself needs, so the tests press its label.
  const closedSwitch = () => screen.getByRole("switch", { name: "Closed weeks" });

  test("are off at first, and nothing is asked for", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    render(<Planner />);
    expect(closedSwitch()).not.toBeChecked();
    await press(user, "Previous month");
    expect(fetched).not.toHaveBeenCalled();
  });

  test("once on, the month's closed days show as records that open nothing, and the note says so", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByText("Closed weeks"));
    expect(await screen.findByText("Take first notes, planned Tuesday, January 5, closed week")).toBeInTheDocument();
    expect(screen.getByText("Dropped step, planned Tuesday, January 5, closed week, done")).toBeInTheDocument();
    expect(screen.queryByText(/^Lab setup/)).not.toBeInTheDocument();
    expect(within(day("Tuesday, January 5")).queryByRole("button")).not.toBeInTheDocument();
    expect(within(day("Tuesday, January 5")).getByText("Closed")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Key" })).getByText("Closed week")).toBeInTheDocument();
    expect(screen.getByText("Days from closed weeks are shown as they were recorded.")).toBeInTheDocument();
    expect(asked(fetched)).toEqual(["/api/weeks/closed/placements?from=2026-12-28&to=2027-01-31"]);
    await user.click(screen.getByText("Closed weeks"));
    expect(screen.queryByText(/closed week$/)).not.toBeInTheDocument();
  });

  test("another month or the year is read when it is shown, and one already read is not read again", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByText("Closed weeks"));
    await screen.findByText(/^Take first notes, planned/);
    await press(user, "Previous month");
    expect(await screen.findByText("Outline ideas, planned Wednesday, December 9, closed week")).toBeInTheDocument();
    await press(user, "Next month");
    expect(screen.getByText(/^Take first notes, planned/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Year" }));
    expect(await screen.findByText("January 5: 2 closed")).toBeInTheDocument();
    expect(closedSwitch()).toBeChecked();
    expect(asked(fetched).map((url) => url.split("?")[1])).toEqual(["from=2026-12-28&to=2027-01-31", "from=2026-11-30&to=2027-01-03", "from=2027-01-01&to=2027-12-31"]);
  });

  test("All projects shows every project's closed days and names the project", async () => {
    serve();
    const user = userEvent.setup();
    render(<Planner allProjects />);
    await user.click(screen.getByText("Closed weeks"));
    expect(await screen.findByText("Take first notes, planned Tuesday, January 5, closed week, Essay")).toBeInTheDocument();
    expect(screen.getByText("Lab setup, planned Tuesday, January 5, closed week, Lab")).toBeInTheDocument();
  });

  test("“+N more” counts them and the day's list has them, after the open plan's", async () => {
    serve([recorded("c1", "First record", "2027-01-20"), recorded("c2", "Second record", "2027-01-20")]);
    const user = userEvent.setup();
    render(<Planner tasks={["One", "Two"].map((title) => task(title, title, { deadline: "2027-01-20" }))} placements={[]} />);
    await user.click(screen.getByText("Closed weeks"));
    await user.click(await screen.findByRole("button", { name: "+2 more on Wednesday, January 20" }));
    const dialog = await screen.findByRole("dialog", { name: "Wednesday, January 20, 2027" });
    const items = within(within(dialog).getByRole("list", { name: "Tasks" })).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[2]).toHaveTextContent(/^First record, planned Wednesday, January 20, closed week/);
    expect(items[3]).toHaveTextContent(/^Second record/);
  });

  test("a failed read says so and leaves the switch on; Try again reads them, and the focus goes to the switch", async () => {
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer({}, 500));
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByText("Closed weeks"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Closed weeks could not be read.");
    expect(closedSwitch()).toBeChecked();
    fetched.mockResolvedValueOnce(answer({ placements: all.slice(0, 1) }));
    await press(user, "Try again");
    expect(await screen.findByText(/^Take first notes, planned/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(closedSwitch()).toHaveFocus();
  });

  /** The next read waits for its answer. */
  function hold(fetched: ReturnType<typeof serve>) {
    let reply!: (response: Response) => void;
    fetched.mockImplementationOnce(() => new Promise((resolve) => { reply = resolve; }));
    return (response: Response) => act(async () => { reply(response); });
  }
  const failure = "Closed weeks could not be read.";
  const reading = "Reading closed weeks…";

  test("a month is not called empty while its closed days are being read, or when they could not be", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    const empty = "No due dates or planned days in January 2027";
    render(<Planner tasks={[]} placements={[]} />);
    expect(screen.getByText(empty)).toBeInTheDocument();
    const reply = hold(fetched);
    await user.click(screen.getByText("Closed weeks"));
    expect(screen.getByText(reading)).toHaveAttribute("role", "status");
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing today")).not.toBeInTheDocument();
    await reply(answer({}, 500));
    expect(screen.getByRole("alert")).toHaveTextContent(failure);
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing today")).not.toBeInTheDocument();
    fetched.mockResolvedValueOnce(answer({ placements: [] }));
    await press(user, "Try again");
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(screen.getByText("Nothing today")).toBeInTheDocument();
  });

  test("a year and its months are not called empty before their closed days are read", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    render(<Planner tasks={[]} placements={[]} />);
    await user.click(screen.getByRole("radio", { name: "Year" }));
    expect(screen.getAllByText("No tasks")).toHaveLength(12);
    const reply = hold(fetched);
    await user.click(screen.getByText("Closed weeks"));
    expect(screen.queryByText("No tasks")).not.toBeInTheDocument();
    expect(screen.queryByText("No due dates or planned days in 2027")).not.toBeInTheDocument();
    await reply(answer({ placements: [] }));
    expect(screen.getAllByText("No tasks")).toHaveLength(12);
    expect(screen.getByText("No due dates or planned days in 2027")).toBeInTheDocument();
  });

  test("switched off while a read is pending, the late answer draws nothing and no error appears", async () => {
    const fetched = serve();
    const user = userEvent.setup();
    render(<Planner />);
    for (const late of [answer({ placements: all }), answer({}, 500)]) {
      const reply = hold(fetched);
      await user.click(screen.getByText("Closed weeks"));
      expect(screen.getByText(reading)).toBeInTheDocument();
      await user.click(screen.getByText("Closed weeks"));
      await reply(late);
      expect(closedSwitch()).not.toBeChecked();
      expect(screen.queryByText(/closed week/)).not.toBeInTheDocument();
      expect(screen.queryByText(reading)).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  });

  test("a retry that fails again says so again, with the focus on a Try again that works", async () => {
    const fetched = serve();
    fetched.mockResolvedValueOnce(answer({}, 500));
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByText("Closed weeks"));
    await screen.findByRole("alert");
    const reply = hold(fetched);
    await press(user, "Try again");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.getByText(reading)).toHaveFocus();
    await reply(answer({}, 500));
    expect(screen.getByRole("alert")).toHaveTextContent(failure);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/^Take first notes, planned/)).toBeInTheDocument();
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  test("closing a week reads the visible range again, and its days appear", async () => {
    const fetched = serve(all.slice(0, 1));
    const user = userEvent.setup();
    const { rerender } = render(<Planner closedCount={1} />);
    await user.click(screen.getByText("Closed weeks"));
    await screen.findByText(/^Take first notes, planned/);
    fetched.mockResolvedValueOnce(answer({ placements: [all[0], recorded("d", "Newly closed", "2027-01-08")] }));
    rerender(<Planner closedCount={2} />);
    expect(await screen.findByText("Newly closed, planned Friday, January 8, closed week")).toBeInTheDocument();
    expect(screen.getByText(/^Take first notes, planned/)).toBeInTheDocument();
    const january = "/api/weeks/closed/placements?from=2026-12-28&to=2027-01-31";
    expect(asked(fetched)).toEqual([january, january]);
  });
});
