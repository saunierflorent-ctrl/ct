{
const LWC = LightweightCharts;
const TICKERS = [['BTC-USD', 'BTC'], ['MSTR', 'MSTR'], ['ASST', 'ASST']];
const DEMO = !RADAR_CONFIG.scriptUrl || /[?&]demo/.test(location.search);
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => x == null ? '–' : (x * 100).toFixed(0) + ' %';
const pctS = x => x == null ? '–' : (x > 0 ? '+' : '') + (x * 100).toFixed(1).replace('.', ',') + ' %';
const dateFr = s => { const [y, m, d] = s.split('-'); return d + '.' + m + '.' + y; };

const LAYERS = [
  ['mm', 'MM50 / MM200', '#f0b90b'], ['bb', 'Bollinger', '#5d6b82'], ['ichi', 'Nuage Ichimoku', '#4caf50'], ['st', 'SuperTrend', '#ff6d00'], ['zones', 'Supports / résistances', '#b388ff'],
  ['obl', 'Obliques', '#29b6f6'], ['fib', 'Fibonacci', '#ff9800'], ['sig', 'Signaux passés', '#e6e9ef']
];
let shown = {};
try { shown = JSON.parse(localStorage.getItem('confluence-layers')) || {}; } catch (e) {}
LAYERS.forEach(l => { if (shown[l[0]] == null) shown[l[0]] = true; });
let current = (location.hash.slice(1) && TICKERS.find(t => t[0].replace(/[^A-Za-z0-9]/g, '') === location.hash.slice(1))) || TICKERS[0];
let data = null, charts = null;

/* ---------- Script Google et connexion ---------- */
let token = null;
try { token = localStorage.getItem('confluence-token'); } catch (e) {}
async function api(action, data) {
  const r = await fetch(RADAR_CONFIG.scriptUrl, { method: 'POST', body: JSON.stringify({ ...(data || {}), action, token }) });
  const j = await r.json();
  if (!j.ok) {
    if (j.erreur === 'AUTH') { setToken(null); showLogin(); throw new Error('Connexion nécessaire'); }
    throw new Error(j.erreur || 'Erreur du script');
  }
  return j;
}
function setToken(t) { token = t; try { t ? localStorage.setItem('confluence-token', t) : localStorage.removeItem('confluence-token'); } catch (e) {} }

function sheet(html) { $('sheet').innerHTML = html; $('sheet').hidden = !html; }
let loginEmail = '';
function showLogin(step, msg) {
  if (step === 'code') {
    sheet(`<form class="box" id="f-code"><h2>Code reçu par e-mail</h2><p>Envoyé à ${esc(loginEmail)} s'il fait partie des adresses autorisées. Valable 10 minutes.</p>
      <input id="i-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required>
      ${msg ? `<p class="bad">${esc(msg)}</p>` : ''}<button>Se connecter</button><button type="button" class="ghost" id="b-back">Changer d'adresse</button></form>`);
    $('i-code').focus();
  } else {
    sheet(`<form class="box" id="f-mail"><h2>Confluence Trading</h2><p>Entre ton adresse e-mail. Si elle est autorisée, tu reçois un code à 6 chiffres.</p>
      <input id="i-mail" type="email" autocomplete="email" placeholder="prenom@gmail.com" value="${esc(loginEmail)}" required>
      ${msg ? `<p class="bad">${esc(msg)}</p>` : ''}<button>Recevoir un code</button></form>`);
  }
}
$('sheet').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try {
    if (e.target.id === 'f-mail') {
      loginEmail = $('i-mail').value.trim();
      await api('login', { email: loginEmail });
      showLogin('code');
    } else if (e.target.id === 'f-code') {
      const j = await api('verify', { email: loginEmail, code: $('i-code').value });
      setToken(j.token); sheet(''); start();
    } else if (e.target.id === 'f-add') {
      const j = await api('adduser', { email: $('i-add').value.trim() });
      info.acces = j.acces; showMenu();
    }
  } catch (er) {
    if (e.target.id === 'f-add') { info.err = er.message; showMenu(); }
    else showLogin(e.target.id === 'f-code' ? 'code' : 'mail', er.message);
  }
});
let info = null;
async function showMenu() {
  if (DEMO) { sheet(`<div class="box"><h2>Mode démo</h2><p>Les réglages et la connexion apparaissent une fois le script Google relié.</p><button type="button" class="ghost" data-x="close">Fermer</button></div>`); return; }
  if (!info) { try { info = await api('info'); } catch (e) { return; } }
  const topic = info.topic || '';
  const acc = info.admin ? `<h3>Accès</h3><ul class="acc"><li>${esc(info.owner)} <small>(toi)</small></li>${(info.acces || []).map(m => `<li>${esc(m)} <button type="button" class="ghost sm" data-del="${esc(m)}">Retirer</button></li>`).join('')}</ul>
      <form id="f-add" class="row"><input id="i-add" type="email" placeholder="adresse d'un ami" required><button>Ajouter</button></form>${info.err ? `<p class="bad">${esc(info.err)}</p>` : ''}` : '';
  info.err = '';
  sheet(`<div class="box"><h2>Réglages</h2><p>Connecté : ${esc(info.email)}</p>
    <h3>Recevoir les alertes</h3><p>Installe l'app gratuite <b>ntfy</b> (App Store ou Google Play), touche « + » et abonne-toi au sujet :</p>
    <p class="topic"><code>${esc(topic)}</code> <button type="button" class="ghost sm" data-copy="${esc(topic)}">Copier</button></p>
    <p class="note">Garde ce nom pour toi et tes amis : toute personne qui le connaît reçoit les alertes.</p>
    ${acc}<div class="row"><button type="button" class="ghost" data-x="logout">Se déconnecter</button><button type="button" data-x="close">Fermer</button></div></div>`);
}
$('sheet').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'b-back') return showLogin('mail');
  if (b.dataset.x === 'close') return sheet('');
  if (b.dataset.x === 'logout') { try { await api('logout'); } catch (er) {} setToken(null); info = null; return showLogin('mail'); }
  if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copié'; } catch (er) {} return; }
  if (b.dataset.del) { b.disabled = true; try { info.acces = (await api('deluser', { email: b.dataset.del })).acces; } catch (er) { info.err = er.message; } showMenu(); }
});
$('menu').addEventListener('click', showMenu);

