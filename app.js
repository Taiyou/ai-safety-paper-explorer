/* AI safety 論文エクスプローラ — 依存なしの静的サイト。
   data/papers.csv と data/labels.json を読み込み、ブラウザ内で検索・絞り込みする。
   ページ内に <script id="papers-csv"> / <script id="labels-json"> があればそちらを使う（単一ファイル版用）。 */
(function (root) {
  'use strict';

  // ---------- 純粋なロジック（Node でもテストできる） ----------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = []; let row = []; let field = ''; let inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
        else field += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = [];
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    const header = rows.shift().map(h => h.trim());
    return rows.filter(r => r.some(v => v.trim() !== '')).map(r => {
      const o = {}; header.forEach((h, j) => { o[h] = (r[j] || '').trim(); }); return o;
    });
  }

  function prepare(papers, labels) {
    return papers.map(p => {
      const tags = (p.tags || '').split(/[;|]/).map(t => t.trim()).filter(Boolean);
      const tagText = tags.map(t => (labels.tags && labels.tags[t]) || t).join(' ');
      const mcat = p.mats_category ? ((labels.mats_categories || {})[p.mats_category] || p.mats_category) : '';
      return Object.assign({}, p, {
        _tags: tags,
        _year: parseInt(p.year, 10) || 0,
        _hay: [p.title, p.authors, p.note, p.venue, p.venue_detail, p.track, tagText, mcat, p.mats_category]
          .join(' ').toLowerCase()
      });
    });
  }

  function filterPapers(papers, s) {
    const terms = (s.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const want = s.tags || [];
    return papers.filter(p => {
      if (s.collection && p.collection !== s.collection) return false;
      if (s.venue && p.venue !== s.venue) return false;
      if (s.year && String(p._year) !== String(s.year)) return false;
      if (s.mcat && p.mats_category !== s.mcat) return false;
      if (s.abstractOnly && p.evidence !== '要旨確認') return false;
      if (s.bothOnly && p.also_listed !== 'yes') return false;
      if (want.length) {
        const ok = s.tagAny ? want.some(t => p._tags.includes(t)) : want.every(t => p._tags.includes(t));
        if (!ok) return false;
      }
      for (const t of terms) if (!p._hay.includes(t)) return false;
      return true;
    });
  }

  function sortPapers(list, key) {
    const byTitle = (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
    const out = list.slice();
    if (key === 'year-asc') out.sort((a, b) => a._year - b._year || byTitle(a, b));
    else if (key === 'title') out.sort(byTitle);
    else if (key === 'venue') out.sort((a, b) => a.venue.localeCompare(b.venue) || b._year - a._year || byTitle(a, b));
    else out.sort((a, b) => b._year - a._year || byTitle(a, b));
    return out;
  }

  function countTags(list) {
    const c = {}; list.forEach(p => p._tags.forEach(t => { c[t] = (c[t] || 0) + 1; })); return c;
  }

  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

  function searchLinks(title) {
    const q = encodeURIComponent(title);
    return [
      ['Google Scholar', 'https://scholar.google.com/scholar?q=' + q],
      ['Semantic Scholar', 'https://www.semanticscholar.org/search?q=' + q],
      ['arXiv', 'https://arxiv.org/search/?searchtype=title&query=' + q]
    ];
  }

  function toCSV(rows, cols) {
    const esc = v => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return [cols.join(',')].concat(rows.map(r => cols.map(c => esc(r[c])).join(','))).join('\n') + '\n';
  }

  const CSV_COLS = ['id', 'title', 'authors', 'year', 'venue', 'venue_detail', 'track', 'collection', 'tags',
    'mats_category', 'url', 'note', 'evidence', 'also_listed', 'added_by', 'added_on'];

  const api = { parseCSV, prepare, filterPapers, sortPapers, countTags, safeUrl, searchLinks, toCSV, CSV_COLS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- ブラウザ側 ----------
  const PAGE = 50;
  const $ = id => document.getElementById(id);
  let ALL = [], LABELS = {}, current = [], shown = 0;

  function readState() {
    const u = new URLSearchParams(location.search);
    return {
      q: u.get('q') || '', collection: u.get('collection') || '', venue: u.get('venue') || '',
      year: u.get('year') || '', mcat: u.get('mcat') || '', sort: u.get('sort') || 'year-desc',
      tags: (u.get('tags') || '').split(',').filter(Boolean),
      abstractOnly: u.get('abstract') === '1', bothOnly: u.get('both') === '1', tagAny: u.get('any') === '1'
    };
  }
  function writeState(s) {
    const u = new URLSearchParams();
    if (s.q) u.set('q', s.q);
    ['collection', 'venue', 'year', 'mcat'].forEach(k => { if (s[k]) u.set(k, s[k]); });
    if (s.sort !== 'year-desc') u.set('sort', s.sort);
    if (s.tags.length) u.set('tags', s.tags.join(','));
    if (s.abstractOnly) u.set('abstract', '1');
    if (s.bothOnly) u.set('both', '1');
    if (s.tagAny) u.set('any', '1');
    const qs = u.toString();
    try { history.replaceState(null, '', qs ? '?' + qs : location.pathname); } catch (e) { /* 埋め込み表示では無視 */ }
  }
  let state;

  function fillSelect(el, values, labelOf) {
    values.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = labelOf ? labelOf(v) : v; el.appendChild(o); });
  }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function renderTags(counts) {
    const box = $('tags'); box.textContent = '';
    const keys = Object.keys(LABELS.tags || {});
    Object.keys(countTags(ALL)).forEach(t => { if (!keys.includes(t)) keys.push(t); });
    keys.forEach(t => {
      const on = state.tags.includes(t);
      const n = counts[t] || 0;
      if (!on && !n) return;
      const b = el('button', 'chip'); b.type = 'button';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(document.createTextNode((LABELS.tags || {})[t] || t));
      b.appendChild(el('span', 'n', String(n)));
      b.title = t;
      b.onclick = () => { toggleTag(t); };
      box.appendChild(b);
    });
  }
  function toggleTag(t) {
    state.tags = state.tags.includes(t) ? state.tags.filter(x => x !== t) : state.tags.concat([t]);
    update();
  }

  const BADGES = { conference: '会議', mats: 'MATS', classic: '古典', intro: '入門', arxiv: 'arXiv新着' };

  function card(p) {
    const li = el('li', 'paper');
    const h = el('h2'); const url = safeUrl(p.url);
    if (url) { const a = el('a', null, p.title); a.href = url; a.target = '_blank'; a.rel = 'noopener'; h.appendChild(a); }
    else h.textContent = p.title;
    li.appendChild(h);
    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'badge', BADGES[p.collection] || p.collection));
    if (p.also_listed === 'yes') meta.appendChild(el('span', 'badge both', '会議とMATSの両方'));
    const bits = [p.venue_detail || p.venue, p.track, p.year].filter(Boolean);
    if (p.mats_category) bits.push('MATS分類：' + ((LABELS.mats_categories || {})[p.mats_category] || p.mats_category));
    if (p.evidence) bits.push(p.evidence);
    meta.appendChild(document.createTextNode(bits.join(' ・ ')));
    li.appendChild(meta);
    if (p.authors) li.appendChild(el('div', 'authors', p.authors));
    if (p.note) li.appendChild(el('div', 'note', p.note));
    if (p._tags.length) {
      const tg = el('div', 'ptags');
      p._tags.forEach(t => { const b = el('button', 'chip', (LABELS.tags || {})[t] || t); b.type = 'button'; b.title = 'このタグで絞り込む'; b.setAttribute('aria-pressed', state.tags.includes(t) ? 'true' : 'false'); b.onclick = () => toggleTag(t); tg.appendChild(b); });
      li.appendChild(tg);
    }
    const links = el('div', 'links');
    if (url) { const a = el('a', null, '元のページ'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; links.appendChild(a); }
    searchLinks(p.title).forEach(([name, href]) => {
      const a = el('a', 'search', name + 'で探す'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; links.appendChild(a);
    });
    li.appendChild(links);
    return li;
  }

  function renderMore() {
    const ol = $('results');
    current.slice(shown, shown + PAGE).forEach(p => ol.appendChild(card(p)));
    shown = Math.min(current.length, shown + PAGE);
    $('more').hidden = shown >= current.length;
    $('more').textContent = 'さらに表示（残り ' + (current.length - shown) + ' 件）';
  }

  function update() {
    state.q = $('q').value.trim();
    ['collection', 'venue', 'year', 'mcat', 'sort'].forEach(k => { state[k] = $(k).value; });
    state.abstractOnly = $('abstractOnly').checked; state.bothOnly = $('bothOnly').checked; state.tagAny = $('tagAny').checked;
    writeState(state);
    const filtered = filterPapers(ALL, state);
    current = sortPapers(filtered, state.sort);
    $('count').textContent = current.length + ' 件 / 全 ' + ALL.length + ' 件';
    renderTags(countTags(filtered));
    const ol = $('results'); ol.textContent = ''; shown = 0;
    if (!current.length) ol.appendChild(el('li', 'empty', '条件に合う論文がありません。条件を減らしてみてください。'));
    renderMore();
  }

  function applyStateToControls() {
    $('q').value = state.q;
    ['collection', 'venue', 'year', 'mcat', 'sort'].forEach(k => { $(k).value = state[k]; });
    $('abstractOnly').checked = state.abstractOnly; $('bothOnly').checked = state.bothOnly; $('tagAny').checked = state.tagAny;
  }

  async function load() {
    const inlineCsv = document.getElementById('papers-csv');
    const inlineLabels = document.getElementById('labels-json');
    const inlineRecent = document.getElementById('recent-csv');
    const csvText = inlineCsv ? inlineCsv.textContent : await (await fetch('data/papers.csv')).text();
    LABELS = inlineLabels ? JSON.parse(inlineLabels.textContent) : await (await fetch('data/labels.json')).json();
    // arXiv新着（scripts/collect.py が自動で作る）。無くても動く。
    let recentText = '';
    if (inlineRecent) recentText = inlineRecent.textContent;
    else if (!inlineCsv) {
      try { const r = await fetch('data/arxiv_recent.csv'); if (r.ok) recentText = await r.text(); } catch (e) { /* 無視 */ }
    }
    ALL = prepare(parseCSV(csvText).concat(recentText.trim() ? parseCSV(recentText) : []), LABELS);

    const uniq = f => Array.from(new Set(ALL.map(f).filter(Boolean)));
    fillSelect($('collection'), uniq(p => p.collection), v => (LABELS.collections || {})[v] || v);
    fillSelect($('venue'), uniq(p => p.venue).sort());
    fillSelect($('year'), uniq(p => String(p._year || '')).sort().reverse());
    fillSelect($('mcat'), uniq(p => p.mats_category), v => (LABELS.mats_categories || {})[v] || v);

    state = readState(); applyStateToControls();
    let timer;
    $('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 120); });
    ['collection', 'venue', 'year', 'mcat', 'sort', 'abstractOnly', 'bothOnly', 'tagAny'].forEach(id => $(id).addEventListener('change', update));
    $('more').addEventListener('click', renderMore);
    $('reset').addEventListener('click', () => {
      state = { q: '', collection: '', venue: '', year: '', mcat: '', sort: 'year-desc', tags: [], abstractOnly: false, bothOnly: false, tagAny: false };
      applyStateToControls(); update();
    });
    $('download').addEventListener('click', () => {
      const blob = new Blob(['\ufeff' + toCSV(current, CSV_COLS)], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'papers_filtered.csv';
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('copylink').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(location.href); $('copylink').textContent = 'コピーしました'; }
      catch (e) { $('copylink').textContent = 'コピーできませんでした'; }
      setTimeout(() => { $('copylink').textContent = 'この条件のリンクをコピー'; }, 1500);
    });
    update();
  }

  load().catch(err => {
    $('count').textContent = 'データを読み込めませんでした（' + err.message + '）。ローカルで開くときは README の手順で簡易サーバーを使ってください。';
  });
})(this);
