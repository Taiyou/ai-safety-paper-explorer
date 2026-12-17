"""data/papers.csv（と自動収集の data/arxiv_recent.csv）を確かめる（PRのたびにGitHub Actionsで実行）。
使い方: python3 scripts/validate.py [CSVのパス ...]   # 省略時は data/papers.csv
エラーがあれば終了コード1。警告は表示だけ。"""
import csv, json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COLS = ['id','title','authors','year','venue','venue_detail','track','collection','tags','mats_category',
        'url','note','evidence','also_listed','added_by','added_on']
REQUIRED = ['id','title','year','venue','collection','url']

def norm(t):
    return re.sub(r'[^a-z0-9]+', '', unicodedata.normalize('NFKC', t).lower())

def main():
    paths = [Path(p) for p in sys.argv[1:]] or [ROOT/'data/papers.csv']
    failed = False
    for path in paths:
        print(f'== {path}')
        if not path.exists() and path.name != 'papers.csv':
            print('（まだありません。飛ばします）')
            continue
        failed |= check(path)
    sys.exit(1 if failed else 0)

def check(path):
    labels = json.loads((ROOT/'data/labels.json').read_text(encoding='utf-8'))
    errors, warns = [], []
    with open(path, newline='', encoding='utf-8-sig') as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != COLS:
            errors.append(f'列が違います: {reader.fieldnames}\n  期待: {COLS}')
            rows = []
        else:
            rows = list(reader)
    ids, titles = set(), {}
    for n, r in enumerate(rows, start=2):
        where = f'{n}行目（{r.get("id")}）'
        for c in REQUIRED:
            if not (r.get(c) or '').strip():
                errors.append(f'{where}: {c} が空です')
        if r['id'] in ids: errors.append(f'{where}: id が重複しています')
        ids.add(r['id'])
        if r['url'] and not r['url'].startswith('https://'):
            errors.append(f'{where}: url は https:// で始めてください')
        if r['year'] and not re.fullmatch(r'(19|20)\d\d', r['year']):
            errors.append(f'{where}: year は西暦4桁にしてください')
        if r['collection'] not in labels['collections']:
            warns.append(f'{where}: collection「{r["collection"]}」は labels.json にありません')
        for t in filter(None, (x.strip() for x in r['tags'].split(';'))):
            if t not in labels['tags']:
                warns.append(f'{where}: タグ「{t}」は labels.json にありません（新しいタグなら labels.json にも追加）')
        if r['mats_category'] and r['mats_category'] not in labels['mats_categories']:
            warns.append(f'{where}: mats_category「{r["mats_category"]}」は labels.json にありません')
        key = (r['collection'], norm(r['title']))
        if key in titles:
            warns.append(f'{where}: 同じ一覧に同じ題名があります（{titles[key]}）')
        titles.setdefault(key, r['id'])
    for w in warns: print('警告:', w)
    for e in errors: print('エラー:', e)
    print(f'{len(rows)} 件を確認。エラー {len(errors)} 件、警告 {len(warns)} 件。')
    return bool(errors)

if __name__ == '__main__':
    main()
