# AI safety ポータル（論文エクスプローラ）

https://taiyou.github.io/aisafety-portal/ は、AI safety を学び、研究に参加するための入り口です。トップページから次の5つに進めます。

| ページ | 中身 | 更新 |
|---|---|---|
| `explorer.html` 論文エクスプローラ | 手選びの論文一覧（下記）＋ arXiv新着（直近30日） | arXiv新着は毎週自動 |
| `trends.html` 用語集 | 用語28語の解説と arXiv での四半期ごとの出現頻度 | 毎月自動 |
| `explorer.html?collection=classic` 古典・重要論文 | 手選びの一覧。被引用数（Semantic Scholar）とリンク切れの確認 | 被引用数・リンクは毎週自動 |
| `resources.html` 入門資料 | 研究会のおすすめ（手選び）＋ AISafety.com のコース・読書リスト | 毎週自動 |
| `fellowships.html` フェローシップ | AISafety.com の研修・フェローシップ一覧（募集中・募集前・締切） | 毎週自動 |
| `grants.html` グラント・助成金 | AISafety.com の助成金・ファンド一覧（募集中・締切・応募できる人） | 毎週自動 |
| `events.html` イベント | AISafety.com のこれからのイベント（カンファレンス・講演・ミートアップなど） | 毎週自動 |
| `organizations.html` 組織 | AISafety.com の組織一覧＋各組織の公式サイトに載る X・Bluesky（フォロー用リンク） | 毎週自動 |

以前のエクスプローラのURL（`/?collection=classic` など、検索条件の付いたもの）は `explorer.html` に自動で転送されます。

## 定期的な収集（`scripts/collect.py`）
GitHub Actions（`.github/workflows/collect.yml`）が毎週月曜 09:00（日本時間）に `python3 scripts/collect.py all` を実行し、変わったデータを main に直接コミットします（GitHub Pages に反映）。毎月最初の月曜は `scripts/term_trends.py` で用語の出現頻度も数え直します。Actions タブの「collect-data」→「Run workflow」で手動でも実行できます。標準ライブラリだけで動きます。

