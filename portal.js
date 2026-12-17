/* AI safety ポータル（index.html / fellowships.html / resources.html）の表示。依存なし。
   データは scripts/collect.py が毎週作り直す data/*.json と data/*.csv。
   外部APIから来た文字列は textContent でしか入れない（innerHTML を使わない）。 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function link(text, href) {
    const a = el('a', null, text);
    if (/^https?:\/\//i.test(href || '') || /^[\w.-]+\.html/.test(href || '')) a.href = href;
    if (/^https?:/i.test(href || '')) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  async function getJSON(path) {
    try { const r = await fetch(path, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }
  async function getText(path) {
    try { const r = await fetch(path, { cache: 'no-cache' }); return r.ok ? await r.text() : ''; } catch (e) { return ''; }
  }
  function parseCSV(text) {
    if (!text) return [];
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; rows.push(row); row = []; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    const head = rows.shift() || [];
    return rows.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(head.map((h, j) => [h.trim(), (r[j] || '').trim()])));
  }
  const num = n => Number(n || 0).toLocaleString('ja-JP');
  function fmtDate(s) {
    if (!s) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? `${+m[1]}年${+m[2]}月${+m[3]}日` : s;
  }
  function daysUntil(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    if (!m) return null;
    return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - TODAY) / 864e5);
  }
  function emptyMsg(box, text) { box.textContent = ''; box.appendChild(el('li', 'empty', text)); }
  const NOT_YET = '初回の自動収集のあとに表示されます。';

  // ---------- 日本語の表示名 ----------
  const JA = {
    status: { open: '募集中', upcoming: '募集前', closed: '締切済' },
    type: { 'Fellowship': 'フェローシップ', 'Bootcamp': 'ブートキャンプ', 'Course': 'コース', 'Immersive workshop': '合宿型ワークショップ',
      'Other': 'その他', 'Conference': 'カンファレンス', 'Hackathon': 'ハッカソン' },
    focus: { 'Technical': '技術', 'Governance': 'ガバナンス', 'General': '全般' },
    mode: { 'Online': 'オンライン', 'In person': '対面', 'Hybrid': 'ハイブリッド', 'Online or in person': 'オンラインまたは対面' },
    entryBar: { 'Low': '応募のハードル：低', 'Mid': '応募のハードル：中', 'High': '応募のハードル：高' },
    stipend: { 'Stipend included': '給付あり', 'Expenses covered': '費用支給', 'No stipend': '給付なし' },
    time: { 'Full-time': 'フルタイム', 'Part-time': 'パートタイム' },
    length: { 'Under 1 month': '1か月未満', '1–3 months': '1〜3か月', '3+ months': '3か月以上' },
    category: { 'General intro': '全体の入門', 'Technical alignment': '技術的アライメント', 'Governance': 'ガバナンス', 'Strategy': '戦略' },
    courseType: { 'Curriculum': 'コース・教材', 'Reading list': '読書リスト' }
  };
  const ja = (group, v) => (JA[group] && JA[group][v]) || v;

  function deadlineText(p) {
    if (p.status === 'open') {
      if (!p.applicationsClose) return '締切：記載なし（随時など）';
      const d = daysUntil(p.applicationsClose);
      return `締切 ${fmtDate(p.applicationsClose)}` + (d != null && d >= 0 ? `（あと${d}日）` : '');
    }
    if (p.status === 'upcoming') return '募集開始前';
    return p.applicationsClose ? `締切済（${fmtDate(p.applicationsClose)}）` : '締切済';
  }
  function startText(p) {
    if (p.startDateApprox) return `開始：${p.startDateApprox}`;
    return p.startDate ? `開始 ${fmtDate(p.startDate)}` + (p.endDate ? ` 〜 ${fmtDate(p.endDate)}` : '') : '';
  }

  // ---------- トップページ ----------
  async function home() {
    const [st, fel, recentText, metrics, papersText] = await Promise.all([
      getJSON('data/site_status.json'), getJSON('data/fellowships.json'), getText('data/arxiv_recent.csv'),
      getJSON('data/classic_metrics.json'), getText('data/papers.csv')]);

    if (st) {
      const e = st.explorer || {}, g = st.glossary || {}, c = st.classic || {}, i = st.intro || {}, f = st.fellowships || {};
      $('stat-explorer').textContent = `手選び ${num(e.curated)} 本` + (e.arxiv_recent ? ` ＋ arXiv新着 ${num(e.arxiv_recent)} 本（直近${e.arxiv_window_days || 30}日、${fmtDate(e.arxiv_updated)}更新）` : '');
      $('stat-glossary').textContent = `${num(g.terms)} 語` + (g.trends_updated ? `・出現頻度は${fmtDate(g.trends_updated)}集計` : '');
      $('stat-classic').textContent = `${num(c.count)} 本` + (c.citations_updated ? `・被引用数は${fmtDate(c.citations_updated)}更新` : '');
      $('stat-intro').textContent = `研究会のおすすめ ${num(i.curated)} 件` + (i.courses ? ` ＋ コース・読書リスト ${num(i.courses)} 件（${fmtDate(i.updated)}更新）` : '');
      $('stat-fellowships').textContent = f.count ? `募集中 ${num(f.open)} 件・募集前 ${num(f.upcoming)} 件（${fmtDate(f.updated)}更新）` : NOT_YET;
      $('updated').textContent = ` 最終更新：${fmtDate(st.generated_on)}。` +
        ((st.errors || []).length ? `（前回は ${st.errors.map(x => x.job).join('・')} の取得に失敗し、前のデータを表示しています）` : '');
    }

    // 締切が近い募集中のプログラム
    const dl = $('deadlines');
    const open = ((fel && fel.items) || []).filter(p => p.status === 'open' && p.applicationsClose && daysUntil(p.applicationsClose) >= 0)
      .sort((a, b) => a.applicationsClose.localeCompare(b.applicationsClose)).slice(0, 6);
    if (!fel) emptyMsg(dl, NOT_YET);
    else if (!open.length) emptyMsg(dl, '締切の決まっている募集中のプログラムはいまありません。');
    else {
      dl.textContent = '';
      open.forEach(p => {
        const li = el('li'); const d = daysUntil(p.applicationsClose);
        if (d <= 7) li.appendChild(el('span', 'badge soon', `あと${d}日`));
        li.appendChild(link(p.name, p.url));
        li.appendChild(el('span', 'sub', [`締切 ${fmtDate(p.applicationsClose)}`, (p.focus || []).map(x => ja('focus', x)).join('・'), p.location || ja('mode', p.mode)].filter(Boolean).join('｜')));
        dl.appendChild(li);
      });
    }

    // arXiv 新着
    const np = $('newpapers');
    const recent = parseCSV(recentText).sort((a, b) => (b.added_on + b.id).localeCompare(a.added_on + a.id)).slice(0, 6);
    if (!recent.length) emptyMsg(np, NOT_YET);
    else {
      np.textContent = '';
      recent.forEach(p => {
        const li = el('li'); li.appendChild(link(p.title, p.url));
        const terms = (/【一致した用語】([^｜]+)/.exec(p.note) || [])[1] || '';
        li.appendChild(el('span', 'sub', [fmtDate(p.added_on), p.authors, terms].filter(Boolean).join('｜')));
        np.appendChild(li);
      });
    }

    // 被引用数の多い古典・重要論文
    const tc = $('topclassics');
    const papers = parseCSV(papersText).filter(p => p.collection === 'classic');
    const m = (metrics && metrics.papers) || {};
    const ranked = papers.filter(p => m[p.id]).sort((a, b) => m[b.id].citations - m[a.id].citations).slice(0, 8);
    if (!ranked.length) {
      tc.textContent = '';
      papers.slice(0, 8).forEach(p => { const li = el('li'); li.appendChild(link(p.title, p.url)); li.appendChild(el('span', 'sub', `${p.year}｜${p.authors}`)); tc.appendChild(li); });
      if (!papers.length) emptyMsg(tc, 'データを読み込めませんでした。');
    } else {
      tc.textContent = '';
      ranked.forEach(p => {
        const li = el('li'); li.appendChild(link(p.title, p.url));
        li.appendChild(el('span', 'sub', `${p.year}｜${p.authors}｜被引用 ${num(m[p.id].citations)}（Semantic Scholar、${fmtDate(metrics.fetched_on)}時点）`));
        tc.appendChild(li);
      });
    }
  }

  // ---------- 一覧ページの共通部品 ----------
  function fillSelect(sel, values, labelOf) {
    values.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = labelOf ? labelOf(v) : v; sel.appendChild(o); });
  }
  function sourceNote(meta) {
    const p = $('source');
    if (!p || !meta) return;
    p.textContent = '';
    p.append('この一覧は ');
    p.appendChild(link(meta.attribution || 'AISafety.com', meta.source_url || 'https://aisafety.com/'));
    p.append(` のデータ（${meta.license || 'CC-BY-4.0'}）を ${fmtDate(meta.fetched_on)} に取得したものです。説明文は元のデータの英語のままです。条件や締切は応募の前に必ず各プログラムの公式ページで確かめてください。`);
  }

  // ---------- フェローシップ ----------
  async function fellowships() {
    const data = await getJSON('data/fellowships.json');
    const list = $('list');
    if (!data || !(data.items || []).length) { emptyMsg(list, NOT_YET); $('count').textContent = ''; return; }
    sourceNote(data.meta);
    const items = data.items;
    const uniq = f => Array.from(new Set(items.flatMap(f).filter(Boolean)));
    fillSelect($('type'), uniq(p => p.type), v => ja('type', v));
    fillSelect($('focus'), uniq(p => p.focus), v => ja('focus', v));
    fillSelect($('mode'), uniq(p => [p.mode]), v => ja('mode', v));
    fillSelect($('stipend'), uniq(p => [p.stipend]), v => ja('stipend', v));
    const u = new URLSearchParams(location.search);
    ['status', 'type', 'focus', 'mode', 'stipend', 'q'].forEach(k => { if (u.get(k) != null && $(k)) $(k).value = u.get(k); });

    function render() {
      const s = { status: $('status').value, type: $('type').value, focus: $('focus').value, mode: $('mode').value,
        stipend: $('stipend').value, q: $('q').value.trim().toLowerCase() };
      const words = s.q.split(/\s+/).filter(Boolean);
      const shown = items.filter(p =>
        (!s.status || (s.status === 'active' ? p.status !== 'closed' : p.status === s.status)) &&
        (!s.type || (p.type || []).includes(s.type)) && (!s.focus || (p.focus || []).includes(s.focus)) &&
        (!s.mode || p.mode === s.mode) && (!s.stipend || p.stipend === s.stipend) &&
        words.every(w => [p.name, p.description, p.location].join(' ').toLowerCase().includes(w)));
      const qs = new URLSearchParams(Object.entries(s).filter(([k, v]) => v && !(k === 'status' && v === 'active')));
      try { history.replaceState(null, '', qs.toString() ? '?' + qs : location.pathname); } catch (e) { /* 無視 */ }
      $('count').textContent = `${shown.length} 件 / 全 ${items.length} 件`;
      list.textContent = '';
      if (!shown.length) { emptyMsg(list, '条件に合うプログラムがありません。'); return; }
      shown.forEach(p => {
        const li = el('li', 'item');
        const h = el('h3'); h.appendChild(link(p.name, p.url)); li.appendChild(h);
        const meta = el('div', 'meta');
        meta.appendChild(el('span', 'badge ' + p.status, ja('status', p.status)));
        const d = p.status === 'open' ? daysUntil(p.applicationsClose) : null;
        if (d != null && d >= 0 && d <= 7) meta.appendChild(el('span', 'badge soon', `あと${d}日`));
        meta.append([deadlineText(p), startText(p)].filter(Boolean).join('｜'));
        li.appendChild(meta);
        li.appendChild(el('div', 'meta', [(p.type || []).map(x => ja('type', x)).join('・'), (p.focus || []).map(x => ja('focus', x)).join('・'),
          p.location, ja('mode', p.mode), ja('time', p.timeCommitment), ja('length', p.lengthBucket), ja('stipend', p.stipend), ja('entryBar', p.entryBar)]
          .filter(Boolean).join('｜')));
        if (p.description) li.appendChild(el('p', 'desc', p.description));
        list.appendChild(li);
      });
    }
    ['status', 'type', 'focus', 'mode', 'stipend'].forEach(id => $(id).addEventListener('change', render));
    let t; $('q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 120); });
    render();
  }

  // ---------- 入門資料 ----------
  async function resources() {
    const [data, papersText] = await Promise.all([getJSON('data/courses.json'), getText('data/papers.csv')]);
    // 研究会のおすすめ（papers.csv の intro）
    const picks = parseCSV(papersText).filter(p => p.collection === 'intro');
    const pl = $('picks'); pl.textContent = '';
    picks.forEach(p => {
      const li = el('li', 'item');
      const h = el('h3'); h.appendChild(link(p.title, p.url)); li.appendChild(h);
      li.appendChild(el('div', 'meta', [p.authors, p.venue, p.year].filter(Boolean).join('｜')));
      if (p.note) li.appendChild(el('p', 'desc', p.note));
      pl.appendChild(li);
    });
    if (!picks.length) emptyMsg(pl, 'データを読み込めませんでした。');

    const list = $('list');
    if (!data || !(data.items || []).length) { emptyMsg(list, NOT_YET); $('count').textContent = ''; return; }
    sourceNote(data.meta);
    const items = data.items;
    fillSelect($('category'), Array.from(new Set(items.flatMap(c => c.category || []))), v => ja('category', v));
    fillSelect($('ctype'), Array.from(new Set(items.map(c => c.courseType).filter(Boolean))), v => ja('courseType', v));
    function render() {
      const cat = $('category').value, ct = $('ctype').value, words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = items.filter(c => (!cat || (c.category || []).includes(cat)) && (!ct || c.courseType === ct) &&
        words.every(w => [c.name, c.description, c.organizer].join(' ').toLowerCase().includes(w)));
      $('count').textContent = `${shown.length} 件 / 全 ${items.length} 件`;
      list.textContent = '';
      if (!shown.length) { emptyMsg(list, '条件に合う資料がありません。'); return; }
      shown.forEach(c => {
        const li = el('li', 'item');
        if (c.featuredTagline) li.appendChild(el('div', 'featured', '★ ' + c.featuredTagline));
        const h = el('h3'); h.appendChild(link(c.name, c.url)); li.appendChild(h);
        li.appendChild(el('div', 'meta', [c.organizer, ja('courseType', c.courseType), (c.category || []).map(x => ja('category', x)).join('・')].filter(Boolean).join('｜')));
        if (c.description) li.appendChild(el('p', 'desc', c.description));
        list.appendChild(li);
      });
    }
    ['category', 'ctype'].forEach(id => $(id).addEventListener('change', render));
    let t; $('q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 120); });
    render();
  }

  const page = document.body.dataset.page;
  const run = { home, fellowships, resources }[page];
  if (run) run().catch(err => { console.error(err); });
})();
