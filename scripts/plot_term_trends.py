"""data/term_trends.csv から README・スライド用の静的なグラフを作る（matplotlib が必要）。

使い方: python3 scripts/plot_term_trends.py
出力:   figures/term_trends_heatmap.png  全用語×四半期のヒートマップ（各用語の最大値を1として色付け）
        figures/term_trends_lines.png    分類ごとの折れ線（1万本あたりの本数）
"""
import csv, json, logging
from collections import defaultdict
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

logging.getLogger("matplotlib.font_manager").setLevel(logging.ERROR)
ROOT = Path(__file__).resolve().parent.parent
plt.rcParams.update({"font.family": ["Hiragino Sans", "Noto Sans CJK JP", "IPAexGothic", "IPAGothic", "DejaVu Sans"],
                     "axes.spines.top": False, "axes.spines.right": False, "savefig.dpi": 200,
                     "savefig.bbox": "tight", "legend.frameon": False})
COLORS = ["#2f6fdb", "#e8590c", "#2b9348", "#c2255c", "#7048e8", "#0c8599", "#b08900", "#5c5f66"]
STYLES = ["-", "--", "-.", ":"]
MARKERS = ["o", "s", "^", "D", "v", "P", "X", "*"]


def load():
    glossary = json.loads((ROOT / "data/glossary.json").read_text(encoding="utf-8"))
    rows = list(csv.DictReader(open(ROOT / "data/term_trends.csv", encoding="utf-8")))
    qs = sorted({r["quarter"] for r in rows})
    partial = {r["quarter"] for r in rows if r["partial"] == "yes"}
    v = defaultdict(dict)
    for r in rows:
        v[r["term_id"]][r["quarter"]] = (int(r["papers"]), float(r["per_10k"] or 0))
    return glossary, qs, partial, v


def heatmap(glossary, qs, partial, v, out):
    m = np.array([[v[g["id"]][q][1] for q in qs] for g in glossary])
    norm = m / np.maximum(m.max(axis=1, keepdims=True), 1e-9)
    fig, ax = plt.subplots(figsize=(10, 9))
    ax.imshow(norm, aspect="auto", cmap="Blues", vmin=0, vmax=1)
    ax.set_yticks(range(len(glossary)), [f"{g['term']}（{g['ja'].split('（')[0]}）" for g in glossary], fontsize=8.5)
    xt = [i for i, q in enumerate(qs) if q.endswith("Q1")]
    ax.set_xticks(xt, [qs[i][:4] for i in xt], fontsize=8.5)
    for i, q in enumerate(qs):
        if q in partial:
            ax.axvline(i, color="#999", lw=0.6, ls=":")
    tot = [sum(v[g["id"]][q][0] for q in qs) for g in glossary]
    for i, n in enumerate(tot):
        ax.text(len(qs) - 0.3, i, f" {n:,}本", va="center", fontsize=7.5, color="#444")
    ax.set_title("AI safety 用語が arXiv 論文のタイトル・要旨に出る頻度（四半期ごと、各用語の最大を濃い青）",
                 loc="left", fontsize=10)
    ax.set_xlabel("初版の投稿四半期（点線は集計途中の期）。右の数字は期間合計の本数", fontsize=8.5)
    ax.spines[:].set_visible(False)
    fig.savefig(out)
    plt.close(fig)


def lines(glossary, qs, partial, v, out):
    cats = list(dict.fromkeys(g["category"] for g in glossary))
    fig, axes = plt.subplots(len(cats), 1, figsize=(10, 2.6 * len(cats)), sharex=True)
    x = np.arange(len(qs))
    for ax, c in zip(axes, cats):
        for k, g in enumerate([g for g in glossary if g["category"] == c]):
            y = [v[g["id"]][q][1] for q in qs]
            ax.plot(x, y, color=COLORS[k % 8], ls=STYLES[k % 4], marker=MARKERS[k % 8], ms=3, lw=1.5, label=g["term"])
        ax.set_title(c, loc="left", fontsize=10)
        ax.set_ylabel("1万本あたり", fontsize=8.5)
        ax.legend(fontsize=8, loc="upper left")
        for i, q in enumerate(qs):
            if q in partial:
                ax.axvspan(i - 0.4, i + 0.4, color="#ddd", lw=0)
        ax.margins(x=0.02)
    xt = [i for i, q in enumerate(qs) if q.endswith("Q1")]
    axes[-1].set_xticks(xt, [qs[i][:4] for i in xt])
    axes[-1].set_xlabel("初版の投稿四半期（灰色は集計途中の期）")
    fig.savefig(out)
    plt.close(fig)


def main():
    data = load()
    (ROOT / "figures").mkdir(exist_ok=True)
    heatmap(*data, ROOT / "figures/term_trends_heatmap.png")
    lines(*data, ROOT / "figures/term_trends_lines.png")
    print("wrote figures/term_trends_heatmap.png, figures/term_trends_lines.png")


if __name__ == "__main__":
    main()
