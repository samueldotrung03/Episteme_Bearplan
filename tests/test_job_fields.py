"""Deterministic Greenhouse and Lever field mapping. No model."""

from backend.domain.job_fields import plan_fill, question_score

PROFILE = {
    "full_name": "Ada Lovelace",
    "preferred_name": "Ada",
    "first_name": "",
    "last_name": "",
    "pronouns": "she/her",
    "email": "ada@example.com",
    "phone": "510-555-0100",
    "address_line": "1 Analytical Engine Way",
    "city": "Berkeley",
    "region": "CA",
    "postal_code": "94704",
    "country": "United States",
    "linkedin_url": "https://www.linkedin.com/in/ada",
    "github_url": "https://github.com/ada",
    "portfolio_url": "",
    "other_urls": ["https://ada.example"],
    "work_authorization": "US citizen",
    "requires_sponsorship": False,
    "willing_to_relocate": False,
    "earliest_start_date": "2026-06-01",
    "education": [
        {
            "school": "Oxford", "degree": "B.A.", "major": "Mathematics", "gpa": "3.40",
            "start_date": "2018-09-01", "end_date": "2022-05-15",
        },
        {
            "school": "University of California, Berkeley", "degree": "B.S.", "major": "Computer Science",
            "gpa": "3.85", "start_date": "2023-08-01", "end_date": "",
        },
    ],
    "experience": [
        {
            "company": "Analytical Engines", "title": "Researcher", "location": "London",
            "start_date": "2020-01-01", "end_date": "2022-12-01", "summary": "Difference engine.",
        },
        {
            "company": "Bear Plans", "title": "Engineer", "location": "Berkeley",
            "start_date": "2024-01-01", "end_date": "", "summary": "Local planning.",
        },
    ],
    "skills": ["Python", "C++"],
    "resume_text": "Ada Lovelace builds local software.",
}

ANSWERS = [
    {"id": "ans-company", "question": "Why this company?", "answer": "I want to build local tools."},
    {"id": "ans-email", "question": "Email", "answer": "wrong@example.com"},
    {"id": "ans-industry", "question": "Why this industry?", "answer": "I like software."},
    {"id": "ans-gender", "question": "Gender", "answer": "Female"},
]


def field(field_id, label, kind="text", **extra):
    item = {
        "field_id": field_id, "label": label, "type": kind, "required": True,
        "options": extra.pop("options", []),
    }
    item.update(extra)
    return item


def fill(fields, profile=None, answers=None):
    results = plan_fill(profile if profile is not None else PROFILE, answers if answers is not None else ANSWERS, fields)
    return {item["field_id"]: item for item in results}


def test_greenhouse_labels_map_to_profile_facts():
    mapped = fill([
        field("first", "First Name"),
        field("last", "Legal last name"),
        field("email", "E-mail address", "email"),
        field("phone", "Phone", "tel"),
        field("linkedin", "LinkedIn Profile", "url"),
        field("website", "Website", "url"),
        field("github", "GitHub URL", "url"),
        field("auth", "Are you legally authorized to work in the United States?", "select", options=["Yes", "No"]),
        field("sponsor", "Will you now or in the future require sponsorship for employment visa status?", "radio",
              options=["Yes", "No", "I prefer not to say"]),
        field("school", "School"),
        field("degree", "Degree", "select", options=["High School", "Bachelor's", "Bachelor of Science", "Master's", "Doctorate"]),
        field("major", "Discipline"),
        field("gpa", "GPA", "number"),
        field("grad", "Graduation date", "date"),
        field("company", "Current company"),
        field("title", "Current title"),
        field("start", "Earliest start date", "date"),
        field("relocate", "Are you willing to relocate?", "checkbox"),
        field("city", "City"),
        field("resume", "Resume", "textarea"),
    ])
    assert mapped["first"]["value"] == "Ada" and mapped["first"]["matched_key"] == "first_name"
    assert mapped["last"]["value"] == "Lovelace" and mapped["last"]["source"] == "profile"
    assert mapped["email"]["value"] == "ada@example.com"
    assert mapped["email"]["source"] == "profile"  # profile wins over the saved "Email" answer
    assert mapped["phone"]["value"] == "510-555-0100"
    assert mapped["linkedin"]["value"] == "https://www.linkedin.com/in/ada"
    assert mapped["website"]["value"] == "https://ada.example"
    assert mapped["website"]["matched_key"] == "other_urls"
    assert mapped["github"]["matched_key"] == "github_url"
    assert mapped["auth"]["value"] == "Yes"
    assert mapped["sponsor"]["value"] == "No" and mapped["sponsor"]["matched_key"] == "requires_sponsorship"
    assert mapped["school"]["value"] == "University of California, Berkeley"
    assert mapped["school"]["matched_key"] == "education.school"
    assert mapped["degree"]["value"] == "Bachelor of Science"
    assert mapped["major"]["value"] == "Computer Science" and mapped["major"]["matched_key"] == "education.major"
    assert mapped["gpa"]["value"] == "3.85" and mapped["gpa"]["matched_key"] == "education.gpa"
    assert mapped["grad"]["value"] is None and mapped["grad"]["note"] == "Not in your profile"
    assert mapped["grad"]["needs_ai"] is False
    assert mapped["company"]["value"] == "Bear Plans" and mapped["company"]["matched_key"] == "experience.company"
    assert mapped["title"]["value"] == "Engineer"
    assert mapped["start"]["value"] == "2026-06-01"
    assert mapped["relocate"]["value"] is False
    assert mapped["city"]["value"] == "Berkeley"
    assert mapped["resume"]["value"] == "Ada Lovelace builds local software."
    assert all(item["needs_ai"] is False for item in mapped.values())


