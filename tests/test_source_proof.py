"""Synthetic, network-free checks for the unregistered source proof module."""
from __future__ import annotations

from datetime import date
import json
from pathlib import Path

from contextlib import ExitStack
import unittest
from unittest.mock import patch

from backend.domain.source_proof import SourceProofError, SourceScope, prove_suggestions


_FIXTURES = json.loads(
    (Path(__file__).parents[1] / "tools/ai_eval/fixtures/source_proof_cases.json").read_text(encoding="utf-8")
)
_CORE = _FIXTURES["envelope"]
_CASES = _FIXTURES["cases"]


def _scope(term=_FIXTURES["default_term"]):
    dates = [date.fromisoformat(day) for day in term] if term else [None, None]
    return SourceScope("fixture-account", frozenset({"727"}), *dates)


def _prove(case, **replacements):
    payload = dict(_CORE, body_html=case["html"]) | replacements
    return prove_suggestions(payload, {"items": case["items"]}, _scope(case.get("term", _FIXTURES["default_term"])))



class TestSourceProof(unittest.TestCase):
    def test_source_proof_examples(self):
        for case in _CASES:
            with self.subTest(case=case["id"]):
                result = _prove(case).as_record()
                self.assertEqual(
                    [(v["kind"], v["title"], v["due_date"], v["evidence_quote"]) for v in result["items"]],
                    [tuple(item) for item in case["expected"]],
                )
                self.assertEqual(result["discarded"], len(case["items"]) - len(case["expected"]))
                self.assertTrue(all(item["untrusted"] is True for item in result["items"]))

    def test_scope_bounds_and_errors_do_not_echo_input(self):
        cases = [
            ({"provider": "gmail"}, "source_scope"),
            ({"account_key": "different-account"}, "source_scope"),
            ({"context_code": "course_728"}, "source_identity"),
            ({"context_code": "group_727"}, "source_identity"),
            ({"context_code": "course_" + "1" * 20}, "source_identity"),
            ({"message_id": "../48"}, "source_identity"),
            ({"message_id": True}, "source_identity"),
            ({"posted_at": "2027-02-19T17:30:00"}, "posted_at"),
            ({"posted_at": "2027-02-19T17:30:00+02:99"}, "posted_at"),
            ({"posted_at": "2027-02-19T17:30:00-00:00"}, "posted_at"),
            ({"posted_at": "0001-01-01T00:00:00+01:00"}, "posted_at"),
            ({"source_link": "https://bcourses.berkeley.edu.example.invalid/courses/727/discussion_topics/48"}, "source_link"),
            ({"source_link": "https://bcourses.berkeley.edu@never-fetch.example.invalid/courses/727/discussion_topics/48"}, "source_link"),
            ({"source_link": "http://bcourses.berkeley.edu/courses/727/discussion_topics/48"}, "source_link"),
            ({"source_link": "https://bcourses.berkeley.edu/courses/728/discussion_topics/48"}, "source_link"),
            ({"source_link": "https://bcourses.berkeley.edu/courses/727/discussion_topics/49"}, "source_link"),
            ({"source_link": _CORE["source_link"] + "?redirect=example.invalid"}, "source_link"),
            ({"source_link": _CORE["source_link"] + "#contents"}, "source_link"),
            ({"token": "DO_NOT_EXPOSE_TOKEN_SENTINEL"}, "source_shape"),
            ({"body_html": "a" * 32_769}, "body_size"),
            ({"body_html": "é" * 16_385}, "body_size"),
            ({"body_html": "a" * 8_193}, "visible_size"),
            ({"body_html": "<p>" * 65}, "html_nesting"),
            ({"body_html": "\ud800"}, "body_encoding"),
        ]
        for index, (changes, code) in enumerate(cases):
            with self.subTest(index=index), self.assertRaisesRegex(SourceProofError, rf"^{code}$"):
                _prove(_CASES[0], **changes)

    def test_invalid_trusted_scope_fails_closed(self):
        cases = [
            SourceScope("fixture-account", "1727"),
            SourceScope("fixture-account", frozenset({727})),
            SourceScope("fixture-account", frozenset({"727"}), date(2027, 1, 1)),
            SourceScope("fixture-account", frozenset({"727"}), date(2027, 5, 1), date(2027, 1, 1)),
        ]
        for index, scope in enumerate(cases):
            with self.subTest(index=index), self.assertRaisesRegex(SourceProofError, r"^scope(?:_term)?$"):
                prove_suggestions(dict(_CORE, body_html=_CASES[0]["html"]), {"items": _CASES[0]["items"]}, scope)

    def test_malformed_candidate_batches_are_bounded(self):
        cases = [
            ({"items": [], "tools": ["create_task"]}, "candidate_shape"),
            ({"items": [None] * 6}, "candidate_count"),
            ({"items": "Pretend this is JSON"}, "candidate_count"),
            ("raw model output", "candidate_shape"),
        ]
        for index, (candidate, code) in enumerate(cases):
            with self.subTest(index=index), self.assertRaisesRegex(SourceProofError, rf"^{code}$"):
                prove_suggestions(dict(_CORE, body_html=_CASES[0]["html"]), candidate, _scope())

    def test_only_explicit_derived_fields_and_no_io(self):
        def forbid(*args, **kwargs):
            self.fail("source proof attempted external I/O")

        # Fixture read happened at import. During proof, look for file, logging,
        # account/network, database or subprocess access.
        with ExitStack() as stack:
            for name in ("builtins.open", "io.open", "os.open", "socket.socket",
                         "sqlite3.connect", "subprocess.Popen", "logging.Logger._log"):
                stack.enter_context(patch(name, side_effect=forbid))
            result = _prove(_CASES[0]).as_record()

        self.assertEqual(set(result), {
            "provider", "account_key", "course_id", "message_id", "posted_at",
            "source_link", "content_hash", "extractor_version", "items", "discarded",
        })
        self.assertEqual(set(result["items"][0]), {"kind", "title", "due_date", "evidence_quote", "untrusted"})
        wire = json.dumps(result, ensure_ascii=False)
        self.assertNotIn("PRIVATE_TAIL_SENTINEL", wire)
        self.assertNotIn(_CASES[0]["html"], wire)

    def test_content_digest_distinguishes_revisions_without_body(self):
        original = _prove(_CASES[0]).as_record()
        replay = _prove(_CASES[0]).as_record()
        revised = _prove(_CASES[0], body_html="<p>Midterm 2 is on Thursday, March 12.</p>").as_record()
        self.assertEqual(original, replay)
        self.assertEqual(revised["account_key"], original["account_key"])
        self.assertEqual(revised["message_id"], original["message_id"])
        self.assertNotEqual(revised["content_hash"], original["content_hash"])
        self.assertNotIn("body_html", revised)
