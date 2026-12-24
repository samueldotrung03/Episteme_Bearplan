import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { More } from "./More";

test("More lists every section that is not in the small-window bar", () => {
  render(<More visible onNavigate={() => {}} />);
  const section = screen.getByRole("region", { name: "More" });
  expect(screen.getByRole("heading", { name: "More" })).toBeVisible();
  const links = within(section).getAllByRole("link");
  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Projects", "#projects"], ["Inbox", "#inbox"], ["Study", "#study"], ["Stats", "#stats"], ["Settings", "#settings"],
  ]);
});

test("choosing a More link reports its destination", async () => {
  const onNavigate = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  render(<More visible onNavigate={onNavigate} />);
  await userEvent.click(screen.getByRole("link", { name: "Projects" }));
  expect(onNavigate).toHaveBeenCalledWith(expect.anything(), "#projects");
});
