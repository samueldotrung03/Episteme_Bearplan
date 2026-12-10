import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "./api";
import * as api from "./api";
import { ProfileEditor } from "./ProfileEditor";
import { guardProfileLeave } from "./profileLeave";
import { emptyProfile } from "./profileForm";

const savedAt = "2026-12-07T18:00:00Z";

beforeEach(() => {
  vi.restoreAllMocks();
});

test("edits every group and saves the revision the form started from", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  const save = vi.spyOn(api, "saveProfile").mockResolvedValue({
    ...emptyProfile(1), full_name: "Ada Lovelace", email: "ada@example.com", skills: ["Mathematics"], updated_at: savedAt,
  });
  render(<ProfileEditor visible />);
  await user.type(await screen.findByLabelText("Full name"), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.click(within(screen.getByRole("group", { name: "Requires sponsorship" })).getByRole("radio", { name: "No" }));
  await user.click(screen.getByRole("button", { name: "Add education" }));
  await user.type(screen.getByLabelText("School"), "University of London");
  await user.click(screen.getByRole("button", { name: "Add experience" }));
  await user.type(screen.getByLabelText("Company"), "Analytical Engines");
  await user.click(screen.getByRole("button", { name: "Add a skill" }));
  await user.type(screen.getByLabelText("Skill 1"), "Mathematics");
  await user.type(screen.getByLabelText("Resume text"), "Notes on the engine.");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  const body = save.mock.calls[0][0];
  expect(body.revision).toBe(0);
  expect(body.full_name).toBe("Ada Lovelace");
  expect(body.email).toBe("ada@example.com");
  expect(body.requires_sponsorship).toBe(false);
  expect(body.education).toEqual([expect.objectContaining({ school: "University of London" })]);
  expect(body.experience).toEqual([expect.objectContaining({ company: "Analytical Engines" })]);
  expect(body.skills).toEqual(["Mathematics"]);
  expect(body.resume_text).toBe("Notes on the engine.");
  expect(body).not.toHaveProperty("updated_at");
});

test("a revision conflict keeps this tab's name and asks before replacing the other tab's name", async () => {
  const user = userEvent.setup();
  const latest = { ...emptyProfile(4), full_name: "Someone else", email: "other@example.com" };
  vi.spyOn(api, "getProfile")
    .mockResolvedValueOnce(emptyProfile())
    .mockResolvedValue(latest);
  const save = vi.spyOn(api, "saveProfile")
    .mockRejectedValueOnce(new ApiError("This profile was saved again.", "revision", 409, "revision_conflict"))
    .mockImplementation(async (body) => ({ ...emptyProfile(body.revision + 1), ...body, updated_at: savedAt }));
  render(<ProfileEditor visible />);
  const name = await screen.findByLabelText("Full name");
  await user.type(name, "Ada Lovelace");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText(/Choose which value to keep/)).toBeVisible();
  expect(screen.getByText("Your edit: Ada Lovelace")).toBeVisible();
  expect(screen.getByText("Saved value: Someone else")).toBeVisible();
  expect(name).toHaveValue("Ada Lovelace");
  expect(screen.getByLabelText("Email")).toHaveValue("other@example.com");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(screen.getByText("Choose which value to keep for each field that changed in both places. Nothing was saved.")).toBeVisible();
  expect(save).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Keep my Full name" }));
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  expect(save.mock.calls[1][0].revision).toBe(4);
  expect(save.mock.calls[1][0].full_name).toBe("Ada Lovelace");
  expect(save.mock.calls[1][0].email).toBe("other@example.com");
});

test("a revision conflict that includes the saved profile does not read the profile again", async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  const save = vi.spyOn(api, "saveProfile")
    .mockRejectedValueOnce(new ApiError("This profile was saved again.", "revision", 409, "revision_conflict", { revision: 4, profile: emptyProfile(4) }))
    .mockResolvedValueOnce({ ...emptyProfile(5), full_name: "Ada Lovelace", updated_at: savedAt });
  render(<ProfileEditor visible />);
  const name = await screen.findByLabelText("Full name");
  await user.type(name, "Ada Lovelace");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  expect(name).toHaveValue("Ada Lovelace");
  expect(get).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[1][0].revision).toBe(4);
  expect(save.mock.calls[1][0].full_name).toBe("Ada Lovelace");
});

test("a later save keeps this tab's address and the other tab's phone", async () => {
  const user = userEvent.setup();
  const loaded = { ...emptyProfile(1), full_name: "Mina Chen", phone: "510-555-0142" };
  const server = { ...loaded, revision: 2, phone: "510-555-0199", updated_at: savedAt };
  vi.spyOn(api, "getProfile").mockResolvedValue(loaded);
  const save = vi.spyOn(api, "saveProfile")
    .mockRejectedValueOnce(new ApiError("This profile was saved again.", "revision", 409, "revision_conflict", { revision: 2, profile: server }))
    .mockImplementation(async (body) => ({ ...emptyProfile(body.revision + 1), ...body, updated_at: savedAt }));
  render(<ProfileEditor visible />);
  const address = await screen.findByLabelText("Address");
  await user.type(address, "1 Telegraph Avenue");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  expect(address).toHaveValue("1 Telegraph Avenue");
  expect(screen.getByLabelText("Phone")).toHaveValue("510-555-0199");
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][0].revision).toBe(2);
  expect(save.mock.calls[1][0].address_line).toBe("1 Telegraph Avenue");
  expect(save.mock.calls[1][0].phone).toBe("510-555-0199");
  expect(save.mock.calls[1][0].full_name).toBe("Mina Chen");
});

