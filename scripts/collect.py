"""AI safety ポータルのデータを定期的に集め直す（標準ライブラリのみ、Python 3.9+）。

使い方:
    python3 scripts/collect.py all            # 下のすべてを順に実行（GitHub Actions が毎週実行）
    python3 scripts/collect.py arxiv          # arXiv新着 → data/arxiv_recent.csv
    python3 scripts/collect.py fellowships    # フェローシップ等 → data/fellowships.json
    python3 scripts/collect.py courses        # 入門コース・読書リスト → data/courses.json
    python3 scripts/collect.py events         # イベント → data/events.json
    python3 scripts/collect.py grants         # 助成金・グラント → data/grants.json
    python3 scripts/collect.py organizations  # 組織 → data/organizations.json
    python3 scripts/collect.py socials        # 組織の公式サイトに載る X・Bluesky → data/org_socials.json
    python3 scripts/collect.py classics       # 古典・重要論文の被引用数 → data/classic_metrics.json
    python3 scripts/collect.py links          # 古典・入門のリンク確認 → data/link_check.json
    python3 scripts/collect.py status         # ポータルの件数・更新日 → data/site_status.json

出どころ:
- arXiv API（export.arxiv.org）。メタデータは CC0。規約に合わせて3秒以上の間隔で問い合わせる。
- AISafety.com のデータAPI（https://aisafety.com/developers）。CC BY 4.0。ページに出典を表示する。
- Semantic Scholar Graph API（被引用数）。キーなしで使える範囲。

取得に失敗したときは前のファイルを残し、空のデータで上書きしない。
用語の出現頻度（trends.html）は別スクリプト scripts/term_trends.py（毎月実行）。
"""
import argparse, csv, datetime as dt, json, os, re, sys, time, unicodedata
import urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
UA = "aisafety-portal-collector/1.0 (+https://github.com/Taiyou/aisafety-portal)"
COLS = ['id', 'title', 'authors', 'year', 'venue', 'venue_detail', 'track', 'collection', 'tags', 'mats_category',
        'url', 'note', 'evidence', 'also_listed', 'added_by', 'added_on']
TODAY = dt.date.today()


# ---------------------------------------------------------------- 共通
def log(msg, level=None):
    """GitHub Actions 上では ::notice:: などの注記にもする（PRの画面で結果が見える）。"""
    if level and os.environ.get("GITHUB_ACTIONS"):
        print(f"::{level}::{msg}", flush=True)
    else:
        print(msg, flush=True)


def http_get(url, accept="*/*", timeout=60, retries=4, data=None, headers=None):
    """GET（data があれば POST）。429・5xx・通信エラーは待って再試行。戻り値は (status, bytes, 最終URL)。"""
    h = {"User-Agent": UA, "Accept": accept}
    h.update(headers or {})
    last = None
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, data=data, headers=h, method="POST" if data else "GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read(), r.geturl()
        except urllib.error.HTTPError as e:
            last = e
            if e.code not in (429, 500, 502, 503, 504) or attempt == retries:
                return e.code, e.read() if e.fp else b"", url
        except Exception as e:  # DNS・タイムアウトなど
            last = e
            if attempt == retries:
                raise
        time.sleep(min(60, 5 * 2 ** attempt))
    raise RuntimeError(f"{url}: {last}")


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def read_csv(path):
    try:
        with open(path, newline="", encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))
    except FileNotFoundError:
        return []


def norm_title(t):
    return re.sub(r"[^a-z0-9]+", "", unicodedata.normalize("NFKC", t or "").lower())


def squash(s):
    return " ".join((s or "").split())


# ---------------------------------------------------------------- arXiv新着
ARXIV_API = "https://export.arxiv.org/api/query"
ARXIV_CATS = "(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CR OR cat:cs.CY)"
NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom",
      "os": "http://a9.com/-/spec/opensearch/1.1/"}
# 用語集のうち、AI safety 以外の意味で多く使われる語は新着の収集には使わない
ARXIV_SKIP_TERMS = {"situational_awareness"}
# 用語集に加えて拾う語（id, フレーズ, エクスプローラのタグ）
ARXIV_EXTRA_TERMS = [
    ("ai_safety", ["AI safety"], ""),
    ("ai_alignment", ["AI alignment", "superalignment"], ""),
    ("misalignment", ["misaligned AI", "misaligned models", "agentic misalignment"], ""),
    ("model_organisms", ["model organism of misalignment", "model organisms of misalignment"], "DECEPTION"),
]
_arxiv_last = [0.0]


