"""The Gmail access test, against a pretend Google. No network and no real mail."""
import io
import json
import threading
import urllib.error
import urllib.parse
import urllib.request

import pytest

from backend.platform import google
from tools import gmail_spike as spike

CLIENT = {"installed": {"client_id": "x.apps.googleusercontent.com", "client_secret": "CLIENT-SECRET",
                        "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token"}}
LABELS = [{"id": "INBOX", "name": "INBOX", "type": "system"}, {"id": "Label_2", "name": "Work", "type": "user"},
          {"id": "Label_1", "name": "BearPlans", "type": "user"}]


class Google:
    """Answers the test's requests and remembers each one."""

    def __init__(self, address="me@gmail.com", labels=LABELS, scope=spike.SCOPE, pages=1):
        self.address, self.labels, self.scope, self.pages, self.seen, self.fail = address, labels, scope, pages, [], None
        self.cancelled = []

    def open(self, request, timeout):
        url = urllib.parse.urlsplit(request.full_url)
        self.seen.append((request.get_method(), url.netloc, url.path, urllib.parse.parse_qs(url.query)))
        if url.netloc == "oauth2.googleapis.com":
            body = {"access_token": "ACCESS", "refresh_token": "REFRESH", "scope": self.scope}
        elif self.fail:
            raise urllib.error.HTTPError(request.full_url, 403, "no", {}, io.BytesIO(json.dumps({"error": {"errors": [{"reason": self.fail}]}}).encode()))
        else:
            name = url.path.removeprefix("/gmail/v1/users/me/")
            body = {"profile": {"emailAddress": self.address}, "labels": {"labels": self.labels},
                    "labels/Label_1": {"messagesTotal": 12}, "messages": {"messages": [{"id": "a"}, {"id": "b"}]}}[name]
            if name == "messages" and self.pages > 1:
                self.pages -= 1
                body = {**body, "nextPageToken": "next"}
        response = io.BytesIO(json.dumps(body).encode())
        response.status = 200
        return response


@pytest.fixture
def run(monkeypatch, tmp_path, capsys):
    path = tmp_path / "client.json"
    path.write_text(json.dumps(CLIENT))

    def go(fake, mailbox="personal", answer="1", reply=None):
        def browser(url):
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
            assert query["scope"] == [spike.SCOPE] and query["code_challenge_method"] == ["S256"]
            fields = reply or {"code": "CODE", "state": query["state"][0]}
            fields = {key: query["state"][0] if value == "STATE" else value for key, value in fields.items()}
            target = query["redirect_uri"][0] + "/?" + urllib.parse.urlencode(fields)
            threading.Thread(target=lambda: urllib.request.urlopen(target, timeout=5).read(), daemon=True).start()
        monkeypatch.setattr(google, "_OPENER", fake)
        monkeypatch.setattr(google, "revoke_token", lambda token: fake.cancelled.append(token) or True)
        monkeypatch.setattr(spike.sign_in, "__defaults__", (browser, 5))
        monkeypatch.setattr(spike.check, "__defaults__", (lambda prompt: answer,))
        before = sorted(tmp_path.iterdir())
        code = spike.main([mailbox, str(path)])
        assert sorted(tmp_path.iterdir()) == before, "nothing may be saved"
        out = capsys.readouterr().out
        for secret in ("ACCESS", "REFRESH", "CLIENT-SECRET", "me@"):
            assert secret not in out
        return code, out
    return go


def test_counts_one_label_reads_no_mail_and_cancels_access(run):
    fake = Google()
    code, out = run(fake)
    assert code == 0 and "1. BearPlans" in out and "INBOX" not in out
    assert "under this label: 12" in out and "last 7 days: 2" in out and "personal works" in out and "was cancelled" in out
    gmail = [seen for seen in fake.seen if seen[1] == "gmail.googleapis.com"]
    assert {seen[0] for seen in gmail} == {"GET"}
    assert [seen[2].rpartition("/me/")[2] for seen in gmail] == ["profile", "labels", "labels/Label_1", "messages"]
    assert gmail[-1][3]["labelIds"] == ["Label_1"] and gmail[-1][3]["fields"] == ["messages/id,nextPageToken"]
    assert fake.cancelled == ["REFRESH"]


def test_berkeley_and_pages(run):
    code, out = run(Google("me@berkeley.edu", pages=3), "berkeley")
    assert code == 0 and "last 7 days: 6" in out
    assert "last 7 days: 8 or more" in run(Google(pages=99))[1]


@pytest.mark.parametrize("fake, mailbox, answer, words", [
    (Google("me@gmail.com"), "berkeley", "1", "not the berkeley mailbox"),
    (Google("me@notberkeley.edu"), "berkeley", "1", "not the berkeley mailbox"),
    (Google(labels=LABELS[:1]), "personal", "1", "no labels of your own"),
    (Google(scope="openid"), "personal", "1", "tick the Gmail box"),
    (Google(), "personal", "9", "not a number in the list"),
    (Google(), "personal", "²", "not a number in the list"),
])
def test_failures_are_plain_and_still_cancel_access(run, fake, mailbox, answer, words):
    code, out = run(fake, mailbox, answer)
    assert code == 1 and words in out and fake.cancelled == ["REFRESH"]


def test_gmail_api_off_and_blocked(run):
    for reason, words in (("accessNotConfigured", "not turned on"), ("domainPolicy", "HTTP 403 domainPolicy"), ("<b>x", "(HTTP 403).")):
        fake = Google()
        fake.fail = reason
        assert words in run(fake)[1]


def test_google_refusing_the_sign_in_is_named(run):
    fake = Google()
    code, out = run(fake, reply={"error": "admin_policy_enforced", "state": "STATE"})
    assert code == 1 and "admin_policy_enforced" in out and not fake.seen


def test_only_the_listed_requests_are_possible():
    for path in ("messages/abc", "messages/send", "labels/../messages/abc", "drafts", "settings/filters", "threads"):
        with pytest.raises(spike.SpikeError):
            spike.get("token", path)


def test_wrong_files_are_explained(tmp_path):
    for text in ("not json", "[]", json.dumps({"web": {}})):
        path = tmp_path / "f.json"
        path.write_text(text)
        with pytest.raises(spike.SpikeError):
            spike.load_client(path)
    with pytest.raises(spike.SpikeError, match="no file"):
        spike.load_client(tmp_path / "missing.json")
