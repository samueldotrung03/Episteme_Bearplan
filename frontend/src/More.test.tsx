import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { More } from "./More";

test("More lists Inbox, Study, Stats, Assistant and Settings as links", () => {
  render(<More visible onNavigate={() => {}} />);
  const section = screen.getByRole("region", { name: "More" });
  expect(screen.getByRole("heading", { name: "More" })).toBeVisible();
  const links = within(section).getAllByRole("link");
  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Inbox", "#inbox"], ["Study", "#study"], ["Stats", "#stats"], ["Assistant", "#assistant"], ["Settings", "#settings"],
  ]);
});

test("choosing a More link reports its destination", async () => {
  const onNavigate = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  render(<More visible onNavigate={onNavigate} />);
  await userEvent.click(screen.getByRole("link", { name: "Assistant" }));
  expect(onNavigate).toHaveBeenCalledWith(expect.anything(), "#assistant");
});
