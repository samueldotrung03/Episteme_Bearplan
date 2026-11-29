import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewFromBCoursesBanner, TaskSourceBadges, type SourceMarker } from "./BCoursesBadges";

const marker = (over: Partial<SourceMarker> = {}): SourceMarker => ({
  source: "bcourses",
  label: "CS 61A",
  due_changed: false,
  ...over,
});

test("no marker renders nothing", () => {
  const { container } = render(<TaskSourceBadges marker={null} taskTitle="Problem set" onReviewChanges={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

test("a bCourses task shows a subtle source pill and keeps the course name for assistive tech", () => {
  render(<TaskSourceBadges marker={marker()} taskTitle="Problem set" onReviewChanges={vi.fn()} />);
  expect(screen.getByText("bCourses")).toBeVisible();
  expect(screen.getByText("CS 61A")).toBeInTheDocument();
  expect(screen.getByText("CS 61A")).toHaveClass("atelier-sr-only");
  expect(screen.queryByRole("button", { name: /Changed in bCourses/ })).not.toBeInTheDocument();
  expect(document.querySelector(".bcourses-badges")).toHaveAttribute("data-source", "bcourses");
});

test("a changed due date opens an explanation and reviews in bCourses without writing local data", async () => {
  const user = userEvent.setup();
  const onReviewChanges = vi.fn();
  const fetcher = vi.spyOn(globalThis, "fetch");
  render(<>
    <TaskSourceBadges marker={marker({ due_changed: true })} taskTitle="Problem set 3" onReviewChanges={onReviewChanges} />
    <button type="button">Elsewhere</button>
  </>);

  const badge = screen.getByRole("button", { name: "Changed in bCourses for Problem set 3" });
  expect(badge).toHaveTextContent("Changed in bCourses");
  expect(badge).toHaveAttribute("aria-expanded", "false");
  expect(onReviewChanges).not.toHaveBeenCalled();

  await user.click(badge);
  const dialog = screen.getByRole("dialog");
  expect(badge).toHaveAttribute("aria-expanded", "true");
  expect(dialog).toHaveClass("bcourses-change-popover");
  expect(dialog).toHaveTextContent("The instructor changed “Problem set 3” in bCourses.");
  expect(dialog).toHaveTextContent("Your saved task stays as it is until you review it.");
  expect(dialog).toHaveTextContent("BearPlans does not overwrite it automatically.");
  expect(onReviewChanges).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Review in bCourses" }));
  expect(onReviewChanges).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();

  await user.click(badge);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(badge);
  expect(screen.getByRole("dialog")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(badge).toHaveFocus();

  await user.click(badge);
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("the Today banner asks for estimates only when new bCourses work is waiting", async () => {
  const user = userEvent.setup();
  const onReview = vi.fn();
  const { rerender, container } = render(<NewFromBCoursesBanner count={0} remainingWithoutEstimate={3} onReview={onReview} />);
  expect(container).toBeEmptyDOMElement();

  rerender(<NewFromBCoursesBanner count={-1} onReview={onReview} />);
  expect(container).toBeEmptyDOMElement();

  rerender(<NewFromBCoursesBanner count={2} onReview={onReview} />);
  const banner = screen.getByRole("complementary", { name: "New from bCourses" });
  expect(banner).toHaveTextContent("2 new from bCourses. Add estimates to plan them.");
  expect(banner).not.toHaveTextContent("still need");
  await user.click(screen.getByRole("button", { name: "Review" }));
  expect(onReview).toHaveBeenCalledTimes(1);

  rerender(<NewFromBCoursesBanner count={1} remainingWithoutEstimate={1} onReview={onReview} />);
  expect(screen.getByRole("complementary", { name: "New from bCourses" })).toHaveTextContent(
    "1 new from bCourses. Add estimates to plan them. 1 still needs an estimate.",
  );

  rerender(<NewFromBCoursesBanner count={3} remainingWithoutEstimate={2} onReview={onReview} />);
  expect(screen.getByText("3 new from bCourses. Add estimates to plan them. 2 still need an estimate.")).toBeVisible();

  rerender(<NewFromBCoursesBanner count={3} remainingWithoutEstimate={0} onReview={onReview} />);
  expect(screen.getByText("3 new from bCourses. Add estimates to plan them.")).toBeVisible();
  expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
});
