import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Test helper: open the "…" menu of the row or card named `title` inside `scope`, and choose an item. */
export async function chooseRowAction(user: UserEvent, title: string, item: string, scope: HTMLElement = document.body) {
  const label = `More actions for ${title}`;
  await user.click(within(scope).getByRole("button", { name: (name) => name === label || name.startsWith(`${label}, planned `) }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}
