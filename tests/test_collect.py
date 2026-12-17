"""scripts/collect.py のオフラインのテスト（ネットワークを使わない）。
使い方: python3 -m unittest discover tests"""
import json, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import collect  # noqa: E402

# AISafety.com API（/api/v1/training）の実際の応答の形（2026-12-17 に確認）を縮めたもの
TRAINING = {"data": [
    {"id": "recA", "name": "Open Fellowship", "description": "d", "url": "https://example.org/a", "type": ["Fellowship"],
     "location": "London, UK", "mode": "In person", "focus": ["Technical", "Governance"], "entryBar": "Mid",
     "timeCommitment": "Full-time", "stipend": "Stipend included", "logo": "https://x/y.png", "lengthBucket": "1–3 months",
     "startDate": "2099-02-01", "startDateApprox": None, "endDate": "2099-04-01", "applicationStatus": "Open",
     "applicationsClose": "2099-01-10", "notYetOpen": False, "recurring": False},
    {"id": "recB", "name": "Not yet open", "description": "d", "url": "https://example.org/b", "type": ["Bootcamp"],
     "location": "", "mode": "Online", "focus": ["General"], "applicationStatus": "Closed", "applicationsClose": None,
     "notYetOpen": True, "startDate": "2099-06-01", "endDate": "2099-09-01"},
    {"id": "recC", "name": "Finished", "description": "d", "url": "https://example.org/c", "type": ["Fellowship"],
     "applicationStatus": "Closed", "notYetOpen": False, "startDate": "2000-01-01", "endDate": "2000-02-01"},
    {"id": "recD", "name": "Bad URL", "url": "javascript:alert(1)", "type": ["Fellowship"], "applicationStatus": "Open"},
], "meta": {"count": 4, "license": "CC-BY-4.0", "attribution": "AISafety.com", "generatedAt": "2026-12-17T00:00:00Z"}}

COURSES = {"data": [
    {"id": "rec1", "name": "AI Safety Atlas", "description": "Textbook", "category": "Technical alignment, Governance",
     "courseType": "Curriculum", "organizer": "CeSIA", "url": "https://ai-safety-atlas.com/", "featured": None, "featuredTagline": None},
    {"id": "rec2", "name": "AI Risk Fundamentals", "description": "Intro", "category": "General intro",
     "courseType": "Curriculum", "organizer": "Lens Academy", "url": "https://lensacademy.org/", "featured": "2",
     "featuredTagline": "Recommended introductory course"},
], "meta": {"count": 2, "license": "CC-BY-4.0"}}

# /api/v1/events と /api/v1/organizations の形（2026-12-17 に確認）
EVENTS = {"data": [
    {"id": "e1", "name": "Future Workshop", "url": "https://luma.com/x", "type": ["Workshop"], "mode": "Online",
     "startDate": "2099-01-10", "endDate": "2099-01-10", "host": "Host", "cost": ["Free"],
     "applicationStatus": "Open", "applicationsClose": "2099-01-09", "notYetOpen": False, "deadlineType": "Register"},
    {"id": "e2", "name": "Past Conference", "url": "https://example.org/p", "type": ["Conference"],
     "startDate": "2000-01-01", "endDate": "2000-01-02", "applicationStatus": "Closed", "notYetOpen": False},
], "meta": {"count": 2, "license": "CC-BY-4.0"}}

ORGS = {"data": [
    {"id": "o1", "title": "Redwood Research", "shortName": "Redwood Research", "description": "AI control",
     "category": "Empirical research", "status": "Active", "link": "https://www.redwoodresearch.org/", "scale": "Large"},
    {"id": "o2", "title": "Old Bootcamp", "shortName": "OB", "description": "d", "category": "Training and education, Funding",
     "status": "Inactive", "link": "https://example.org/ob", "scale": "Small"},
], "meta": {"count": 2, "license": "CC-BY-4.0"}}

# /api/v1/funding の形（2026-12-17 に確認）
FUNDING = {"data": [
    {"id": "g1", "name": "Rolling Fund", "url": "https://example.org/r", "type": "Fund",
     "applicationStatus": "Applications open", "acceptingApplications": "Applications on a rolling basis", "deadline": None,
     "whoCanApply": ["Individuals", "Nonprofits"], "grantSize": "$1k – $50k"},
    {"id": "g2", "name": "Deadline Grant", "url": "https://example.org/d", "type": "Grant program",
     "applicationStatus": "Applications open", "deadline": "2099-01-11", "whoCanApply": ["Individuals"]},
    {"id": "g3", "name": "Invite Fund", "url": "https://example.org/i", "type": "Fund",
     "applicationStatus": "Invite only, no applications", "deadline": None, "whoCanApply": []},
    {"id": "g4", "name": "Closed", "url": "https://example.org/c", "type": "Fund",
     "applicationStatus": "Not currently accepting applications", "deadline": "2000-01-01"},
], "meta": {"count": 4, "license": "CC-BY-4.0"}}


