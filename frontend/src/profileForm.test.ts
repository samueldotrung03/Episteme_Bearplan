import { emptyEducation, emptyProfile, normalizeProfile, profileIsBlank, profileSaveBody, rebaseProfile } from "./profileForm";

test("normalizeProfile fills missing fields and keeps a partial education row", () => {
  const profile = normalizeProfile({ revision: 2, email: "ada@example.com", education: [{ school: "London" }], requires_sponsorship: false });
  expect(profile.revision).toBe(2);
  expect(profile.email).toBe("ada@example.com");
  expect(profile.full_name).toBe("");
  expect(profile.requires_sponsorship).toBe(false);
  expect(profile.willing_to_relocate).toBeNull();
  expect(profile.education).toEqual([{ ...emptyEducation(), school: "London" }]);
  expect(profileIsBlank(profile)).toBe(false);
  expect(profileIsBlank(emptyProfile())).toBe(true);
});

test("profileSaveBody omits the server timestamp and blank repeatable rows", () => {
  const profile = emptyProfile(1);
  profile.full_name = "Ada Lovelace";
  profile.skills = ["Mathematics", "  ", ""];
  profile.other_urls = [" https://example.com "];
  profile.education = [emptyEducation(), { ...emptyEducation(), school: "London" }];
  profile.experience = [emptyExperienceBlank()];
  profile.updated_at = "2026-12-07T00:00:00Z";
  const body = profileSaveBody(profile);
  expect(body).not.toHaveProperty("updated_at");
  expect(body.revision).toBe(1);
  expect(body.skills).toEqual(["Mathematics"]);
  expect(body.other_urls).toEqual(["https://example.com"]);
  expect(body.education).toEqual([{ ...emptyEducation(), school: "London" }]);
  expect(body.experience).toEqual([]);
  expect(body.full_name).toBe("Ada Lovelace");
});

test("rebase keeps each tab's own field and lists a field both tabs changed", () => {
  const base = { ...emptyProfile(1), full_name: "Mina Chen", phone: "510-555-0142", address_line: "1 Telegraph Avenue" };
  const draft = { ...base, address_line: "2 Telegraph Avenue", phone: "510-555-0100" };
  const server = { ...base, revision: 2, phone: "510-555-0199", city: "Oakland" };
  const { merged, conflicts } = rebaseProfile(base, draft, server);
  expect(merged.address_line).toBe("2 Telegraph Avenue");
  expect(merged.phone).toBe("510-555-0100");
  expect(merged.city).toBe("Oakland");
  expect(merged.full_name).toBe("Mina Chen");
  expect(merged.revision).toBe(2);
  expect(conflicts.map((item) => item.key)).toEqual(["phone"]);
  expect(conflicts[0].mineText).toBe("510-555-0100");
  expect(conflicts[0].savedText).toBe("510-555-0199");
});

function emptyExperienceBlank() {
  return { company: "  ", title: "", location: "", start_date: "", end_date: "", summary: "" };
}