test("the same field changed in both tabs asks before either value is saved", async () => {
  const user = userEvent.setup();
  const loaded = { ...emptyProfile(1), phone: "510-555-0142" };
  const server = { ...loaded, revision: 2, phone: "510-555-0199", updated_at: savedAt };
  vi.spyOn(api, "getProfile").mockResolvedValue(loaded);
  const save = vi.spyOn(api, "saveProfile")
    .mockRejectedValueOnce(new ApiError("This profile was saved again.", "revision", 409, "revision_conflict", { revision: 2, profile: server }))
    .mockImplementation(async (body) => ({ ...emptyProfile(body.revision + 1), ...body, updated_at: savedAt }));
  render(<ProfileEditor visible />);
  const phone = await screen.findByLabelText("Phone");
  await user.clear(phone);
  await user.type(phone, "510-555-0100");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Your edit: 510-555-0100")).toBeVisible();
  expect(screen.getByText("Saved value: 510-555-0199")).toBeVisible();
  expect(phone).toHaveValue("510-555-0100");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(save).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Use the saved Phone" }));
  expect(screen.getByLabelText("Phone")).toHaveValue("510-555-0199");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  expect(save.mock.calls[1][0].phone).toBe("510-555-0199");
  expect(save.mock.calls[1][0].revision).toBe(2);
});

test("reloading after a conflict replaces the form with the saved profile", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile")
    .mockResolvedValueOnce(emptyProfile())
    .mockResolvedValue({ ...emptyProfile(4), full_name: "Someone else" });
  vi.spyOn(api, "saveProfile").mockRejectedValue(new ApiError("This profile was saved again.", "revision", 409, "revision_conflict"));
  render(<ProfileEditor visible />);
  const name = await screen.findByLabelText("Full name");
  await user.type(name, "Ada Lovelace");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  await user.click(await screen.findByRole("button", { name: "Discard edits and reload" }));
  expect(await screen.findByText(/unsaved edits were discarded/)).toBeVisible();
  expect(screen.getByLabelText("Full name")).toHaveValue("Someone else");
});

test("a validation error is shown on the field and the typed value stays", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  vi.spyOn(api, "saveProfile")
    .mockRejectedValueOnce(new ApiError("Email: enter an email address.", "email", 422, "invalid_input"))
    .mockRejectedValueOnce(new ApiError("Gpa: too long.", "education.0.gpa", 422, "invalid_input"));
  render(<ProfileEditor visible />);
  const email = await screen.findByLabelText("Email");
  await user.type(email, "not-an-email");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findAllByText("Email: enter an email address.")).toHaveLength(2);
  expect(email).toHaveAttribute("aria-invalid", "true");
  expect(email).toHaveValue("not-an-email");
  await user.click(screen.getByRole("button", { name: "Add education" }));
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findAllByText("Gpa: too long.")).toHaveLength(2);
  expect(screen.getByLabelText("GPA")).toHaveAttribute("aria-invalid", "true");
});

test("a failed save keeps the edits and a load failure can be retried", async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(api, "getProfile")
    .mockRejectedValueOnce(new ApiError("Could not read the profile.", undefined, 503, "storage_unavailable"))
    .mockResolvedValueOnce(emptyProfile());
  render(<ProfileEditor visible />);
  expect(await screen.findByText("Could not read the profile.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByLabelText("Full name")).toBeVisible();
  expect(get).toHaveBeenCalledTimes(2);
  vi.spyOn(api, "saveProfile").mockRejectedValue(new ApiError("The disk is full."));
  await user.type(screen.getByLabelText("Full name"), "Ada");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("The disk is full.")).toBeVisible();
  expect(screen.getByLabelText("Full name")).toHaveValue("Ada");
});

test("leaving with unsaved edits asks first and can discard them", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  render(<ProfileEditor visible />);
  const name = await screen.findByLabelText("Full name");
  let left = false;
  guardProfileLeave(() => { left = true; });
  expect(left).toBe(true);
  left = false;
  await user.type(name, "Ada");
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  guardProfileLeave(() => { left = true; });
  expect(left).toBe(false);
  const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
  await user.click(within(dialog).getByRole("button", { name: "Stay" }));
  expect(name).toHaveValue("Ada");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  guardProfileLeave(() => { left = true; });
  await user.click(await screen.findByRole("button", { name: "Leave without saving" }));
  expect(left).toBe(true);
  expect(screen.getByLabelText("Full name")).toHaveValue("");
});

test("education and skill rows can be removed before saving", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
  const save = vi.spyOn(api, "saveProfile").mockImplementation(async (body) => ({ ...emptyProfile(body.revision + 1), ...body, updated_at: savedAt }));
  render(<ProfileEditor visible />);
  await screen.findByLabelText("Full name");
  await user.click(screen.getByRole("button", { name: "Add education" }));
  await user.click(screen.getByRole("button", { name: "Remove education 1" }));
  expect(screen.queryByLabelText("School")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add a skill" }));
  await user.type(screen.getByLabelText("Skill 1"), "   ");
  await user.type(screen.getByLabelText("Full name"), "Ada");
  await user.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByText("Profile saved.")).toBeVisible();
  expect(save.mock.calls[0][0].education).toEqual([]);
  expect(save.mock.calls[0][0].skills).toEqual([]);
});