def fake_get(payloads):
    def _get(url, **kw):
        for key, body in payloads.items():
            if url.endswith(key):
                return 200, json.dumps(body).encode(), url
        return 404, b"", url
    return _get


class CollectTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name)
        self.patch = mock.patch.object(collect, "DATA", self.data)
        self.patch.start()
        self.env = mock.patch.dict("os.environ", {"GITHUB_ACTIONS": ""})  # テストの出力を Actions の注記にしない
        self.env.start()

    def tearDown(self):
        self.patch.stop()
        self.env.stop()
        self.tmp.cleanup()

    def test_fellowships(self):
        with mock.patch.object(collect, "http_get", fake_get({"training": TRAINING})):
            collect.collect_fellowships()
        out = json.loads((self.data / "fellowships.json").read_text())
        names = [x["name"] for x in out["items"]]
        self.assertEqual(names, ["Open Fellowship", "Not yet open"])  # 終わったもの・https でないものは除く
        self.assertEqual([x["status"] for x in out["items"]], ["open", "upcoming"])
        self.assertEqual(out["items"][0]["focus"], ["Technical", "Governance"])
        self.assertNotIn("logo", out["items"][0])
        self.assertEqual(out["meta"]["license"], "CC-BY-4.0")

    def test_courses_split_category_and_featured_first(self):
        with mock.patch.object(collect, "http_get", fake_get({"courses": COURSES})):
            collect.collect_courses()
        out = json.loads((self.data / "courses.json").read_text())
        self.assertEqual(out["items"][0]["name"], "AI Risk Fundamentals")
        self.assertEqual(out["items"][1]["category"], ["Technical alignment", "Governance"])

    def test_empty_api_keeps_previous_file(self):
        (self.data / "courses.json").write_text('{"items": [1]}')
        with mock.patch.object(collect, "http_get", fake_get({"courses": {"data": [], "meta": {}}})):
            with self.assertRaises(RuntimeError):
                collect.collect_courses()
        self.assertEqual((self.data / "courses.json").read_text(), '{"items": [1]}')

    def test_events_drop_past(self):
        with mock.patch.object(collect, "http_get", fake_get({"events": EVENTS})):
            collect.collect_events()
        out = json.loads((self.data / "events.json").read_text())
        self.assertEqual([e["name"] for e in out["items"]], ["Future Workshop"])
        self.assertEqual(out["items"][0]["cost"], ["Free"])
        self.assertEqual(out["meta"]["source_url"], "https://aisafety.com/events")

    def test_organizations_and_socials(self):
        home = (b'<footer><a href="https://twitter.com/redwood_ai">X</a>'
                b'<a href="https://x.com/intent/tweet?text=a">share</a>'
                b'<a href="https://bsky.app/profile/redwood.bsky.social">bsky</a></footer>')
        with mock.patch.object(collect, "http_get", fake_get({"organizations": ORGS})):
            collect.collect_organizations()
        out = json.loads((self.data / "organizations.json").read_text())
        self.assertEqual(out["items"][0]["name"], "Redwood Research")  # 活動中が先
        self.assertEqual(out["items"][1]["category"], ["Training and education", "Funding"])
        with mock.patch.object(collect, "http_get", lambda url, **kw: (200, home, url)), \
                mock.patch.object(collect.time, "sleep", lambda s: None):
            collect.collect_socials()
        soc = json.loads((self.data / "org_socials.json").read_text())["orgs"]
        self.assertEqual(soc["o1"]["x"], "redwood_ai")
        self.assertEqual(soc["o1"]["bluesky"], "redwood.bsky.social")
        self.assertNotIn("o2", soc)  # 活動していない組織は見に行かない

    def test_grants_status_and_order(self):
        with mock.patch.object(collect, "http_get", fake_get({"funding": FUNDING})):
            collect.collect_grants()
        out = json.loads((self.data / "grants.json").read_text())
        self.assertEqual([g["name"] for g in out["items"]], ["Deadline Grant", "Rolling Fund", "Invite Fund", "Closed"])
        self.assertEqual([g["status"] for g in out["items"]], ["open", "open", "invite", "closed"])
        self.assertEqual(out["meta"]["source_url"], "https://aisafety.com/funding")

    def test_phrase_regex(self):
        rx = collect._phrase_regex(["reward hacking", "in-context scheming"])
        self.assertTrue(rx.search("we study Reward-Hacking in RL"))
        self.assertTrue(rx.search("in context scheming"))
        self.assertFalse(rx.search("rewardhacking"))

    def test_arxiv_id(self):
        self.assertEqual(collect.arxiv_id_of("https://arxiv.org/abs/2203.02155"), "2203.02155")
        self.assertEqual(collect.arxiv_id_of("https://arxiv.org/abs/2203.02155v3"), "2203.02155")
        self.assertEqual(collect.arxiv_id_of("https://distill.pub/2020/circuits/zoom-in/"), "")


if __name__ == "__main__":
    unittest.main()