def test_lever_labels_and_completed_education():
    completed = dict(PROFILE)
    completed["education"] = [PROFILE["education"][0]]
    completed["portfolio_url"] = "https://ada.example/work"
    mapped = fill([
        field("name", "Full name"),
        field("location", "Current location"),
        field("workloc", "Office location"),
        field("portfolio", "Portfolio URL", "url"),
        field("org", "Current employer"),
        field("gpa", "GPA", "select", options=["Below 3.0", "3.0 - 3.49", "3.5 - 4.0"]),
        field("grad", "Graduation date", "text"),
        field("degree", "Degree", "select", options=["Associate's", "Bachelor's", "Master's"]),
        field("hear", "How did you hear about this job?", "text"),
    ], profile=completed)
    assert mapped["name"]["value"] == "Ada Lovelace" and mapped["name"]["matched_key"] == "full_name"
    assert mapped["location"]["value"] == "Berkeley, CA" and mapped["location"]["matched_key"] == "location"
    assert mapped["workloc"]["value"] == "Berkeley" and mapped["workloc"]["matched_key"] == "experience.location"
    assert mapped["portfolio"]["value"] == "https://ada.example/work"
    assert mapped["portfolio"]["matched_key"] == "portfolio_url"
    assert mapped["org"]["value"] == "Bear Plans"
    assert mapped["gpa"]["value"] == "3.0 - 3.49"
    assert mapped["grad"]["value"] == "2022-05-15"
    assert mapped["degree"]["value"] == "Bachelor's"
    assert mapped["hear"]["value"] is None and mapped["hear"]["needs_ai"] is True


def test_open_questions_do_not_copy_a_mentioned_fact():
    mapped = fill([
        field("why", "Why this company?", "textarea"),
        field("industry", "Why this industry?", "textarea"),
        field("role", "Why are you interested in this role?", "textarea"),
        field("school", "What school did you attend?"),
        field("essay", "Describe your favorite class.", "textarea"),
    ])
    assert mapped["why"]["source"] == "saved_answer"
    assert mapped["why"]["value"] == "I want to build local tools."
    assert mapped["why"]["matched_key"] == "ans-company"
    assert mapped["why"]["value"] != "Bear Plans"
    assert mapped["industry"]["source"] == "saved_answer"
    assert mapped["industry"]["value"] == "I like software."
    assert mapped["role"]["needs_ai"] is True and mapped["role"]["source"] == "none"
    assert mapped["school"]["value"] == "University of California, Berkeley"
    assert mapped["essay"]["needs_ai"] is True


def test_saved_answer_threshold_rejects_near_misses():
    assert question_score("Why this company?", "Why this company?") == 1
    assert question_score("Why this company?", "Why this industry?") < 0.9
    assert question_score("School", "What school did you attend?") == 0
    mapped = fill([field("industry", "Why this industry?", "textarea")], answers=[ANSWERS[0]])
    assert mapped["industry"]["source"] == "none" and mapped["industry"]["needs_ai"] is True


