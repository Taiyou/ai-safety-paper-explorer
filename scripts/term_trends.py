"""AI safety 用語の論文出現頻度を四半期ごとに集計する（標準ライブラリのみ）。

data/glossary.json の各用語について、arXiv API でタイトルまたは要旨にフレーズが含まれる
論文（cs.AI / cs.CL / cs.LG / cs.CR / cs.CY、初版投稿日で集計）を集め、四半期ごとの件数と
1万件あたりの割合を data/term_trends.csv に書き出す。

使い方:
    python3 scripts/term_trends.py                # 2020Q1〜今日まで
    python3 scripts/term_trends.py --start 2022   # 開始年を変える

arXiv API の利用規約に従い、リクエスト間に3秒の間隔を空けています（全体で10〜15分ほど）。
"""
import argparse, csv, datetime as dt, json, re, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API = "https://export.arxiv.org/api/query"
CATS = "(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CR OR cat:cs.CY)"
NS = {"a": "http://www.w3.org/2005/Atom", "os": "http://a9.com/-/spec/opensearch/1.1/"}
PAGE = 200
_last = [0.0]


def fetch(query, start=0, max_results=PAGE):
    wait = 3.1 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    url = API + "?" + urllib.parse.urlencode({
        "search_query": query, "start": start, "max_results": max_results,
        "sortBy": "submittedDate", "sortOrder": "ascending"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                _last[0] = time.time()
                root = ET.fromstring(r.read())
            break
        except Exception as e:  # 一時的な失敗は待って再試行
            _last[0] = time.time()
            if attempt == 4:
                raise
            time.sleep(10 * (attempt + 1))
    total = int(root.find("os:totalResults", NS).text)
    entries = [(e.find("a:id", NS).text.rsplit("/", 1)[-1].rsplit("v", 1)[0],
                e.find("a:published", NS).text,
                (e.find("a:title", NS).text or "") + " " + (e.find("a:summary", NS).text or ""))
               for e in root.findall("a:entry", NS)]
    return total, entries


def quarter(date_str):
    y, m = int(date_str[:4]), int(date_str[5:7])
    return f"{y}Q{(m - 1) // 3 + 1}"


def quarters(start_year, today):
    out, y, q = [], start_year, 1
    while (y, q) <= (today.year, (today.month - 1) // 3 + 1):
        qend = dt.date(y + (q == 4), (3 * q) % 12 + 1, 1) - dt.timedelta(days=1)
        out.append((f"{y}Q{q}", dt.date(y, 3 * q - 2, 1), min(qend, today), qend > today))
        q = q % 4 + 1
        y += q == 1
    return out


def ymd(d, end=False):
    return d.strftime("%Y%m%d") + ("2359" if end else "0000")


def pattern_regex(patterns):
    """arXiv の検索は語幹で一致する（例: scheming → scheme）ので、取得後にフレーズそのものを
    単語境界つき・大文字小文字無視で確かめ直す。空白とハイフンは互いに読み替え、語末の複数形の s は許す。"""
    alts = [r"[\s\-]+".join(re.escape(w) for w in re.split(r"[\s\-]+", p)) for p in patterns]
    return re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(alts) + r")s?(?![A-Za-z0-9])", re.I)


def term_query(patterns):
    return "(" + " OR ".join(f'{f}:"{p}"' for p in patterns for f in ("ti", "abs")) + ")"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=int, default=2020)
    ap.add_argument("--out", default=str(ROOT / "data/term_trends.csv"))
    args = ap.parse_args()
    today = dt.date.today()
    qs = quarters(args.start, today)
    dates = f"submittedDate:[{ymd(qs[0][1])} TO {ymd(today, True)}]"
    glossary = json.loads((ROOT / "data/glossary.json").read_text(encoding="utf-8"))

    # 分母: 対象カテゴリの四半期ごとの総投稿数
    base = {}
    for name, d0, d1, _ in qs:
        base[name], _ = fetch(f"{CATS} AND submittedDate:[{ymd(d0)} TO {ymd(d1, True)}]", max_results=1)
        print("base", name, base[name], flush=True)

    rows = []
    for t in glossary:
        q = f"{term_query(t['patterns'])} AND {CATS} AND {dates}"
        rx, seen, start = pattern_regex(t["patterns"]), {}, 0
        while True:
            total, entries = fetch(q, start)
            seen.update((i, d) for i, d, text in entries if rx.search(" ".join(text.split())))
            start += PAGE
            if start >= total or not entries:
                break
        counts = Counter(quarter(p) for p in seen.values())
        print(t["id"], "hits", total, "-> exact phrase", len(seen), flush=True)
        for name, d0, d1, partial in qs:
            n = counts.get(name, 0)
            rows.append({"term_id": t["id"], "term": t["term"], "quarter": name, "papers": n,
                         "total_papers": base[name],
                         "per_10k": round(n / base[name] * 1e4, 2) if base[name] else "",
                         "partial": "yes" if partial else ""})
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    meta = {"generated_on": today.isoformat(), "source": "arXiv API (export.arxiv.org)",
            "categories": ["cs.AI", "cs.CL", "cs.LG", "cs.CR", "cs.CY"], "fields": "title OR abstract",
            "date": "first-version submission date (v1)", "start_quarter": qs[0][0]}
    (ROOT / "data/term_trends_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote", args.out)


if __name__ == "__main__":
    main()
