/* AI safety 用語集と出現頻度 — 依存なし。data/glossary.json と data/term_trends.csv を読み、
   折れ線グラフ（SVG）・四半期の表・用語集を描く。選んだ用語と表示はURLに残る（?terms=a,b&metric=papers）。 */
(function () {
  'use strict';
  const PALETTE = ['#2f6fdb', '#e8590c', '#2b9348', '#c2255c', '#7048e8', '#0c8599', '#b08900', '#5c5f66'];
  const MAX_SEL = 8;
  let G = [], ROWS = [], META = {}, QS = [], BY = {}, sel = [], metric = 'per_10k', cat = '';

  function parseCSV(text) {
    const lines = text.replace(/^\ufeff/, '').trim().split(/\r?\n/);
    const head = lines.shift().split(',');
    return lines.map(l => { const v = l.split(','); const o = {}; head.forEach((h, i) => o[h] = v[i]); return o; });
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v, m) => m === 'papers' ? String(v) : (v >= 10 ? v.toFixed(0) : v.toFixed(1));
  const val = (id, q, m) => { const r = BY[id] && BY[id][q]; return r ? +r[m] : 0; };
  const partialQ = () => new Set(ROWS.filter(r => r.partial === 'yes').map(r => r.quarter));

  function growth(id) {
    // 直近4四半期（途中の期を除く）の合計 ÷ その1年前の4四半期の合計（per_10k で比較）
    const pq = partialQ(); const full = QS.filter(q => !pq.has(q));
    if (full.length < 8) return null;
    const a = full.slice(-4).reduce((s, q) => s + val(id, q, 'per_10k'), 0);
    const b = full.slice(-8, -4).reduce((s, q) => s + val(id, q, 'per_10k'), 0);
    return b > 0 ? a / b : (a > 0 ? Infinity : null);
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (sel.length) p.set('terms', sel.join(','));
    if (metric !== 'per_10k') p.set('metric', metric);
    if (cat) p.set('cat', cat);
    history.replaceState(null, '', p.toString() ? '?' + p : location.pathname);
  }

  function toggle(id) {
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else if (sel.length < MAX_SEL) sel.push(id); else return;
    render();
  }

  function drawChart() {
    const W = 940, H = 340, L = 46, R = 12, T = 12, B = 46;
    const el = document.getElementById('chart');
    if (!sel.length) { el.innerHTML = '<p class="hint" style="padding:20px">下の表か用語集で用語を選ぶとグラフに表示されます。</p>'; return; }
    const max = Math.max(1e-9, ...sel.flatMap(id => QS.map(q => val(id, q, metric))));
    const nice = (() => { const e = Math.pow(10, Math.floor(Math.log10(max))); return [1, 2, 2.5, 5, 10].map(k => k * e).find(v => v >= max); })();
    const x = i => L + (W - L - R) * (QS.length === 1 ? 0.5 : i / (QS.length - 1));
    const y = v => T + (H - T - B) * (1 - v / nice);
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
    const pq = partialQ();
    QS.forEach((q, i) => { if (pq.has(q)) s += `<rect class="partial" x="${x(i) - 6}" y="${T}" width="12" height="${H - T - B}"><title>集計途中の期</title></rect>`; });
    for (let k = 0; k <= 4; k++) {
      const v = nice * k / 4;
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v, metric)}</text>`;
    }
    QS.forEach((q, i) => { if (q.endsWith('Q1')) s += `<text x="${x(i)}" y="${H - B + 16}" text-anchor="middle">${q.slice(0, 4)}</text>`; });
    s += `<text x="${L}" y="${H - 6}">${metric === 'papers' ? '論文の本数（四半期）' : '1万本あたりの本数（四半期）'}</text>`;
    sel.forEach((id, k) => {
      const c = PALETTE[k % PALETTE.length];
      const pts = QS.map((q, i) => `${x(i).toFixed(1)},${y(val(id, q, metric)).toFixed(1)}`).join(' ');
      s += `<polyline fill="none" stroke="${c}" stroke-width="2" points="${pts}"/>`;
      QS.forEach((q, i) => { s += `<circle cx="${x(i)}" cy="${y(val(id, q, metric))}" r="2.5" fill="${c}"><title>${esc(G.find(g => g.id === id).term)} ${q}${pq.has(q) ? '（途中）' : ''}: ${val(id, q, 'papers')}本（1万本あたり ${val(id, q, 'per_10k').toFixed(1)}）</title></circle>`; });
    });
    el.innerHTML = s + '</svg>';
  }

  function drawLegend() {
    document.getElementById('legend').innerHTML = sel.map((id, k) =>
      `<button class="chip" aria-pressed="true" data-id="${id}"><span class="sw" style="background:${PALETTE[k % PALETTE.length]}"></span>${esc(G.find(g => g.id === id).term)} ✕</button>`).join('');
  }

  function shown() { return G.filter(g => !cat || g.category === cat); }

  function drawTable() {
    const pq = partialQ();
    const terms = shown();
    let h = '<thead><tr><th>用語</th><th>直近4期 / 前年同期</th>' + QS.map(q => `<th>${q.replace('Q', ' Q')}${pq.has(q) ? '※' : ''}</th>`).join('') + '</tr></thead><tbody>';
    terms.forEach(g => {
      const vals = QS.map(q => val(g.id, q, metric)); const mx = Math.max(1e-9, ...vals);
      const gr = growth(g.id);
      h += `<tr><td class="term${sel.includes(g.id) ? ' on' : ''}" data-id="${g.id}" title="クリックでグラフに追加">${esc(g.term)}</td>` +
        `<td class="growth">${gr === null ? '–' : gr === Infinity ? '新規' : '×' + gr.toFixed(1)}</td>` +
        vals.map(v => `<td style="background:rgba(47,111,219,${(0.55 * v / mx).toFixed(2)})">${fmt(v, metric)}</td>`).join('') + '</tr>';
    });
    document.getElementById('table').innerHTML = h + '</tbody>';
    const wrap = document.querySelector('.tablewrap'); wrap.scrollLeft = wrap.scrollWidth; // 最新の期が見えるように
  }

  function spark(id) {
    const v = QS.map(q => val(id, q, 'per_10k')); const mx = Math.max(1e-9, ...v);
    const pts = v.map((y, i) => `${(i / (v.length - 1) * 80).toFixed(1)},${(22 - y / mx * 20).toFixed(1)}`).join(' ');
    return `<svg class="spark" width="80" height="24" aria-hidden="true"><polyline fill="none" stroke="var(--accent)" stroke-width="1.5" points="${pts}"/></svg>`;
  }

  function drawGlossary() {
    document.getElementById('glossary').innerHTML = shown().map(g => {
      const tot = QS.reduce((s, q) => s + val(g.id, q, 'papers'), 0);
      return `<article class="gcard">${spark(g.id)}<h3>${esc(g.term)}<span class="badge">${esc(g.category)}</span></h3>
        <div class="ja">${esc(g.ja)}</div><p>${esc(g.description)}</p>
        <div class="pat">検索したフレーズ: ${g.patterns.map(esc).join(' / ')}（${QS[0]}以降 計 ${tot.toLocaleString()} 本）</div>
        <div class="acts"><button class="linklike" data-id="${g.id}" type="button">${sel.includes(g.id) ? 'グラフから外す' : 'グラフに追加'}</button>
        ${g.explorer_tag ? `<a href="explorer.html?tags=${encodeURIComponent(g.explorer_tag)}">エクスプローラで論文を見る</a>` : ''}
        <a href="https://arxiv.org/search/?query=${encodeURIComponent('"' + g.patterns[0] + '"')}&searchtype=all&order=-announced_date_first" rel="noopener">arXivで探す</a></div></article>`;
    }).join('');
  }

  function render() { drawChart(); drawLegend(); drawTable(); drawGlossary(); syncURL(); }

  function downloadCSV() {
    const head = ['term_id', 'term', 'quarter', 'papers', 'total_papers', 'per_10k', 'partial'];
    const ids = new Set(shown().map(g => g.id));
    const body = ROWS.filter(r => ids.has(r.term_id)).map(r => head.map(h => r[h]).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [head.join(','), ...body].join('\n')], { type: 'text/csv' }));
    a.download = 'ai_safety_term_trends.csv'; a.click();
  }

  async function init() {
    [G, ROWS, META] = await Promise.all([
      fetch('data/glossary.json').then(r => r.json()),
      fetch('data/term_trends.csv').then(r => r.text()).then(parseCSV),
      fetch('data/term_trends_meta.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))]);
    QS = [...new Set(ROWS.map(r => r.quarter))].sort();
    ROWS.forEach(r => { (BY[r.term_id] = BY[r.term_id] || {})[r.quarter] = r; });
    const p = new URLSearchParams(location.search);
    metric = p.get('metric') === 'papers' ? 'papers' : 'per_10k';
    cat = p.get('cat') || '';
    sel = (p.get('terms') || '').split(',').filter(id => G.some(g => g.id === id)).slice(0, MAX_SEL);
    if (!p.has('terms')) sel = ['jailbreak', 'reward_hacking', 'sandbagging', 'scheming', 'sycophancy'].filter(id => G.some(g => g.id === id));
    document.getElementById('metric').value = metric;
    const cs = document.getElementById('cat');
    [...new Set(G.map(g => g.category))].forEach(c => cs.insertAdjacentHTML('beforeend', `<option>${esc(c)}</option>`));
    cs.value = cat;
    if (META.generated_on) document.getElementById('meta').textContent = `${META.generated_on} 時点の集計。`;
    document.getElementById('metric').onchange = e => { metric = e.target.value; render(); };
    cs.onchange = e => { cat = e.target.value; render(); };
    document.getElementById('clear').onclick = () => { sel = []; render(); };
    document.getElementById('csv').onclick = downloadCSV;
    document.body.addEventListener('click', e => {
      const t = e.target.closest('[data-id]'); if (t) toggle(t.dataset.id);
    });
    render();
  }
  init().catch(err => { document.getElementById('chart').textContent = 'データを読み込めませんでした: ' + err; });
})();