def _phrase_regex(patterns):
    alts = [r"[\s\-]+".join(re.escape(w) for w in re.split(r"[\s\-]+", p)) for p in patterns]
    return re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(alts) + r")s?(?![A-Za-z0-9])", re.I)


def arxiv_terms():
    glossary = read_json(DATA / "glossary.json", [])
    terms = [(g["id"], g["patterns"], g.get("explorer_tag", "")) for g in glossary if g["id"] not in ARXIV_SKIP_TERMS]
    return terms + ARXIV_EXTRA_TERMS


def arxiv_fetch(query, start, max_results=200):
    wait = 3.1 - (time.time() - _arxiv_last[0])
    if wait > 0:
        time.sleep(wait)
    url = ARXIV_API + "?" + urllib.parse.urlencode({
        "search_query": query, "start": start, "max_results": max_results,
        "sortBy": "submittedDate", "sortOrder": "descending"})
    status, body, _ = http_get(url, accept="application/atom+xml")
    _arxiv_last[0] = time.time()
    if status != 200:
        raise RuntimeError(f"arXiv API が {status} を返しました")
    root = ET.fromstring(body)
    total = int(root.find("os:totalResults", NS).text)
    out = []
    for e in root.findall("a:entry", NS):
        aid = e.find("a:id", NS).text.rsplit("/abs/", 1)[-1]
        aid = re.sub(r"v\d+$", "", aid)
        prim = e.find("arxiv:primary_category", NS)
        out.append({
            "arxiv_id": aid,
            "title": squash(e.find("a:title", NS).text),
            "abstract": squash(e.find("a:summary", NS).text),
            "published": e.find("a:published", NS).text[:10],
            "authors": [squash(a.find("a:name", NS).text) for a in e.findall("a:author", NS)],
            "primary": prim.get("term") if prim is not None else "",
        })
    return total, out


