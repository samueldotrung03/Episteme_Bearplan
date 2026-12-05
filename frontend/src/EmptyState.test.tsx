import { render, screen } from "@testing-library/react";
import { EmptyState, NO_DATA_RECORDED } from "./EmptyState";

test("shows the shared heading and a short hint", () => {
  const { container } = render(<EmptyState hint="Finish a focus session to start your streak." />);
  const node = container.querySelector(".empty-state");
  expect(node).toHaveTextContent(NO_DATA_RECORDED);
  expect(node).toHaveTextContent("Finish a focus session to start your streak.");
  expect(node?.querySelector(".empty-state-title")).toHaveTextContent(NO_DATA_RECORDED);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("keeps extra class names for local layout", () => {
  const { container } = render(<EmptyState className="done-empty" hint="Complete a task to see it here." />);
  expect(container.firstElementChild).toHaveClass("empty-state", "done-empty");
});