/* ---------- Données ---------- */
const cache = {};
async function load(ticker, force) {
  if (!force && cache[ticker]) return cache[ticker];
  if (ticker !== 'BTC-USD' && force) delete cache['BTC-USD'];
  let bars;
  if (DEMO) bars = demoBars(ticker);
  else {
    const j = await api('bars', { ticker });
    bars = j.bars.map(b => ({ t: b[0], o: b[1], h: b[2], l: b[3], c: b[4], v: b[5] }));
  }
  // Actions : le BTC sert de référence pour le signal de force relative
  const bench = ticker === 'BTC-USD' ? null : (await load('BTC-USD', force)).bars;
  return (cache[ticker] = { bars, a: radarAnalyze(bars, null, bench), at: new Date() });
}
function demoBars(ticker) { // série aléatoire reproductible, pour essayer l'app sans le script
  let x = ticker.length * 7919 + 17; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  let p = { 'BTC-USD': 30000, MSTR: 200, ASST: 5 }[ticker] || 100, drift = 0, bars = [];
  const d = new Date(); d.setDate(d.getDate() - 1300);
  for (let i = 0; i < 1300; i++) {
    if (i % 140 === 0) drift = (rnd() - 0.47) * 0.008;
    const o = p, c = o * (1 + drift + (rnd() - 0.5) * 0.05);
    bars.push({ t: d.toISOString().slice(0, 10), o, h: Math.max(o, c) * (1 + rnd() * 0.02), l: Math.min(o, c) * (1 - rnd() * 0.02), c, v: 1e6 * (0.5 + rnd() * 1.5) });
    p = c; d.setDate(d.getDate() + 1);
  }
  return bars;
}