| コマンド | 出どころ | 書き出すファイル |
|---|---|---|
| `collect.py arxiv` | arXiv API。cs.AI・cs.CL・cs.LG・cs.CR・cs.CY の直近30日（`--days` で変更）の論文のうち、題名か要旨に用語集の語句（`data/glossary.json` の `patterns`、situational awareness を除く）か「AI safety」「AI alignment」などを含むもの。arXiv の検索は語幹一致なので、取得後にフレーズそのものを確かめ直します。手選びの一覧にある論文は除きます | `data/arxiv_recent.csv`（`papers.csv` と同じ列、`collection=arxiv`、`evidence=自動収集`）, `data/arxiv_recent_meta.json` |
| `collect.py fellowships` | [AISafety.com のデータAPI](https://aisafety.com/developers) `/api/v1/training`（CC BY 4.0、出典をページに表示） | `data/fellowships.json` |
| `collect.py courses` | 同 `/api/v1/courses` | `data/courses.json` |
| `collect.py events` | 同 `/api/v1/events`（終わったものは除く） | `data/events.json` |
| `collect.py grants` | 同 `/api/v1/funding` | `data/grants.json` |
| `collect.py organizations` | 同 `/api/v1/organizations` | `data/organizations.json` |
| `collect.py socials` | 活動中の各組織の公式サイトのトップページを開き、そこにある X（twitter.com / x.com）と Bluesky へのリンクを拾う（いちばん多くリンクされているもの。推測や検索はしない） | `data/org_socials.json` |
| `collect.py classics` | Semantic Scholar（arXiv のリンクを持つ古典・重要論文の被引用数。題名が合わないものは使わない） | `data/classic_metrics.json` |
| `collect.py links` | 古典・重要論文と入門資料のリンクを開いて確かめる（404/410 が2週続いたら broken） | `data/link_check.json` |
| `collect.py status` | 上のファイルから件数・更新日をまとめる（トップページが読む） | `data/site_status.json` |

- 取得に失敗したときやデータが空のときは前のファイルを残し、`data/site_status.json` の `errors` に記録します（トップページの下に表示）。ワークフローは失敗として終わるので、GitHub から通知が届きます。
- arXiv新着とフェローシップ・入門コースの説明文は自動で集めたもので、内容は確かめていません。フェローシップの締切は応募前に公式ページで確かめてください。
- テスト（ネットワークなし）：`python3 -m unittest discover tests`

## 閲覧数の計測（任意）
GitHub Pages には閲覧数を数える機能がありません。[GoatCounter](https://www.goatcounter.com/)（無料、Cookieなし）でサイトを作り、`analytics.js` の `CODE` にサイトコードを入れると全ページで数えられます。空のままなら何もしません。

---

以下は論文エクスプローラ（`explorer.html`）の説明です。

トップ会議のAI safety関連論文、MATS公式の研究リスト、古典・重要論文と入門資料を、キーワード・タグ・会場・年で絞り込み、元のページへのリンクから読みに行くための軽い静的サイトです。ビルドも依存ライブラリもありません（HTML・CSS・JavaScript とCSVだけ）。

## できること
- タイトル・著者・メモ・タグ名を対象にした検索（スペース区切りでAND）
- 一覧（会議／MATS／古典・重要論文／入門資料）・会場・年・MATS分類での絞り込み、タグでの絞り込み（すべて含む／どれか含む）
- 「要旨を確認した論文だけ」「会議とMATSの両方に載る論文だけ」
- 並べ替え（年・タイトル・会場）
- 各論文の元ページへのリンクと、Google Scholar・Semantic Scholar・arXiv の題名検索リンク
- 絞り込みの条件はURLに残るので、そのリンクを共有できます
- 絞り込んだ結果をCSVで保存

## データ（2026-12-17 時点、1,353件）
| 一覧 | 件数 | 出どころ | 注意 |
|---|---|---|---|
| トップ会議 (`collection=conference`) | 1,066 | NeurIPS 2025・ICLR 2026・ICML 2026・NeurIPS 2026・EMNLP 2025/2026・ACL 2026・NAACL 2025・EACL 2026・FAccT 2025/2026・AIES 2025 の公式ページ（一部 OpenReview）を、テーマ別キーワード（約130本）で当たって集めたもの | **すべての論文ではありません。** 多元性・価値の偏り・評価バイアス・マルチエージェント・評価を優先して探したため、jailbreak・unlearning・解釈可能性などは薄いです。687件は題名だけを確認しており（`evidence=タイトルのみ`）、そのメモは題名からの推測です。著者が空の行があります。トラック欄の `?` は推定です。 |
| MATS (`collection=mats`) | 250 | matsprogram.org/research の掲載論文（2023〜2026年） | `mats_category` とタグは題名からのLLMによる推定です。メモはMATSサイトの要約の冒頭です。MATS分類の「価値・多元性」フラグは `PLURAL` タグに対応させています。 |
| 古典・重要論文 (`collection=classic`) | 32 | 研究会の資料の表（15本、`track=研究会の表`。メモの先頭に表の機関・工程・アプローチ・証拠）に、分野の基準になっている重要論文17本（`track=追加の重要論文`）を加えたもの | 手選びの一覧で、網羅ではありません。リンクはすべて元のページで確かめました（`evidence=原典ページ確認`）。メモの「なぜ重要か」は編集者の要約・解釈です。年は表の年（追加分は発表年）で、arXiv初出と違うものはメモに書いています。 |
| 入門資料 (`collection=intro`) | 5 | Neel Nandaの機械論的解釈可能性の入門ガイド・論文リスト・用語集と、ARENAの演習教材 | ARENAはNandaの著作ではありません。ARENAの年は確認した日の年です。 |

両方の一覧に同じ題名がある論文（22本）には `also_listed=yes` が付きます。題名を小文字・英数字だけにして突き合わせた結果で、表記が違うものは拾えていません。

リンクは元データにあるURLだけを使っています。題名から推測したリンクは作っていません（「〜で探す」は検索ページへのリンクです）。

## 用語集と出現頻度（`trends.html`）
jailbreak・sandbagging・reward hacking・scheming など AI safety の用語28語を日本語で解説し、各用語が arXiv の論文に出てくる頻度を四半期ごとに表とグラフで示すページです：https://taiyou.github.io/aisafety-portal/trends.html

- **数え方**：arXiv API で、カテゴリ cs.AI・cs.CL・cs.LG・cs.CR・cs.CY の論文のうち、タイトルまたは要旨に用語のフレーズ（表記揺れを含む）を含むものを、初版の投稿日の四半期で数えます（2020年第1四半期から）。「1万本あたり」の分母は同じカテゴリの四半期ごとの総投稿数で、分野全体の論文の増加を補正した値です。
- **注意**：フレーズの一致だけなので、別の意味での使用も数えます（situational awareness は自動運転、sparse autoencoder は解釈可能性以外、AI control は一般的な意味でも使われます）。本文だけに出る用語は数えません。最新の四半期は集計日までの途中の値です。
- **用語を追加・修正する**：`data/glossary.json` に1項目足します（`id`・`term`・`ja`・`category`・`patterns`（検索するフレーズの配列）・`description`・`explorer_tag`（エクスプローラのタグ、なければ空））。
- **数え直す**：`python3 scripts/term_trends.py`（標準ライブラリのみ。arXiv API の規約に合わせて3秒間隔で問い合わせるので10〜15分ほどかかります）。`data/term_trends.csv` と `data/term_trends_meta.json` が作り直されます。
- `figures/term_trends_*.png` は README・スライド用の静的なグラフです（`python3 scripts/plot_term_trends.py`、matplotlib が必要）。

## ファイル
```
index.html            トップページ（ポータル）
explorer.html         論文エクスプローラの画面
fellowships.html / resources.html / grants.html / events.html / organizations.html  フェローシップ・入門資料・イベント・組織のページ
portal.js / portal.css  トップ・フェローシップ・入門資料の処理と見た目
analytics.js          閲覧数の計測（任意、既定は無効）
style.css             見た目
app.js                検索・絞り込みの処理（data/arxiv_recent.csv もあれば読む）
data/papers.csv       論文データ（これだけ編集すれば反映されます）
data/labels.json      タグ・分類の日本語名
scripts/validate.py   papers.csv の確認（PRで自動実行）
scripts/build_single_html.py  データ込みの1ファイル版を作る（オフライン・プレビュー用）
trends.html / trends.js / trends.css  用語集と出現頻度のページ
data/glossary.json    用語集（解説・検索フレーズ）
data/term_trends.csv  用語×四半期の出現本数と1万本あたりの値
scripts/term_trends.py        arXiv から数え直す
scripts/plot_term_trends.py   静的なグラフ（PNG）を作る
scripts/collect.py    定期収集（上の「定期的な収集」）
tests/                collect.py のテスト
data/arxiv_recent.csv, fellowships.json, courses.json, grants.json, events.json, organizations.json, org_socials.json, classic_metrics.json, link_check.json, site_status.json
                      collect.py が作るファイル（手で直さない）
```

## 手元で開く
ブラウザで `index.html` を直接開くとデータを読めないので、簡易サーバーを使います。
```
python3 -m http.server 8000
```
そのあと http://localhost:8000 を開きます。

## 論文を追加・修正する
いちばん簡単なのは issue の「論文の追加・修正」テンプレートで知らせる方法です。CSVを直接直す場合は次のとおりです。

1. リポジトリをフォークし、`data/papers.csv` に1行追加します（Excelで開くと文字化けや列ずれが起きやすいので、テキストエディタかGoogleスプレッドシートでの編集をおすすめします）。
2. 列の書き方：

| 列 | 必須 | 書き方 |
|---|---|---|
| id | ○ | 重複しない文字列。追加分は `A` から始めて番号（例 `A0001`） |
| title | ○ | 論文の題名（原文のまま） |
| authors |  | カンマ区切り。分からなければ空欄 |
| year | ○ | 西暦4桁 |
| venue | ○ | 会場の短い名前（`NeurIPS`, `ICLR`, `ACL`, `arXiv`, `MATS` など） |
| venue_detail |  | 会議名・ワークショップ名など |
| track |  | main, findings, workshop, position など |
| collection | ○ | `conference`・`mats`・`classic`・`intro` のどれか。新しい一覧を作る場合は `data/labels.json` の `collections` にも追加 |
| tags |  | `data/labels.json` の `tags` のコードをセミコロン区切り（例 `MULTIAGENT;EVAL-BIAS`） |
| mats_category |  | MATS研究リストの論文のみ。`labels.json` の `mats_categories` のコード |
| url | ○ | 実際に開いて確かめた論文ページ（公式ページ・arXiv・DOI など）。`https://` で始める |
| note |  | 一言メモ |
| evidence |  | `要旨確認`・`タイトルのみ`・`原典ページ確認` のどれか |
| also_listed |  | もう一方の一覧にも載っていれば `yes` |
| added_by |  | 追加した人のGitHubユーザー名 |
| added_on |  | 追加した日（YYYY-MM-DD） |

3. 手元で確認します：`python3 scripts/validate.py`（`data/arxiv_recent.csv` は自動で作り直されるので、そちらではなく `papers.csv` に追加してください）
4. プルリクエストを送ります。GitHub Actions が同じ確認を実行します。

## 公開
GitHub Pages（main ブランチの / (root)）で公開しています：https://taiyou.github.io/aisafety-portal/

## ライセンス
CC0 1.0（LICENSE参照）。題名・著者・リンクなど書誌情報を集めたもので、論文本文は含みません。MATS一覧のメモはMATSサイトの要約の冒頭で、各論文の内容の権利はそれぞれの著者にあります。