def test_eeo_and_files_are_never_filled():
    mapped = fill([
        field("gender", "Gender", "select", options=["Female", "Male", "Decline"]),
        field("race", "Race", "select", options=["White", "Asian", "Decline to self-identify"]),
        field("veteran", "Veteran status", "radio", options=["I am a veteran", "I am not a veteran"]),
        field("disability", "Disability status", "select", options=["Yes", "No", "I don't wish to answer"]),
        field("eeo", "Voluntary Self-Identification"),
        field("origin", "National origin"),
        field("resume", "Resume/CV", "file"),
        field("coverfile", "Cover letter", "file"),
        field("namedfile", "First Name", "file"),
        field("pronouns", "Pronouns"),
    ])
    for key in ("gender", "race", "veteran", "disability", "eeo", "origin"):
        assert mapped[key]["value"] is None
        assert mapped[key]["note"] == "Answer yourself"
        assert mapped[key]["needs_ai"] is False
        assert mapped[key]["source"] == "none"
    for key in ("resume", "coverfile", "namedfile"):
        assert mapped[key]["value"] is None and mapped[key]["note"] == "Attach manually"
    assert mapped["pronouns"]["value"] == "she/her"
    assert mapped["pronouns"]["note"] is None


def test_select_matching_sponsorship_degree_gpa_and_h1b():
    h1b = dict(PROFILE, work_authorization="H-1B")
    mapped = fill([
        field("sponsor", "Will you now or in the future require sponsorship to work in the United States?", "select",
              options=["Yes", "No"]),
        field("auth", "Work authorization", "select", options=["Yes", "No"]),
        field("degree", "Degree", "select", options=["Bachelor of Arts", "Bachelor of Science", "Master of Science"]),
        field("gpa", "Grade point average", "select", options=["3.5 - 4.0", "3.0 - 3.5", "Below 3.0"]),
        field("skills", "Skills", "checkbox", options=["C", "C++", "Python", "Rust"]),
        field("company", "Company", "select", options=["Analytical Engines", "Bear Plans", "Other"]),
        field("empty", "Preferred name"),
    ])
    refused = fill([
        field("auth", "Are you legally authorized to work in the United States?", "select", options=["Yes", "No"]),
    ], profile=h1b)
    assert mapped["sponsor"]["value"] == "No"
    assert mapped["auth"]["value"] == "Yes"
    assert refused["auth"]["value"] is None and refused["auth"]["note"] == "No matching choice"
    assert mapped["degree"]["value"] == "Bachelor of Science"
    assert mapped["gpa"]["value"] == "3.5 - 4.0"
    assert mapped["skills"]["value"] == ["C++", "Python"]
    assert "C" not in mapped["skills"]["value"]
    assert mapped["company"]["value"] == "Bear Plans"
    cleared = dict(PROFILE, preferred_name="")
    assert fill([field("nick", "Preferred name")], profile=cleared)["nick"]["note"] == "Not in your profile"
    assert fill([field("nick", "Preferred name")], profile=cleared)["nick"]["needs_ai"] is False


def test_checkbox_groups_consent_and_unrecognized_text():
    mapped = fill([
        field("move", "Willing to relocate?", "checkbox", options=["Yes", "No"]),
        field("agree", "I agree to the privacy policy", "checkbox"),
        field("certify", "I certify that this application is accurate", "checkbox"),
        field("cover", "Cover letter", "textarea"),
        field("schoolstart", "School start date", "date"),
        field("auto", "", "text", autocomplete="given-name"),
        field("typed", "", "email"),
        field("short", "Email", max_length=6),
    ])
    assert mapped["move"]["value"] == ["No"]
    assert mapped["agree"]["value"] is None and mapped["agree"]["note"] is None and mapped["agree"]["needs_ai"] is False
    assert mapped["certify"]["value"] is None
    assert mapped["cover"]["needs_ai"] is True and mapped["cover"]["source"] == "none"
    assert mapped["schoolstart"]["value"] is None
    assert mapped["schoolstart"]["matched_key"] is None
    assert mapped["auto"]["value"] == "Ada" and mapped["auto"]["matched_key"] == "first_name"
    assert mapped["typed"]["value"] == "ada@example.com"
    assert mapped["short"]["value"] == "ada@ex"


def test_missing_profile_facts_are_not_invented():
    mapped = fill([
        field("first", "First Name"),
        field("sponsor", "Require sponsorship?", "select", options=["Yes", "No"]),
        field("why", "Tell us about a project you led.", "textarea"),
    ], profile={
        "full_name": "", "first_name": "", "last_name": "", "requires_sponsorship": None,
        "education": [], "experience": [], "skills": [], "other_urls": [],
    }, answers=[])
    assert mapped["first"]["value"] is None and mapped["first"]["note"] == "Not in your profile"
    assert mapped["first"]["needs_ai"] is False
    assert mapped["sponsor"]["note"] == "Not in your profile"
    assert mapped["why"]["needs_ai"] is True and mapped["why"]["value"] is None


def test_same_day_inputs_are_stable():
    fields = [field("email", "Email"), field("why", "Why this company?", "textarea")]
    assert plan_fill(PROFILE, ANSWERS, fields) == plan_fill(PROFILE, ANSWERS, fields)