/* ---------- Graphiques ---------- */
const base = {
  autoSize: true,
  layout: { background: { color: '#0f1115' }, textColor: '#8b93a1', fontSize: 11 },
  grid: { vertLines: { color: '#1b2029' }, horzLines: { color: '#1b2029' } },
  rightPriceScale: { borderColor: '#262c36' },
  timeScale: { borderColor: '#262c36' },
  crosshair: { mode: LWC.CrosshairMode.Normal },
  localization: { locale: 'fr-CH' }
};
function makeCharts() {
  const main = LWC.createChart($('main'), base);
  const rsi = LWC.createChart($('rsi'), { ...base, timeScale: { visible: false } });
  const macd = LWC.createChart($('macd'), base);
  const all = [main, rsi, macd];
  let syncing = false;
  all.forEach(c => c.timeScale().subscribeVisibleLogicalRangeChange(r => {
    if (syncing || !r) return; syncing = true;
    all.forEach(o => { if (o !== c) o.timeScale().setVisibleLogicalRange(r); });
    syncing = false;
  }));
  return { main, rsi, macd, series: [] };
}
function line(chart, color, width, extra) {
  return chart.addLineSeries({ color, lineWidth: width || 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra });
}
function draw() {
  const { bars, a } = data, n = bars.length, ind = a.ind;
  if (charts) { charts.main.remove(); charts.rsi.remove(); charts.macd.remove(); }
  charts = makeCharts();
  const ser = (arr, from) => arr.map((v, i) => ({ time: bars[i].t, value: v })).filter((p, i) => i >= (from || 0) && isFinite(p.value));

  const vol = charts.main.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  charts.main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
  vol.setData(bars.map(b => ({ time: b.t, value: b.v, color: b.c >= b.o ? 'rgba(38,166,154,.25)' : 'rgba(239,83,80,.25)' })));

  if (shown.bb) {
    line(charts.main, 'rgba(93,107,130,.8)').setData(ser(ind.bbUp));
    line(charts.main, 'rgba(93,107,130,.8)').setData(ser(ind.bbLo));
  }
  if (shown.ichi) {
    const lag = (arr) => ser(arr); // le nuage affiché au jour t a été calculé 26 séances plus tôt
    line(charts.main, 'rgba(76,175,80,.7)').setData(lag(ind.spanA));
    line(charts.main, 'rgba(239,83,80,.55)').setData(lag(ind.spanB));
  }
  if (shown.st) {
    line(charts.main, 'rgba(38,166,154,.9)', 1.5, { lineStyle: LWC.LineStyle.Dotted }).setData(bars.map((b, i) => ({ time: b.t, value: ind.stDir[i] === 1 ? ind.stLine[i] : NaN })).filter(p => isFinite(p.value)));
    line(charts.main, 'rgba(239,83,80,.9)', 1.5, { lineStyle: LWC.LineStyle.Dotted }).setData(bars.map((b, i) => ({ time: b.t, value: ind.stDir[i] === -1 ? ind.stLine[i] : NaN })).filter(p => isFinite(p.value)));
  }
  if (shown.mm) {
    line(charts.main, '#f0b90b', 1.5).setData(ser(ind.sma50));
    line(charts.main, '#e040fb', 1.5).setData(ser(ind.sma200));
  }
  const candles = charts.main.addCandlestickSeries({
    upColor: '#26a69a', downColor: '#ef5350', borderVisible: false, wickUpColor: '#26a69a', wickDownColor: '#ef5350'
  });
  candles.setData(bars.map(b => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
  const last = bars[n - 1].c, cur = a.current;

  const above = cur.zones.filter(z => z.centre > last).sort((p, q) => p.centre - q.centre).slice(0, 3);
  const below = cur.zones.filter(z => z.centre <= last).sort((p, q) => q.centre - p.centre).slice(0, 3);
  if (shown.zones) above.concat(below).forEach(z => candles.createPriceLine({
    price: z.centre, color: z.centre > last ? 'rgba(239,83,80,.75)' : 'rgba(38,166,154,.75)', lineWidth: 1 + Math.min(z.touches - 2, 2),
    lineStyle: LWC.LineStyle.Solid, axisLabelVisible: true, title: (z.centre > last ? 'R ' : 'S ') + z.touches + '×'
  }));
  if (shown.obl) cur.obliques.forEach(tl => line(charts.main, '#29b6f6', 2).setData([
    { time: bars[tl.i1].t, value: tl.y1 }, { time: bars[n - 1].t, value: radarLineAt(tl, n - 1) }
  ]));
  if (shown.fib && cur.fib) [0.382, 0.5, 0.618].forEach(r => candles.createPriceLine({
    price: cur.fib.niveaux[r], color: 'rgba(255,152,0,.8)', lineWidth: 1, lineStyle: LWC.LineStyle.Dashed,
    axisLabelVisible: false, title: 'Fib ' + (r * 100).toFixed(1).replace('.', ',')
  }));
  if (shown.sig) candles.setMarkers(a.trades.map(t => ({
    time: t.t, position: t.dir > 0 ? 'belowBar' : 'aboveBar', color: t.dir > 0 ? '#26a69a' : '#ef5350',
    shape: t.dir > 0 ? 'arrowUp' : 'arrowDown', text: String(t.score)
  })));

  const r = line(charts.rsi, '#b388ff', 1.5, { lastValueVisible: true });
  r.setData(ser(ind.rsi));
  [30, 70].forEach(v => r.createPriceLine({ price: v, color: '#3a4250', lineWidth: 1, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: false }));
  charts.macd.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false })
    .setData(ind.hist.map((v, i) => ({ time: bars[i].t, value: v, color: v >= 0 ? 'rgba(38,166,154,.6)' : 'rgba(239,83,80,.6)' })).filter(p => isFinite(p.value)));
  line(charts.macd, '#2962ff', 1.5).setData(ser(ind.macd));
  line(charts.macd, '#ff9800', 1).setData(ser(ind.macdSig));

  charts.main.timeScale().setVisibleLogicalRange({ from: n - 260, to: n + 8 });
}

