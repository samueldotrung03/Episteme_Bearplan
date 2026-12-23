"""The real service with a pretend Gmail behind it: python -m tests.mail_service --port N --no-browser.

For browser tests and for looking at morning email without a mailbox. Every email is made
up. The model is pretend too, unless MAIL_REAL_MODEL is set, which uses the local Ollama.
"""
import json
import os
from datetime import UTC, datetime, timedelta

import backend.app
from backend.__main__ import main
from backend.platform import google
from tests.fake_mail import FakeGoogle, FakeModel, exchange

NOW = datetime.now(UTC)
LAB = "Hi everyone,\n\nPlease submit the lab 3 report by tomorrow at 11:59pm on the course site.\n\nOffice hours are unchanged.\nCourse staff"
AID = "We are missing your signed verification form. Please upload the verification form in the portal."
ANSWERS = {
    "lab 3 report": [{"title": "Submit the lab 3 report", "quote": "Please submit the lab 3 report by tomorrow at 11:59pm", "date_text": "tomorrow"}],
    "verification form": [{"title": "Upload the verification form", "quote": "Please upload the verification form in the portal.", "date_text": ""}],
}


def pretend() -> None:
    fake = FakeGoogle()
    fake.boxes["berkeley"].add("m1", "Lab 3 is out", LAB, when=NOW - timedelta(minutes=5), header_id="<lab3@course>")
    fake.boxes["berkeley"].add("m2", "Room change", "This week's section meets in Room 105.", when=NOW - timedelta(minutes=4))
    fake.boxes["personal"].add("p1", "Lab 3 is out", LAB, when=NOW - timedelta(minutes=5), header_id="<lab3@course>")
    fake.boxes["personal"].add("p2", "Documents missing", AID, when=NOW - timedelta(minutes=3), sender="Aid office <aid@example.edu>")
    google._OPENER = fake
    google._post_form = exchange
    google.revoke_token = lambda token: True
    if not os.environ.get("MAIL_REAL_MODEL"):
        backend.app.OllamaProvider = lambda: FakeModel(json.loads(json.dumps(ANSWERS)))


if __name__ == "__main__":
    pretend()
    raise SystemExit(main())
