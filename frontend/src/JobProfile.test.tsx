import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import * as api from "./api";
import { JobProfile } from "./JobProfile";
import { emptyProfile } from "./profileForm";

test("explains the profile and keeps unsaved edits while switching sections", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  vi.spyOn(api, "listAnswers").mockResolvedValue([]);
  vi.spyOn(api, "getExtensionPairing").mockResolvedValue({ paired: false, token_hint: null, paired_at: null });
  render(<JobProfile visible headingRef={createRef()} />);
  expect(screen.getByRole("heading", { name: "Profile", level: 3 })).toBeVisible();
  expect(screen.getByText("Used to fill job applications from the BearPlans browser extension. Stays on this computer.")).toBeVisible();
  const name = await screen.findByLabelText("Full name");
  await user.type(name, "Ada");
  expect(screen.getByText("Profile has unsaved changes.")).toBeVisible();
  screen.getByRole("tab", { name: "Your details" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Saved answers" })).toHaveFocus();
  expect(await screen.findByText(/No saved answers yet/)).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Extension" }));
  expect(await screen.findByRole("heading", { name: "Not paired" })).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Your details" }));
  expect(screen.getByLabelText("Full name")).toHaveValue("Ada");
});
