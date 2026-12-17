"""データを埋め込んだ1ファイル版のHTMLを作る（プレビューやオフライン用）。
使い方: python3 scripts/build_single_html.py dist/explorer.html"""
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT/'dist/explorer.html')
html = (ROOT/'explorer.html').read_text(encoding='utf-8')
css = (ROOT/'style.css').read_text(encoding='utf-8')
js = (ROOT/'app.js').read_text(encoding='utf-8')
csv_text = (ROOT/'data/papers.csv').read_text(encoding='utf-8')
labels = (ROOT/'data/labels.json').read_text(encoding='utf-8')
def safe(s):  # </script> を閉じタグと誤認させない
    return s.replace('</', '<\\/')
import re
for name, text in (('papers.csv', csv_text), ('labels.json', labels)):
    if re.search(r'</script', text, re.I):
        sys.exit(f'{name} に </script が含まれているため1ファイル版を作れません')
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '</style>')
html = html.replace('<script src="app.js"></script>',
    '<script id="papers-csv" type="text/csv">' + csv_text + '</script>\n'
    '<script id="labels-json" type="application/json">' + labels + '</script>\n'
    '<script>\n' + safe(js) + '</script>')
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
print(out, len(html))