/* ---------- Panneaux ---------- */
function panels() {
  const { a, bars } = data, row = a.current.row, v = row.verdict;
  const name = current[1];
  const head = v > 0 ? `<div class="verdict up">Confluence haussière</div>` : v < 0 ? `<div class="verdict down">Confluence baissière</div>`
    : `<div class="verdict">Pas de confluence</div>`;
  const since = v && a.current.depuis ? `<p class="note">Depuis la clôture du ${dateFr(a.current.depuis)}.</p>` : '';
  const total = a.signals.length;
  const bar = Array.from({ length: total }, (_, i) => `<i class="${i < row.bull ? 'u' : i >= total - row.bear ? 'd' : ''}"></i>`).join('');
  const items = RADAR_FAMILIES.map(fam => {
    const sigs = a.signals.filter(x => x[2] === fam);
    if (!sigs.length) return '';
    return `<li class="fam">${fam}</li>` + sigs.map(([k, lab]) => {
      const s = row.votes[k];
      const ar = !s ? '<span class="ar z">·</span>' : s.dir > 0 ? '<span class="ar u">▲</span>' : '<span class="ar d">▼</span>';
      const txt = s ? esc(s.texte) + (s.date !== row.t ? ' (' + dateFr(s.date) + ')' : '') : 'Rien à signaler';
      return `<li class="${s ? '' : 'off'}">${ar}<span><span class="n">${lab}</span><small>${txt}</small></span></li>`;
    }).join('');
  }).join('');
  $('now').innerHTML = `<h2>${name} · clôture du ${dateFr(row.t)} · ${radarFmt(row.c)}</h2>${head}
    <div class="score" title="${row.bull} haussiers, ${row.bear} baissiers">${bar}</div>
    <p class="note" style="margin-top:0">${row.bull} haussier${row.bull > 1 ? 's' : ''} (${row.famBull} famille${row.famBull > 1 ? 's' : ''}), ${row.bear} baissier${row.bear > 1 ? 's' : ''} (${row.famBear} famille${row.famBear > 1 ? 's' : ''}) sur ${total} signaux. Alerte à partir de ${a.params.minScore} signaux concordants venant d'au moins ${a.params.minFamilies} familles, avec ${a.params.maxAgainst} contraires au plus.</p>
    ${since}<ul class="sig">${items}</ul>`;

  const rowsFor = d => [5, 10, 20].map(h => {
    const s = a.stats[d].h[h];
    return `<tr><td>${h} séances</td><td>${s.n}</td><td>${pct(s.reussite)}</td><td>${pct(s.baseReussite)}</td><td>${pctS(s.moyenne)}</td></tr>`;
  }).join('');
  const first = dateFr(a.rows[0].t);
  $('bt').innerHTML = `<h2>Ce qu'auraient donné les alertes passées (depuis le ${first})</h2>
    ${[1, -1].map(d => `<p style="margin:8px 0 4px;font-weight:600;color:var(--${d > 0 ? 'up' : 'down'})">${a.stats[d].n} alerte${a.stats[d].n > 1 ? 's' : ''} ${d > 0 ? 'haussière' : 'baissière'}${a.stats[d].n > 1 ? 's' : ''}</p>
    <table><tr><th>Horizon</th><th>Nb</th><th>Bon sens</th><th>Hasard</th><th>Var. moy.</th></tr>${rowsFor(d)}</table>`).join('')}
    <p class="note">« Bon sens » : part des alertes suivies d'une variation dans le sens annoncé. « Hasard » : même mesure en entrant n'importe quel jour de la période. Sur peu d'alertes, l'écart n'est pas significatif.</p>`;
  $('maj').textContent = (DEMO ? 'Démo · ' : '') + 'Mis à jour ' + data.at.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
}

