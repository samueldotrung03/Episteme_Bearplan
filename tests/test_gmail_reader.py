"""Reading one label from Gmail: which requests exist, and what is taken from a message."""
import base64
import inspect

import pytest

from backend.platform import gmail, google
from backend.platform.gmail import GmailReader, MailAuth
from tests.fake_mail import FakeGoogle, exchange, part, sign_in


@pytest.fixture
def box(monkeypatch):
    fake = FakeGoogle()
    monkeypatch.setattr(google, "_OPENER", fake)
    monkeypatch.setattr(google, "_post_form", exchange)
    sign_in("berkeley")
    return fake.boxes["berkeley"]


@pytest.fixture
def reader(box):
    return GmailReader(MailAuth("berkeley"))


def read(box, reader, body, **fields):
    box.add("m1", "Lab", body, **fields)
    return reader.message("m1", "Label_7")


def test_only_the_label_is_listed_with_get_requests(box, reader):
    box.add("m1", "Lab", "Text")
    box.add("m2", "Private", "Text", labels=("INBOX",))
    label = reader.label_id("bearplans")
    assert label == "Label_7" and reader.message_ids(label) == ["m1"]
    assert reader.message("m1", label).subject == "Lab"
    assert {method for method, _, _ in box.requests} == {"GET"}
    listed = next(query for _, path, query in box.requests if path == "messages")
    assert listed["labelIds"] == ["Label_7"] and listed["q"] == ["newer_than:30d"]


def test_a_message_without_the_label_is_refused(box, reader):
    assert read(box, reader, "Text", labels=("INBOX",)) is None


@pytest.mark.parametrize("labels, kept", [(("Label_7", "DRAFT"), False), (("Label_7", "SENT"), False), (("Label_7", "SENT", "INBOX"), True)])
def test_drafts_and_own_replies_are_skipped(box, reader, labels, kept):
    assert (read(box, reader, "Text", labels=labels) is not None) is kept


def test_nothing_but_the_four_reads_can_be_requested(reader):
    for path in ("messages/send", "messages/m1/modify", "drafts", "messages/m1/trash", "threads", "../x", "history"):
        with pytest.raises(ValueError):
            reader._get(path)
    source = inspect.getsource(gmail)
    assert "POST" not in source and "gmail.modify" not in source and "gmail.send" not in source


def test_plain_text_is_preferred_and_attachments_are_ignored(box, reader):
    body = {"mimeType": "multipart/mixed", "parts": [
        {"mimeType": "multipart/alternative", "parts": [part("Submit the lab"), part("<b>Submit the lab</b>", "text/html")]},
        part("secret file", filename="notes.txt")]}
    assert read(box, reader, body).text == "Submit the lab"


def test_html_becomes_text_without_code_or_quoted_replies(box, reader):
    page = ("<style>p{color:red}</style><p>Submit&nbsp;the lab</p><script>x()</script><div>By <b>Friday</b></div>"
            "<blockquote class='gmail_quote'>Old task</blockquote>")
    text = read(box, reader, part(page, "text/html")).text
    assert text.split("\n") == ["Submit the lab", "By Friday"]


def test_a_stub_plain_part_does_not_hide_the_real_email(box, reader):
    page = "<p>" + "Submit the lab report by Friday. " * 8 + "</p>"
    body = {"mimeType": "multipart/alternative", "parts": [part("View in browser"), part(page, "text/html")]}
    assert "Friday" in read(box, reader, body).text


def test_quoted_lines_are_dropped_and_forwards_kept(box, reader):
    assert read(box, reader, "New\n> Old\nOn Mon, Dec 21, 2026 Prof wrote:\n> Older").text == "New"
    assert "Submit" in read(box, reader, "FYI\n---------- Forwarded message ---------\nSubmit the lab").text


def test_other_charsets_and_broken_data_do_not_crash(box, reader):
    latin = {"mimeType": "text/plain", "headers": [{"name": "Content-Type", "value": 'text/plain; charset="iso-8859-1"'}],
             "body": {"data": base64.urlsafe_b64encode("Café due".encode("latin-1")).decode()}}
    assert read(box, reader, latin).text == "Café due"
    unknown = {**latin, "headers": [{"name": "Content-Type", "value": "text/plain; charset=nope"}]}
    assert "due" in read(box, reader, unknown).text
    assert read(box, reader, {"mimeType": "text/plain", "body": {"data": "%%%"}}).text == ""


def test_the_sender_and_subject_are_decoded(box, reader):
    box.add("m1", "=?utf-8?B?TGFiIMOp?=", "x", sender='"Prof, X" <Prof@Berkeley.EDU>')
    mail = reader.message("m1", "Label_7")
    assert mail.subject == "Lab é" and mail.sender == "prof@berkeley.edu"


@pytest.mark.parametrize("status, reason, code", [
    (403, "accessNotConfigured", "mail_api_off"), (403, "insufficientPermissions", "google_signin_expired"),
    (403, "rateLimitExceeded", "google_busy"), (429, "", "google_busy"), (500, "", "google_unavailable"), (401, "", "google_signin_expired")])
def test_refusals_have_their_own_codes(box, reader, status, reason, code):
    box.fail = (status, reason)
    with pytest.raises(google.GoogleUnavailable) as refused:
        reader.label_id("BearPlans")
    assert refused.value.code == code


def test_a_message_deleted_meanwhile_is_skipped(box, reader):
    box.fail = (404, "notFound")
    assert reader.message("gone", "Label_7") is None


@pytest.mark.parametrize("mailbox, address, accepted", [
    ("berkeley", "a@berkeley.edu", True), ("berkeley", "a@cs.berkeley.edu", True), ("berkeley", "a@gmail.com", False),
    ("berkeley", "a@notberkeley.edu", False), ("personal", "a@gmail.com", True), ("personal", "a@berkeley.edu", False)])
def test_each_place_accepts_only_its_own_kind_of_mailbox(monkeypatch, mailbox, address, accepted):
    fake = FakeGoogle()
    fake.boxes[mailbox].address = address
    monkeypatch.setattr(google, "_OPENER", fake)
    auth = MailAuth(mailbox)
    if accepted:
        assert auth.verify(f"access-{mailbox}")["address"] == address
    else:
        with pytest.raises(google.GoogleUnavailable) as refused:
            auth.verify(f"access-{mailbox}")
        assert refused.value.code == "mail_wrong_mailbox" and address not in refused.value.message


def test_mail_and_calendar_sign_ins_are_separate_files(box):
    assert MailAuth("berkeley").connected() and not MailAuth("personal").connected()
    assert not google.GoogleAuth().connected()
    assert google.token_file() != gmail.mail_token_file("berkeley") and google.client_file() != gmail.mail_client_file()
    assert MailAuth.scopes == ("https://www.googleapis.com/auth/gmail.readonly",)