def collect_arxiv(days=30, max_per_chunk=2000):
    terms = arxiv_terms()
    since = TODAY - dt.timedelta(days=days)
    dates = f"submittedDate:[{since:%Y%m%d}0000 TO {TODAY:%Y%m%d}2359]"
    # URL が長すぎると arXiv API が 403 を返すので、問い合わせ文が約900文字に収まるよう用語をまとめる
    def query_of(chunk):
        q = "(" + " OR ".join(f'{f}:"{p}"' for _, pats, _ in chunk for p in pats for f in ("ti", "abs")) + ")"
        return f"{q} AND {ARXIV_CATS} AND {dates}"
    chunks = [[]]
    for t in terms:
        if chunks[-1] and len(urllib.parse.quote(query_of(chunks[-1] + [t]))) > 900:
            chunks.append([])
        chunks[-1].append(t)
    found = {}
    for chunk in chunks:
        q = query_of(chunk)
        start = 0
        while True:
            total, entries = arxiv_fetch(q, start)
            for e in entries:
                found.setdefault(e["arxiv_id"], e)
            start += len(entries)
            if not entries or start >= min(total, max_per_chunk):
                break
        log(f"arXiv: {', '.join(t[0] for t in chunk)} → {total} 件")

    # arXiv の検索は語幹一致なので、題名・要旨にフレーズそのものがあるかを確かめ直す
    rx = [(tid, _phrase_regex(pats), tag) for tid, pats, tag in terms]
    curated = read_csv(DATA / "papers.csv")
    known_titles = {norm_title(r["title"]) for r in curated}
    known_urls = {r["url"].rstrip("/") for r in curated}
    previous = {r["id"]: r for r in read_csv(DATA / "arxiv_recent.csv")}
    glossary_names = {g["id"]: g["term"] for g in read_json(DATA / "glossary.json", [])}

    rows = []
    for e in found.values():
        text = e["title"] + " " + e["abstract"]
        hits = [(tid, tag) for tid, r, tag in rx if r.search(text)]
        if not hits:
            continue
        url = f"https://arxiv.org/abs/{e['arxiv_id']}"
        if url in known_urls or norm_title(e["title"]) in known_titles:
            continue  # 手で選んだ一覧に既にある
        rid = "X" + e["arxiv_id"].replace("/", "_")
        tags = sorted({tag for _, tag in hits if tag})
        names = [glossary_names.get(tid, tid.replace("_", " ")) for tid, _ in hits]
        authors = e["authors"]
        abstract = e["abstract"]
        if len(abstract) > 280:
            abstract = abstract[:280].rsplit(" ", 1)[0] + " …"
        rows.append({
            "id": rid, "title": e["title"],
            "authors": ", ".join(authors[:3]) + (" et al." if len(authors) > 3 else ""),
            "year": e["published"][:4], "venue": "arXiv", "venue_detail": e["primary"], "track": "",
            "collection": "arxiv", "tags": ";".join(tags), "mats_category": "", "url": url,
            "note": f"【一致した用語】{', '.join(names)}｜{abstract}",
            "evidence": "自動収集", "also_listed": "", "added_by": "collect.py",
            "added_on": previous.get(rid, {}).get("added_on") or e["published"],
        })
    if not rows and found:
        raise RuntimeError("arXiv の結果はあったが、フレーズの確認で全件が外れました（正規表現を確認してください）")
    if not rows:
        raise RuntimeError("arXiv から1件も取れませんでした。前のファイルを残します")
    rows.sort(key=lambda r: (r["added_on"], r["id"]), reverse=True)
    with open(DATA / "arxiv_recent.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows)
    write_json(DATA / "arxiv_recent_meta.json", {
        "generated_on": TODAY.isoformat(), "window_days": days, "since": since.isoformat(),
        "source": "arXiv API (export.arxiv.org)", "categories": ["cs.AI", "cs.CL", "cs.LG", "cs.CR", "cs.CY"],
        "matched_on": "title or abstract, exact phrase re-checked", "terms": [t[0] for t in terms],
        "count": len(rows)})
    log(f"arXiv新着: {len(rows)} 件（直近{days}日）を data/arxiv_recent.csv に書きました", "notice")
    return len(rows)


# ---------------------------------------------------------------- AISafety.com
AISAFETY_API = "https://aisafety.com/api/v1/"


def aisafety_get(endpoint):
    status, body, _ = http_get(AISAFETY_API + endpoint, accept="application/json")
    if status != 200:
        raise RuntimeError(f"AISafety.com API /{endpoint} が {status} を返しました")
    payload = json.loads(body)
    items, meta = payload.get("data"), payload.get("meta") or {}
    if not isinstance(items, list) or not items:
        raise RuntimeError(f"AISafety.com API /{endpoint} の data が空でした。前のファイルを残します")
    return items, meta


def as_list(v):
    if v is None:
        return []
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    return [x.strip() for x in str(v).split(",") if x.strip()]


def https_or_empty(u):
    return u if isinstance(u, str) and u.startswith("https://") else ""


PAGES = {"training": "training", "courses": "courses", "events": "events", "organizations": "map", "funding": "funding"}


def source_meta(meta, endpoint):
    return {"source": "AISafety.com", "source_url": "https://aisafety.com/" + PAGES.get(endpoint, ""),
            "api": AISAFETY_API + endpoint, "license": meta.get("license") or "CC-BY-4.0",
            "license_url": meta.get("licenseUrl") or "https://creativecommons.org/licenses/by/4.0/",
            "attribution": meta.get("attribution") or "AISafety.com",
            "api_generated_at": meta.get("generatedAt", ""), "fetched_on": TODAY.isoformat()}


def program_status(p):
    if p.get("applicationStatus") == "Open":
        return "open"
    if p.get("notYetOpen"):
        return "upcoming"
    return "closed"


def collect_fellowships():
    items, meta = aisafety_get("training")
    keep = ["id", "name", "description", "url", "location", "mode", "entryBar", "timeCommitment", "stipend",
            "lengthBucket", "startDate", "startDateApprox", "endDate", "applicationsClose", "recurring",
            "dateAdded", "lastModified"]
    out = []
    for p in items:
        url = https_or_empty(p.get("url"))
        if not p.get("name") or not url:
            continue
        end = p.get("endDate") or ""
        status = program_status(p)
        if status == "closed" and end and end < TODAY.isoformat():
            continue  # 終わったもの
        rec = {k: p.get(k) for k in keep}
        rec["url"] = url
        rec["type"] = as_list(p.get("type"))
        rec["focus"] = as_list(p.get("focus"))
        rec["status"] = status
        out.append(rec)
    if not out:
        raise RuntimeError("フェローシップが0件になりました。前のファイルを残します")
    order = {"open": 0, "upcoming": 1, "closed": 2}
    out.sort(key=lambda r: (order[r["status"]], r.get("applicationsClose") or "9999", r.get("startDate") or "9999", r["name"]))
    write_json(DATA / "fellowships.json", {"meta": source_meta(meta, "training"), "items": out})
    n_open = sum(r["status"] == "open" for r in out)
    log(f"フェローシップ等: {len(out)} 件（募集中 {n_open} 件）を data/fellowships.json に書きました", "notice")
    return len(out)


def collect_courses():
    items, meta = aisafety_get("courses")
    out = []
    for c in items:
        url = https_or_empty(c.get("url"))
        if not c.get("name") or not url:
            continue
        out.append({"id": c.get("id"), "name": squash(c.get("name")), "description": squash(c.get("description")),
                    "category": as_list(c.get("category")), "courseType": squash(c.get("courseType")),
                    "organizer": squash(c.get("organizer")), "url": url,
                    "featured": c.get("featured"), "featuredTagline": c.get("featuredTagline"),
                    "dateAdded": c.get("dateAdded"), "lastModified": c.get("lastModified")})
    if not out:
        raise RuntimeError("入門資料が0件になりました。前のファイルを残します")
    out.sort(key=lambda c: (0 if c.get("featured") else 1, str(c.get("featured") or ""), c["name"].lower()))
    write_json(DATA / "courses.json", {"meta": source_meta(meta, "courses"), "items": out})
    log(f"入門コース・読書リスト: {len(out)} 件を data/courses.json に書きました", "notice")
    return len(out)


def collect_events():
    items, meta = aisafety_get("events")
    keep = ["id", "name", "description", "location", "mode", "host", "startDate", "endDate", "startTime", "endTime",
            "applicationsClose", "deadlineType", "dateAdded", "lastModified"]
    out = []
    today = TODAY.isoformat()
    for e in items:
        url = https_or_empty(e.get("url"))
        if not e.get("name") or not url:
            continue
        if (e.get("endDate") or e.get("startDate") or "9999") < today:
            continue  # 終わったもの
        rec = {k: e.get(k) for k in keep}
        rec.update(url=url, type=as_list(e.get("type")), cost=as_list(e.get("cost")), status=program_status(e))
        out.append(rec)
    if not out:
        raise RuntimeError("イベントが0件になりました。前のファイルを残します")
    out.sort(key=lambda r: (r.get("startDate") or "9999", r["name"]))
    write_json(DATA / "events.json", {"meta": source_meta(meta, "events"), "items": out})
    log(f"イベント: {len(out)} 件を data/events.json に書きました", "notice")
    return len(out)


def grant_status(g):
    s = (g.get("applicationStatus") or "").lower()
    if "open" in s:
        return "open"
    if "invite" in s:
        return "invite"
    return "closed"


def collect_grants():
    items, meta = aisafety_get("funding")
    keep = ["id", "name", "description", "type", "acceptingApplications", "applicationStatus", "deadline",
            "grantSize", "grantMinUsd", "grantMaxUsd", "featuredTagline", "lastModified"]
    out = []
    for g in items:
        url = https_or_empty(g.get("url"))
        if not g.get("name") or not url:
            continue
        rec = {k: g.get(k) for k in keep}
        rec.update(name=squash(g.get("name")), url=url, whoCanApply=as_list(g.get("whoCanApply")), status=grant_status(g))
        out.append(rec)
    if not out:
        raise RuntimeError("助成金が0件になりました。前のファイルを残します")
    order = {"open": 0, "invite": 1, "closed": 2}
    out.sort(key=lambda r: (order[r["status"]], r.get("deadline") or "9999", r["name"].lower()))
    write_json(DATA / "grants.json", {"meta": source_meta(meta, "funding"), "items": out})
    n_open = sum(r["status"] == "open" for r in out)
    n_dl = sum(r["status"] == "open" and (r.get("deadline") or "") >= TODAY.isoformat() for r in out)
    log(f"助成金: {len(out)} 件（募集中 {n_open} 件、うち締切あり {n_dl} 件）を data/grants.json に書きました", "notice")
    return len(out)


def collect_organizations():
    items, meta = aisafety_get("organizations")
    out = []
    for o in items:
        url = https_or_empty(o.get("link"))
        name = squash(o.get("title") or o.get("shortName"))
        if not name or not url:
            continue
        out.append({"id": o.get("id"), "name": name, "shortName": squash(o.get("shortName")),
                    "description": squash(o.get("description")), "category": as_list(o.get("category")),
                    "status": squash(o.get("status")), "scale": squash(o.get("scale")), "url": url,
                    "lastModified": o.get("lastModified")})
    if not out:
        raise RuntimeError("組織が0件になりました。前のファイルを残します")
    out.sort(key=lambda o: (o["status"] != "Active", o["scale"] != "Large", o["name"].lower()))
    write_json(DATA / "organizations.json", {"meta": source_meta(meta, "organizations"), "items": out})
    n_active = sum(o["status"] == "Active" for o in out)
    log(f"組織: {len(out)} 件（活動中 {n_active} 件）を data/organizations.json に書きました", "notice")
    return len(out)


# ---------------------------------------------------------------- 組織の X・Bluesky
# 組織の公式サイト（トップページ）にあるリンクだけから拾う。推測や検索はしない。
X_RX = re.compile(r'href=["\']https?://(?:www\.|mobile\.)?(?:twitter|x)\.com/(?:#!/)?@?([A-Za-z0-9_]{1,15})/?(?:\?[^"\']*)?["\']', re.I)
BSKY_RX = re.compile(r'href=["\']https?://bsky\.app/profile/([A-Za-z0-9.\-:]+)/?["\']', re.I)
X_NOT_HANDLES = {"intent", "share", "home", "i", "search", "hashtag", "login", "signup", "explore", "settings", "tos", "privacy"}


def find_socials(html):
    """ページの HTML から X と Bluesky のアカウントを1つずつ選ぶ（いちばん多くリンクされているもの）。"""
    def pick(handles):
        handles = [h for h in handles if h.lower() not in X_NOT_HANDLES]
        if not handles:
            return ""
        counts = {}
        for h in handles:
            counts[h.lower()] = counts.get(h.lower(), 0) + 1
        best = max(counts, key=lambda k: (counts[k], -handles.index(next(x for x in handles if x.lower() == k))))
        return next(x for x in handles if x.lower() == best)
    return {"x": pick(X_RX.findall(html)), "bluesky": pick(BSKY_RX.findall(html))}


def collect_socials():
    orgs = (read_json(DATA / "organizations.json", {}) or {}).get("items", [])
    if not orgs:
        raise RuntimeError("data/organizations.json がないので先に organizations を実行してください")
    prev = (read_json(DATA / "org_socials.json", {}) or {}).get("orgs", {})
    out, fetched = {}, 0
    for o in orgs:
        if o.get("status") != "Active":
            continue
        try:
            status, body, final = http_get(o["url"], accept="text/html,*/*", timeout=30, retries=1)
        except Exception:
            status, body, final = None, b"", o["url"]
        if status != 200:
            if o["id"] in prev:
                out[o["id"]] = prev[o["id"]]  # 開けなかったときは前回の結果を残す
            continue
        fetched += 1
        found = find_socials(body[:3_000_000].decode("utf-8", "replace"))
        if found["x"] or found["bluesky"]:
            out[o["id"]] = {**found, "name": o["name"], "source": o["url"], "checked_on": TODAY.isoformat()}
        time.sleep(0.5)
    if not fetched:
        raise RuntimeError("組織のサイトを1つも開けませんでした。前のファイルを残します")
    write_json(DATA / "org_socials.json", {"note": "各組織の公式サイトのトップページにあるリンクから拾ったもの",
                                           "checked_on": TODAY.isoformat(), "orgs": out})
    log(f"組織のSNS: {fetched} サイトを確認し、{sum(bool(v['x']) for v in out.values())} 組織の X、"
        f"{sum(bool(v['bluesky']) for v in out.values())} 組織の Bluesky を data/org_socials.json に書きました", "notice")
    return len(out)


# ---------------------------------------------------------------- 古典・重要論文の被引用数
S2_BATCH = "https://api.semanticscholar.org/graph/v1/paper/batch?fields=title,citationCount,influentialCitationCount,url"


def arxiv_id_of(url):
    m = re.match(r"https://arxiv\.org/abs/([^?#]+?)(?:v\d+)?/?$", url or "")
    return m.group(1) if m else ""


def collect_classics():
    rows = [r for r in read_csv(DATA / "papers.csv") if r["collection"] == "classic"]
    ids = {r["id"]: arxiv_id_of(r["url"]) for r in rows}
    ids = {k: v for k, v in ids.items() if v}
    if not ids:
        raise RuntimeError("arXiv のリンクを持つ古典・重要論文がありません")
    body = json.dumps({"ids": [f"ARXIV:{v}" for v in ids.values()]}).encode()
    status, raw, _ = http_get(S2_BATCH, accept="application/json", data=body,
                              headers={"Content-Type": "application/json"})
    if status != 200:
        raise RuntimeError(f"Semantic Scholar が {status} を返しました")
    res = json.loads(raw)
    prev = (read_json(DATA / "classic_metrics.json", {}) or {}).get("papers", {})
    out = {}
    for (pid, aid), rec, row in zip(ids.items(), res, [r for r in rows if r["id"] in ids]):
        if not rec or rec.get("citationCount") is None:
            if pid in prev:
                out[pid] = prev[pid]  # 取れなかったものは前回の値を残す
            continue
        # 念のため題名が合っているか確かめる（違えば使わない）
        if norm_title(rec.get("title"))[:30] != norm_title(row["title"])[:30]:
            log(f"被引用数: {pid} の題名が一致しないため使いません（{rec.get('title')}）", "warning")
            continue
        out[pid] = {"citations": rec["citationCount"], "influential": rec.get("influentialCitationCount"),
                    "s2_url": rec.get("url") or "", "arxiv": aid}
    if not out:
        raise RuntimeError("被引用数が1件も取れませんでした。前のファイルを残します")
    write_json(DATA / "classic_metrics.json", {"source": "Semantic Scholar Graph API", "fetched_on": TODAY.isoformat(),
                                                "note": "arXiv のリンクを持つ論文だけ", "papers": out})
    log(f"古典・重要論文の被引用数: {len(out)}/{len(rows)} 件を data/classic_metrics.json に書きました", "notice")
    return len(out)


# ---------------------------------------------------------------- リンク確認
def check_url(url):
    """リンク切れだけを見つける。ボット避けの 401/403/429 は「確認できず」として扱い、切れとはしない。"""
    try:
        status, _, final = http_get(url, accept="text/html,*/*", timeout=30, retries=1)
    except Exception as e:
        return {"status": None, "result": "error", "detail": type(e).__name__}
    if 200 <= status < 400:
        return {"status": status, "result": "ok"}
    if status in (404, 410):
        return {"status": status, "result": "broken"}
    return {"status": status, "result": "unknown"}


def collect_links():
    rows = [r for r in read_csv(DATA / "papers.csv") if r["collection"] in ("classic", "intro")]
    prev = {x["id"]: x for x in (read_json(DATA / "link_check.json", {}) or {}).get("results", [])}
    results = []
    for r in rows:
        res = check_url(r["url"])
        rec = {"id": r["id"], "title": r["title"], "url": r["url"], **res, "checked_on": TODAY.isoformat()}
        if res["result"] == "broken":
            # 2回続けて切れていたら broken、1回目は suspect
            rec["result"] = "broken" if prev.get(r["id"], {}).get("result") in ("broken", "suspect") else "suspect"
        results.append(rec)
        time.sleep(1)
    counts = {k: sum(x["result"] == k for x in results) for k in ("ok", "suspect", "broken", "unknown", "error")}
    write_json(DATA / "link_check.json", {"checked_on": TODAY.isoformat(), "counts": counts, "results": results})
    level = "warning" if counts["broken"] or counts["suspect"] else "notice"
    log(f"リンク確認（古典・入門 {len(results)} 件）: {counts}", level)
    for x in results:
        if x["result"] in ("broken", "suspect"):
            log(f"リンク切れの疑い: {x['id']} {x['url']} ({x['status']})", "warning")
    return len(results)


# ---------------------------------------------------------------- ポータルの件数・更新日
def collect_status(errors=None):
    papers = read_csv(DATA / "papers.csv")
    recent = read_csv(DATA / "arxiv_recent.csv")
    by = {}
    for r in papers:
        by[r["collection"]] = by.get(r["collection"], 0) + 1
    fel = read_json(DATA / "fellowships.json", {}) or {}
    cou = read_json(DATA / "courses.json", {}) or {}
    trends_meta = read_json(DATA / "term_trends_meta.json", {}) or {}
    recent_meta = read_json(DATA / "arxiv_recent_meta.json", {}) or {}
    metrics = read_json(DATA / "classic_metrics.json", {}) or {}
    links = read_json(DATA / "link_check.json", {}) or {}
    glossary = read_json(DATA / "glossary.json", []) or []
    fitems = fel.get("items", [])
    ev = read_json(DATA / "events.json", {}) or {}
    org = read_json(DATA / "organizations.json", {}) or {}
    status = {
        "generated_on": TODAY.isoformat(),
        "explorer": {"curated": len(papers), "by_collection": by, "arxiv_recent": len(recent),
                     "arxiv_window_days": recent_meta.get("window_days"), "arxiv_updated": recent_meta.get("generated_on")},
        "glossary": {"terms": len(glossary), "trends_updated": trends_meta.get("generated_on")},
        "classic": {"count": by.get("classic", 0), "citations_updated": metrics.get("fetched_on"),
                    "links": links.get("counts"), "links_checked": links.get("checked_on")},
        "intro": {"curated": by.get("intro", 0), "courses": len(cou.get("items", [])),
                  "updated": (cou.get("meta") or {}).get("fetched_on")},
        "fellowships": {"count": len(fitems), "open": sum(x["status"] == "open" for x in fitems),
                        "upcoming": sum(x["status"] == "upcoming" for x in fitems),
                        "updated": (fel.get("meta") or {}).get("fetched_on")},
        "grants": {"count": len((read_json(DATA / "grants.json", {}) or {}).get("items", [])),
                   "open": sum(g.get("status") == "open" for g in (read_json(DATA / "grants.json", {}) or {}).get("items", [])),
                   "updated": ((read_json(DATA / "grants.json", {}) or {}).get("meta") or {}).get("fetched_on")},
        "events": {"count": len(ev.get("items", [])), "updated": (ev.get("meta") or {}).get("fetched_on")},
        "organizations": {"count": len(org.get("items", [])),
                          "with_x": sum(bool(v.get("x")) for v in ((read_json(DATA / "org_socials.json", {}) or {}).get("orgs") or {}).values()),
                          "active": sum(o.get("status") == "Active" for o in org.get("items", [])),
                          "updated": (org.get("meta") or {}).get("fetched_on")},
        "errors": errors or [],
    }
    write_json(DATA / "site_status.json", status)
    log("data/site_status.json を更新しました")
    return 1


# ---------------------------------------------------------------- 実行
JOBS = {"arxiv": collect_arxiv, "fellowships": collect_fellowships, "courses": collect_courses,
        "events": collect_events, "grants": collect_grants, "organizations": collect_organizations, "socials": collect_socials,
        "classics": collect_classics, "links": collect_links}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("job", choices=["all", "status"] + list(JOBS))
    ap.add_argument("--days", type=int, default=30, help="arXiv新着を何日分集めるか（既定30）")
    args = ap.parse_args()
    names = list(JOBS) if args.job == "all" else ([] if args.job == "status" else [args.job])
    errors = []
    if args.job == "status":  # 単独で呼んだときは前回の失敗の記録を残す
        errors = (read_json(DATA / "site_status.json", {}) or {}).get("errors", [])
    for name in names:
        try:
            JOBS[name](days=args.days) if name == "arxiv" else JOBS[name]()
        except Exception as e:  # 1つ失敗しても他は続ける
            errors.append({"job": name, "error": f"{type(e).__name__}: {e}"[:300], "date": TODAY.isoformat()})
            log(f"{name} に失敗しました: {type(e).__name__}: {e}", "error")
    collect_status(errors)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