async function loadLog() {
  if (DEMO) { $('log').innerHTML = '<li>Aucune en mode démo.</li>'; return; }
  try {
    const j = await api('log');
    const L = (j.alertes || []).slice(0, 12);
    $('log').innerHTML = L.length ? L.map(x => `<li><b style="color:var(--${x.dir > 0 ? 'up' : 'down'})">${x.dir > 0 ? '▲' : '▼'} ${esc(x.nom)}</b> · ${dateFr(String(x.t))} · ${esc(radarFmt(x.prix))} · ${Number(x.score)} signaux</li>`).join('')
      : '<li>Aucune pour l\'instant.</li>';
  } catch (e) { $('log').innerHTML = '<li>Historique indisponible.</li>'; }
}

/* ---------- Interface ---------- */
function tabs() {
  $('tabs').innerHTML = TICKERS.map(t => `<button data-t="${t[0]}" aria-pressed="${t === current}">${t[1]}</button>`).join('');
}
function layers() {
  $('layers').innerHTML = LAYERS.map(([k, lab, col]) =>
    `<label><input type="checkbox" data-k="${k}" ${shown[k] ? 'checked' : ''}><span class="sw" style="background:${col}"></span>${lab}</label>`).join('');
}
async function show(t, force) {
  current = t; tabs();
  history.replaceState(null, '', '#' + t[0].replace(/[^A-Za-z0-9]/g, ''));
  $('maj').textContent = 'Chargement…'; $('banner').innerHTML = DEMO ? '<div class="demo">Mode démo : cours simulés. Les vrais cours s\'affichent une fois le script Google relié.</div>' : '';
  try {
    data = await load(t[0], force);
    if (current !== t) return;
    draw(); panels();
  } catch (e) {
    if (!DEMO && !token) return;
    $('banner').innerHTML = `<div class="err">Impossible de charger ${esc(t[1])} : ${esc(e.message)}</div>`;
    $('maj').textContent = '';
  }
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(TICKERS.find(t => t[0] === b.dataset.t)); });
$('layers').addEventListener('change', e => {
  shown[e.target.dataset.k] = e.target.checked;
  try { localStorage.setItem('confluence-layers', JSON.stringify(shown)); } catch (er) {}
  if (data) draw();
});
$('reload').addEventListener('click', () => { show(current, true); loadLog(); });
window.addEventListener('hashchange', () => {
  const t = TICKERS.find(x => x[0].replace(/[^A-Za-z0-9]/g, '') === location.hash.slice(1));
  if (t && t !== current) show(t);
});
function start() { show(current); loadLog(); }
layers();
if (!DEMO && !token) showLogin('mail'); else start();
if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
}
