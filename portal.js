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
    courseType: { 'Curriculum': 'コース・教材', 'Reading list': '読書リスト' },
    eventType: { 'Conference': 'カンファレンス', 'Workshop': 'ワークショップ', 'Talk': '講演', 'Meetup': 'ミートアップ',
      'Hackathon': 'ハッカソン', 'Protest': 'デモ・抗議', 'Course': 'コース', 'Other': 'その他' },
    cost: { 'Free': '無料', 'Pay to attend': '有料', 'Pay to attend (assistance available)': '有料（補助あり）' },
    orgCategory: { 'Empirical research': '実証研究', 'Conceptual research': '概念・理論研究', 'Governance': 'ガバナンス・政策',
      'Funding': '助成', 'Advocacy': '啓発・アドボカシー', 'Training and education': '教育・研修', 'Research support': '研究支援',
      'Career support': 'キャリア支援', 'Strategy': '戦略', 'Forecasting': '予測', 'Capabilities research': '能力研究（AI企業など）',
      'Resource': '資料', 'Blog': 'ブログ', 'Newsletter': 'ニュースレター', 'Podcast': 'ポッドキャスト', 'Video': '動画' },
    orgStatus: { 'Active': '活動中', 'Inactive': '活動停止' },
    grantStatus: { open: '募集中', invite: '招待制', closed: '募集停止中' },
    who: { 'Individuals': '個人', 'Nonprofits': '非営利団体', 'For-profits': '営利企業', 'Universities': '大学' },
    grantType: { 'Fund': 'ファンド', 'Grant program': '助成プログラム', 'Platform': 'プラットフォーム' }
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
    const [st, fel, recentText, metrics, papersText, evs, grs] = await Promise.all([
      getJSON('data/site_status.json'), getJSON('data/fellowships.json'), getText('data/arxiv_recent.csv'),
      getJSON('data/classic_metrics.json'), getText('data/papers.csv'), getJSON('data/events.json'), getJSON('data/grants.json')]);

    if (st) {
      const e = st.explorer || {}, g = st.glossary || {}, c = st.classic || {}, i = st.intro || {}, f = st.fellowships || {};
      $('stat-explorer').textContent = `手選び ${num(e.curated)} 本` + (e.arxiv_recent ? ` ＋ arXiv新着 ${num(e.arxiv_recent)} 本（直近${e.arxiv_window_days || 30}日、${fmtDate(e.arxiv_updated)}更新）` : '');
      $('stat-glossary').textContent = `${num(g.terms)} 語` + (g.trends_updated ? `・出現頻度は${fmtDate(g.trends_updated)}集計` : '');
      $('stat-classic').textContent = `${num(c.count)} 本` + (c.citations_updated ? `・被引用数は${fmtDate(c.citations_updated)}更新` : '');
      $('stat-intro').textContent = `研究会のおすすめ ${num(i.curated)} 件` + (i.courses ? ` ＋ コース・読書リスト ${num(i.courses)} 件（${fmtDate(i.updated)}更新）` : '');
      $('stat-fellowships').textContent = f.count ? `募集中 ${num(f.open)} 件・募集前 ${num(f.upcoming)} 件（${fmtDate(f.updated)}更新）` : NOT_YET;
      const ev = st.events || {}, og = st.organizations || {}, gr = st.grants || {};
      $('stat-grants').textContent = gr.count ? `募集中 ${num(gr.open)} 件（${fmtDate(gr.updated)}更新）` : NOT_YET;
      $('stat-events').textContent = ev.count ? `これからのイベント ${num(ev.count)} 件（${fmtDate(ev.updated)}更新）` : NOT_YET;
      $('stat-orgs').textContent = og.count ? `活動中 ${num(og.active)} 組織` + (og.with_x ? `・X アカウント ${num(og.with_x)} 件` : '') + `（${fmtDate(og.updated)}更新）` : NOT_YET;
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

    // 締切が近いグラント
    const gd = $('grantdeadlines');
    const gopen = ((grs && grs.items) || []).filter(g => g.status === 'open' && g.deadline && daysUntil(g.deadline) >= 0)
      .sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 5);
    if (!grs) emptyMsg(gd, NOT_YET);
    else if (!gopen.length) emptyMsg(gd, '締切の決まっている募集中のグラントはいまありません（随時募集のものは一覧にあります）。');
    else {
      gd.textContent = '';
      gopen.forEach(g => {
        const li = el('li'); const d = daysUntil(g.deadline);
        if (d <= 7) li.appendChild(el('span', 'badge soon', `あと${d}日`));
        li.appendChild(link(g.name, g.url));
        li.appendChild(el('span', 'sub', [`締切 ${fmtDate(g.deadline)}`, g.grantSize, (g.whoCanApply || []).map(x => ja('who', x)).join('・')].filter(Boolean).join('｜')));
        gd.appendChild(li);
      });
    }

    // 近日のイベント
    const up = $('upcoming');
    const soon = ((evs && evs.items) || []).slice(0, 6);
    if (!evs) emptyMsg(up, NOT_YET);
    else if (!soon.length) emptyMsg(up, 'これからのイベントはいまありません。');
    else {
      up.textContent = '';
      soon.forEach(e => {
        const li = el('li'); li.appendChild(link(e.name, e.url));
        li.appendChild(el('span', 'sub', [eventDate(e), (e.type || []).map(x => ja('eventType', x)).join('・'), e.location || ja('mode', e.mode), e.host].filter(Boolean).join('｜')));
        up.appendChild(li);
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

  function eventDate(e) {
    if (!e.startDate) return '';
    return fmtDate(e.startDate) + (e.endDate && e.endDate !== e.startDate ? ` 〜 ${fmtDate(e.endDate)}` : '');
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


  // ---------- イベント ----------
  async function events() {
    const data = await getJSON('data/events.json');
    const list = $('list');
    if (!data || !(data.items || []).length) { emptyMsg(list, NOT_YET); $('count').textContent = ''; return; }
    sourceNote(data.meta);
    const items = data.items;
    const uniq = f => Array.from(new Set(items.flatMap(f).filter(Boolean)));
    fillSelect($('type'), uniq(e => e.type), v => ja('eventType', v));
    fillSelect($('mode'), uniq(e => [e.mode]), v => ja('mode', v));
    fillSelect($('cost'), uniq(e => e.cost), v => ja('cost', v));
    function render() {
      const t = $('type').value, m = $('mode').value, c = $('cost').value, open = $('openOnly').checked;
      const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = items.filter(e => (!t || (e.type || []).includes(t)) && (!m || e.mode === m) && (!c || (e.cost || []).includes(c)) &&
        (!open || e.status === 'open') && words.every(w => [e.name, e.description, e.host, e.location].join(' ').toLowerCase().includes(w)));
      $('count').textContent = `${shown.length} 件 / 全 ${items.length} 件`;
      list.textContent = '';
      if (!shown.length) { emptyMsg(list, '条件に合うイベントがありません。'); return; }
      shown.forEach(e => {
        const li = el('li', 'item');
        const h = el('h3'); h.appendChild(link(e.name, e.url)); li.appendChild(h);
        const meta = el('div', 'meta');
        meta.appendChild(el('span', 'badge ' + e.status, e.status === 'open' ? '受付中' : ja('status', e.status)));
        const dl = e.status === 'open' && e.applicationsClose ? `${e.deadlineType === 'Register' ? '登録' : '申込'}締切 ${fmtDate(e.applicationsClose)}` : '';
        meta.append([eventDate(e), dl].filter(Boolean).join('｜'));
        li.appendChild(meta);
        li.appendChild(el('div', 'meta', [(e.type || []).map(x => ja('eventType', x)).join('・'), e.location, ja('mode', e.mode),
          (e.cost || []).map(x => ja('cost', x)).join('・'), e.host ? '主催：' + e.host : ''].filter(Boolean).join('｜')));
        if (e.description) li.appendChild(el('p', 'desc', e.description));
        list.appendChild(li);
      });
    }
    ['type', 'mode', 'cost', 'openOnly'].forEach(id => $(id).addEventListener('change', render));
    let tm; $('q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(render, 120); });
    render();
  }

  // ---------- 組織 ----------
  async function organizations() {
    const [data, socials] = await Promise.all([getJSON('data/organizations.json'), getJSON('data/org_socials.json')]);
    const list = $('list');
    if (!data || !(data.items || []).length) { emptyMsg(list, NOT_YET); $('count').textContent = ''; return; }
    sourceNote(data.meta);
    const so = (socials && socials.orgs) || {};
    const items = data.items;
    fillSelect($('category'), Array.from(new Set(items.flatMap(o => o.category || []))).sort(), v => ja('orgCategory', v));
    const u = new URLSearchParams(location.search);
    if (u.get('category')) $('category').value = u.get('category');
    function render() {
      const cat = $('category').value, st = $('ostatus').value, xOnly = $('xOnly').checked;
      const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = items.filter(o => (!cat || (o.category || []).includes(cat)) && (!st || o.status === st) &&
        (!xOnly || (so[o.id] && so[o.id].x)) && words.every(w => [o.name, o.shortName, o.description].join(' ').toLowerCase().includes(w)));
      $('count').textContent = `${shown.length} 組織 / 全 ${items.length} 組織`;
      list.textContent = '';
      if (!shown.length) { emptyMsg(list, '条件に合う組織がありません。'); return; }
      shown.forEach(o => {
        const li = el('li', 'item');
        const h = el('h3'); h.appendChild(link(o.name, o.url)); li.appendChild(h);
        li.appendChild(el('div', 'meta', [(o.category || []).map(x => ja('orgCategory', x)).join('・'),
          o.status !== 'Active' ? ja('orgStatus', o.status) : ''].filter(Boolean).join('｜')));
        if (o.description) li.appendChild(el('p', 'desc', o.description));
        const s = so[o.id];
        if (s && (s.x || s.bluesky)) {
          const f = el('div', 'follow');
          if (s.x && /^[A-Za-z0-9_]{1,15}$/.test(s.x)) f.appendChild(link('X @' + s.x, 'https://x.com/' + s.x));
          if (s.bluesky && /^[A-Za-z0-9.\-:]+$/.test(s.bluesky)) f.appendChild(link('Bluesky @' + s.bluesky, 'https://bsky.app/profile/' + s.bluesky));
          li.appendChild(f);
        }
        list.appendChild(li);
      });
    }
    ['category', 'ostatus', 'xOnly'].forEach(id => $(id).addEventListener('change', render));
    let tm; $('q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(render, 120); });
    render();
  }

  // ---------- グラント ----------
  async function grants() {
    const data = await getJSON('data/grants.json');
    const list = $('list');
    if (!data || !(data.items || []).length) { emptyMsg(list, NOT_YET); $('count').textContent = ''; return; }
    sourceNote(data.meta);
    const items = data.items;
    fillSelect($('who'), Array.from(new Set(items.flatMap(g => g.whoCanApply || []))), v => ja('who', v));
    fillSelect($('gtype'), Array.from(new Set(items.map(g => g.type).filter(Boolean))), v => ja('grantType', v));
    function render() {
      const st = $('gstatus').value, who = $('who').value, ty = $('gtype').value, dOnly = $('deadlineOnly').checked;
      const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const today = new Date().toISOString().slice(0, 10);
      const shown = items.filter(g => (!st || g.status === st) && (!who || (g.whoCanApply || []).includes(who)) && (!ty || g.type === ty) &&
        (!dOnly || (g.deadline && g.deadline >= today)) && words.every(w => [g.name, g.description].join(' ').toLowerCase().includes(w)));
      $('count').textContent = `${shown.length} 件 / 全 ${items.length} 件`;
      list.textContent = '';
      if (!shown.length) { emptyMsg(list, '条件に合うグラントがありません。'); return; }
      shown.forEach(g => {
        const li = el('li', 'item');
        if (g.featuredTagline) li.appendChild(el('div', 'featured', '★ ' + g.featuredTagline));
        const h = el('h3'); h.appendChild(link(g.name, g.url)); li.appendChild(h);
        const meta = el('div', 'meta');
        meta.appendChild(el('span', 'badge ' + (g.status === 'open' ? 'open' : g.status === 'invite' ? 'upcoming' : ''), ja('grantStatus', g.status)));
        const d = g.status === 'open' && g.deadline ? daysUntil(g.deadline) : null;
        if (d != null && d >= 0 && d <= 7) meta.appendChild(el('span', 'badge soon', `あと${d}日`));
        let when = '';
        if (g.status === 'open') when = g.deadline ? (d != null && d >= 0 ? `締切 ${fmtDate(g.deadline)}（あと${d}日）` : `締切 ${fmtDate(g.deadline)}`) : '随時募集';
        meta.append([when, g.grantSize].filter(Boolean).join('｜'));
        li.appendChild(meta);
        li.appendChild(el('div', 'meta', [ja('grantType', g.type), (g.whoCanApply || []).length ? '応募できる人：' + g.whoCanApply.map(x => ja('who', x)).join('・') : ''].filter(Boolean).join('｜')));
        if (g.description) li.appendChild(el('p', 'desc', g.description));
        list.appendChild(li);
      });
    }
    ['gstatus', 'who', 'gtype', 'deadlineOnly'].forEach(id => $(id).addEventListener('change', render));
    let tm; $('q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(render, 120); });
    render();
  }

  const page = document.body.dataset.page;
  const run = { home, fellowships, resources, events, organizations, grants }[page];
  if (run) run().catch(err => { console.error(err); });
})();
