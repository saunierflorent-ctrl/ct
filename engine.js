/* Confluence Trading : moteur d'analyse technique partagé par l'app web et le script Google.
   Aucune dépendance. Bougies : [{t:'AAAA-MM-JJ', o, h, l, c, v}], de la plus ancienne à la plus récente.
   Règle anti-biais : le signal du jour t n'utilise que les bougies 0..t (les points hauts/bas ne
   sont pris en compte qu'une fois confirmés, soit "pivot" séances plus tard). */

var RADAR_DEFAULTS = {
  pivot: 5,          // séances de part et d'autre pour valider un point haut / bas
  srLookback: 250,   // historique utilisé pour les zones de support / résistance
  srTolAtr: 0.6,     // largeur de regroupement des niveaux, en ATR
  srTouches: 2,      // nombre minimal de contacts pour qu'une zone compte
  tlLookback: 150,   // historique des lignes de tendance
  fibLookback: 120,  // fenêtre du dernier grand mouvement pour Fibonacci
  fibTolAtr: 0.3,
  volMult: 1.5,      // volume minimal d'une cassure, en multiple de la moyenne 20 j
  divMaxGap: 60,     // écart maximal entre les deux creux / sommets d'une divergence
  window: 3,         // un signal reste actif pendant N séances
  minScore: 6,       // nombre de signaux concordants pour une alerte
  minFamilies: 3,    // ... venant d'au moins N familles différentes
  maxAgainst: 2,     // nombre maximal de signaux contraires tolérés
  cooldown: 10,      // pas de nouvelle alerte dans le même sens pendant N séances
  backtestDays: 750
};

// [clé, libellé, famille] : la convergence exige des familles différentes, pour ne pas compter
// trois fois la même information (ex. trois indicateurs de momentum).
var RADAR_SIGNALS = [
  ['tendance', 'Tendance MM50 / MM200', 'Tendance'],
  ['croisement', 'Croisement MM50 / MM200', 'Tendance'],
  ['ichimoku', 'Ichimoku', 'Tendance'],
  ['supertrend', 'SuperTrend', 'Tendance'],
  ['adx', 'ADX / DMI', 'Tendance'],
  ['macd', 'MACD', 'Momentum'],
  ['rsi', 'RSI survente / surachat', 'Momentum'],
  ['stochrsi', 'Stoch RSI', 'Momentum'],
  ['obv', 'OBV (volume cumulé)', 'Volume'],
  ['volume', 'Séance à fort volume', 'Volume'],
  ['sr', 'Supports / résistances', 'Structure'],
  ['oblique', 'Lignes de tendance', 'Structure'],
  ['fib', 'Retracements de Fibonacci', 'Structure'],
  ['donchian', 'Plus haut / bas 20 séances', 'Structure'],
  ['divergence', 'Divergence RSI', 'Retournement'],
  ['bollinger', 'Bandes de Bollinger', 'Retournement'],
  ['bougies', 'Figures de bougies', 'Retournement'],
  ['relatif', 'Force relative face au BTC', 'Force relative']
];
var RADAR_FAMILIES = ['Tendance', 'Momentum', 'Volume', 'Structure', 'Retournement', 'Force relative'];

function radarFmt(x) {
  if (x == null || !isFinite(x)) return '–';
  var a = Math.abs(x);
  var d = a >= 1000 ? 0 : a >= 10 ? 2 : 3;
  return x.toLocaleString('fr-CH', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/* ---------- Indicateurs ---------- */
function radarSma(a, n) {
  var out = new Array(a.length).fill(NaN), s = 0;
  for (var i = 0; i < a.length; i++) {
    s += a[i];
    if (i >= n) s -= a[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}
function radarEma(a, n) {
  var out = new Array(a.length).fill(NaN), k = 2 / (n + 1);
  for (var i = 0; i < a.length; i++) out[i] = i === 0 ? a[0] : a[i] * k + out[i - 1] * (1 - k);
  return out;
}
function radarWilder(a, n, startIdx) { // moyenne lissée de Wilder, amorcée par une moyenne simple
  var out = new Array(a.length).fill(NaN), s = 0;
  for (var i = startIdx; i < a.length; i++) {
    if (i < startIdx + n) { s += a[i]; if (i === startIdx + n - 1) out[i] = s / n; }
    else out[i] = (out[i - 1] * (n - 1) + a[i]) / n;
  }
  return out;
}

function radarSmaN(a, n) { // moyenne simple tolérant les NaN en début de série
  return a.map(function (_, i) {
    if (i < n - 1) return NaN;
    var s = 0;
    for (var j = i - n + 1; j <= i; j++) { if (!isFinite(a[j])) return NaN; s += a[j]; }
    return s / n;
  });
}
function radarMax(a, from, to) { var m = -Infinity; for (var i = Math.max(0, from); i <= to; i++) if (a[i] > m) m = a[i]; return m; }
function radarMin(a, from, to) { var m = Infinity; for (var i = Math.max(0, from); i <= to; i++) if (a[i] < m) m = a[i]; return m; }

function radarIndicators(bars) {
  var n = bars.length, C = bars.map(function (b) { return b.c; });
  var gain = new Array(n).fill(0), loss = new Array(n).fill(0), tr = new Array(n).fill(0);
  for (var i = 1; i < n; i++) {
    var d = C[i] - C[i - 1];
    gain[i] = Math.max(d, 0); loss[i] = Math.max(-d, 0);
    tr[i] = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - C[i - 1]), Math.abs(bars[i].l - C[i - 1]));
  }
  var ag = radarWilder(gain, 14, 1), al = radarWilder(loss, 14, 1);
  var rsi = ag.map(function (g, i) { return isNaN(g) ? NaN : al[i] === 0 ? 100 : 100 - 100 / (1 + g / al[i]); });
  var e12 = radarEma(C, 12), e26 = radarEma(C, 26);
  var macd = e12.map(function (v, i) { return v - e26[i]; });
  var sig = radarEma(macd, 9);
  var hist = macd.map(function (v, i) { return v - sig[i]; });
  var mid = radarSma(C, 20), up = [], lo = [];
  for (i = 0; i < n; i++) {
    if (i < 19) { up.push(NaN); lo.push(NaN); continue; }
    var m = mid[i], v = 0;
    for (var j = i - 19; j <= i; j++) v += (C[j] - m) * (C[j] - m);
    var sd = Math.sqrt(v / 20);
    up.push(m + 2 * sd); lo.push(m - 2 * sd);
  }
  var H = bars.map(function (b) { return b.h; }), L = bars.map(function (b) { return b.l; });
  // ADX / DMI (14)
  var pdm = new Array(n).fill(0), mdm = new Array(n).fill(0);
  for (i = 1; i < n; i++) {
    var upm = H[i] - H[i - 1], dnm = L[i - 1] - L[i];
    pdm[i] = upm > dnm && upm > 0 ? upm : 0; mdm[i] = dnm > upm && dnm > 0 ? dnm : 0;
  }
  var atr14 = radarWilder(tr, 14, 1), spdm = radarWilder(pdm, 14, 1), smdm = radarWilder(mdm, 14, 1);
  var dip = spdm.map(function (v, i) { return 100 * v / atr14[i]; }), dim = smdm.map(function (v, i) { return 100 * v / atr14[i]; });
  var dx = dip.map(function (v, i) { var s = v + dim[i]; return isFinite(s) && s > 0 ? 100 * Math.abs(v - dim[i]) / s : (isFinite(s) ? 0 : NaN); });
  var adx = radarWilder(dx, 14, 14);
  // Stoch RSI (14, 3, 3)
  var srsi = rsi.map(function (v, i) {
    if (i < 27 || !isFinite(v)) return NaN;
    var lo = radarMin(rsi, i - 13, i), hi = radarMax(rsi, i - 13, i);
    return hi > lo ? 100 * (v - lo) / (hi - lo) : 50;
  });
  var stK = radarSmaN(srsi, 3), stD = radarSmaN(stK, 3);
  // Ichimoku (9, 26, 52) : le nuage du jour t a été calculé 26 séances plus tôt
  var mid = function (p, i) { return i < p - 1 ? NaN : (radarMax(H, i - p + 1, i) + radarMin(L, i - p + 1, i)) / 2; };
  var tenkan = [], kijun = [], spanA = [], spanB = [];
  for (i = 0; i < n; i++) {
    tenkan.push(mid(9, i)); kijun.push(mid(26, i));
    spanA.push(i >= 26 ? (mid(9, i - 26) + mid(26, i - 26)) / 2 : NaN);
    spanB.push(i >= 26 ? mid(52, i - 26) : NaN);
  }
  // SuperTrend (10, 3)
  var atr10 = radarWilder(tr, 10, 1), stLine = new Array(n).fill(NaN), stDir = new Array(n).fill(0), fu = NaN, fl = NaN, d0 = 1;
  for (i = 1; i < n; i++) {
    if (!isFinite(atr10[i])) continue;
    var hl2 = (H[i] + L[i]) / 2, bu = hl2 + 3 * atr10[i], bl = hl2 - 3 * atr10[i];
    fu = !isFinite(fu) || bu < fu || C[i - 1] > fu ? bu : fu;
    fl = !isFinite(fl) || bl > fl || C[i - 1] < fl ? bl : fl;
    if (d0 === 1 && C[i] < fl) d0 = -1; else if (d0 === -1 && C[i] > fu) d0 = 1;
    stDir[i] = d0; stLine[i] = d0 === 1 ? fl : fu;
  }
  // OBV
  var obv = [0];
  for (i = 1; i < n; i++) obv.push(obv[i - 1] + (C[i] > C[i - 1] ? 1 : C[i] < C[i - 1] ? -1 : 0) * (bars[i].v || 0));
  return {
    high: H, low: L, adx: adx, diPlus: dip, diMinus: dim, stK: stK, stD: stD,
    tenkan: tenkan, kijun: kijun, spanA: spanA, spanB: spanB, stLine: stLine, stDir: stDir, obv: obv,
    close: C,
    sma50: radarSma(C, 50), sma200: radarSma(C, 200),
    rsi: rsi, macd: macd, macdSig: sig, hist: hist,
    bbMid: mid, bbUp: up, bbLo: lo,
    atr: radarWilder(tr, 14, 1),
    volAvg: radarSma(bars.map(function (b) { return b.v || 0; }), 20)
  };
}

/* ---------- Points hauts / bas ---------- */
function radarPivots(bars, k) {
  var ph = [], pl = [];
  for (var i = k; i < bars.length - k; i++) {
    var isH = true, isL = true;
    for (var j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (bars[j].h > bars[i].h || (j < i && bars[j].h === bars[i].h)) isH = false;
      if (bars[j].l < bars[i].l || (j < i && bars[j].l === bars[i].l)) isL = false;
    }
    if (isH) ph.push(i);
    if (isL) pl.push(i);
  }
  return { ph: ph, pl: pl };
}
function radarConfirmed(list, from, upto) {
  return list.filter(function (i) { return i >= from && i <= upto; });
}

/* Zones de support / résistance : regroupement des points hauts et bas confirmés */
function radarZones(bars, ind, pv, t, P) {
  var atr = ind.atr[t];
  if (!isFinite(atr)) return [];
  var tol = P.srTolAtr * atr, from = t - P.srLookback, upto = t - P.pivot, pts = [];
  radarConfirmed(pv.ph, from, upto).forEach(function (i) { pts.push(bars[i].h); });
  radarConfirmed(pv.pl, from, upto).forEach(function (i) { pts.push(bars[i].l); });
  if (!pts.length) return [];
  pts.sort(function (a, b) { return a - b; });
  var groups = [], cur = [pts[0]];
  for (var i = 1; i < pts.length; i++) {
    var mean = cur.reduce(function (s, x) { return s + x; }, 0) / cur.length;
    if (pts[i] - mean <= tol) cur.push(pts[i]); else { groups.push(cur); cur = [pts[i]]; }
  }
  groups.push(cur);
  return groups.filter(function (g) { return g.length >= P.srTouches; }).map(function (g) {
    var c = g.reduce(function (s, x) { return s + x; }, 0) / g.length;
    return { bas: g[0] - 0.15 * atr, haut: g[g.length - 1] + 0.15 * atr, centre: c, touches: g.length };
  });
}

/* Ligne de tendance : deux derniers sommets descendants (type 'haut') ou creux montants ('bas') */
function radarTrendline(bars, pv, t, P, type) {
  var list = radarConfirmed(type === 'haut' ? pv.ph : pv.pl, t - P.tlLookback, t - P.pivot);
  if (list.length < 2) return null;
  var i1 = list[list.length - 2], i2 = list[list.length - 1];
  var y1 = type === 'haut' ? bars[i1].h : bars[i1].l, y2 = type === 'haut' ? bars[i2].h : bars[i2].l;
  if (type === 'haut' ? !(y2 < y1) : !(y2 > y1)) return null;
  return { type: type, i1: i1, i2: i2, y1: y1, y2: y2, slope: (y2 - y1) / (i2 - i1) };
}
function radarLineAt(tl, i) { return tl.y1 + tl.slope * (i - tl.i1); }
function radarLineIntact(bars, tl, upto) { // aucune clôture du mauvais côté depuis le 2e point
  for (var i = tl.i2 + 1; i <= upto; i++) {
    var v = radarLineAt(tl, i);
    if (tl.type === 'haut' ? bars[i].c > v : bars[i].c < v) return false;
  }
  return true;
}

/* Dernier grand mouvement et niveaux de Fibonacci */
var RADAR_FIB = [0.236, 0.382, 0.5, 0.618, 0.786];
function radarFib(bars, t, P) {
  var s = Math.max(0, t - P.fibLookback + 1), ih = s, il = s;
  for (var i = s; i <= t; i++) {
    if (bars[i].h > bars[ih].h) ih = i;
    if (bars[i].l < bars[il].l) il = i;
  }
  var H = bars[ih].h, L = bars[il].l;
  if (!(H > L)) return null;
  var hausse = il < ih, lv = {};
  RADAR_FIB.forEach(function (r) { lv[r] = hausse ? H - r * (H - L) : L + r * (H - L); });
  return { haut: H, bas: L, ih: ih, il: il, hausse: hausse, niveaux: lv };
}

/* ---------- Événements du jour t : {cle: [direction, explication]} ---------- */
function radarEvents(bars, ind, pv, t, P) {
  var ev = {}, b = bars[t], pc = bars[t - 1].c, c = b.c;
  var s50 = ind.sma50, s200 = ind.sma200;

  if (isFinite(s200[t]) && isFinite(s50[t])) {
    if (c > s200[t] && s50[t] > s200[t]) ev.tendance = [1, 'Cours et MM50 au-dessus de la MM200'];
    else if (c < s200[t] && s50[t] < s200[t]) ev.tendance = [-1, 'Cours et MM50 sous la MM200'];
    if (s50[t - 1] <= s200[t - 1] && s50[t] > s200[t]) ev.croisement = [1, 'Golden cross : la MM50 passe au-dessus de la MM200'];
    else if (s50[t - 1] >= s200[t - 1] && s50[t] < s200[t]) ev.croisement = [-1, 'Death cross : la MM50 passe sous la MM200'];
  }
  var h = ind.hist;
  if (h[t - 1] <= 0 && h[t] > 0) ev.macd = [1, 'Le MACD repasse au-dessus de sa ligne de signal'];
  else if (h[t - 1] >= 0 && h[t] < 0) ev.macd = [-1, 'Le MACD repasse sous sa ligne de signal'];

  var r = ind.rsi;
  if (r[t - 1] < 30 && r[t] >= 30) ev.rsi = [1, 'Le RSI sort de la survente (' + r[t].toFixed(0) + ')'];
  else if (r[t - 1] > 70 && r[t] <= 70) ev.rsi = [-1, 'Le RSI sort du surachat (' + r[t].toFixed(0) + ')'];

  if (pc < ind.bbLo[t - 1] && c > ind.bbLo[t]) ev.bollinger = [1, 'Retour au-dessus de la bande de Bollinger basse'];
  else if (pc > ind.bbUp[t - 1] && c < ind.bbUp[t]) ev.bollinger = [-1, 'Retour sous la bande de Bollinger haute'];

  // Divergences : émises le jour où le 2e creux / sommet est confirmé
  var k = P.pivot, j = t - k, lows = radarConfirmed(pv.pl, 0, j), highs = radarConfirmed(pv.ph, 0, j);
  if (lows.length >= 2 && lows[lows.length - 1] === j) {
    var a = lows[lows.length - 2];
    if (j - a <= P.divMaxGap && bars[j].l < bars[a].l && r[j] > r[a] && r[a] < 40)
      ev.divergence = [1, 'Divergence haussière : nouveau plus bas du cours, mais pas du RSI'];
  }
  if (highs.length >= 2 && highs[highs.length - 1] === j) {
    var a2 = highs[highs.length - 2];
    if (j - a2 <= P.divMaxGap && bars[j].h > bars[a2].h && r[j] < r[a2] && r[a2] > 60)
      ev.divergence = [-1, 'Divergence baissière : nouveau plus haut du cours, mais pas du RSI'];
  }

  // Supports / résistances
  var zones = radarZones(bars, ind, pv, t, P), volOk = b.v >= P.volMult * ind.volAvg[t], cand = [];
  zones.forEach(function (z) {
    var lvl = radarFmt(z.centre);
    if (pc <= z.haut && c > z.haut && volOk) cand.push([1, 'Cassure de la résistance ' + lvl + ' avec volume', 2]);
    else if (pc >= z.bas && c < z.bas && volOk) cand.push([-1, 'Cassure du support ' + lvl + ' avec volume', 2]);
    else if (b.l <= z.haut && c > z.haut && c > b.o && pc > z.haut) cand.push([1, 'Rebond sur le support ' + lvl, 1]);
    else if (b.h >= z.bas && c < z.bas && c < b.o && pc < z.bas) cand.push([-1, 'Rejet sous la résistance ' + lvl, 1]);
  });
  var ups = cand.filter(function (x) { return x[0] > 0; }), dns = cand.filter(function (x) { return x[0] < 0; });
  if (ups.length && !dns.length) ev.sr = ups.sort(function (x, y) { return y[2] - x[2]; })[0].slice(0, 2);
  else if (dns.length && !ups.length) ev.sr = dns.sort(function (x, y) { return y[2] - x[2]; })[0].slice(0, 2);

  // Lignes de tendance
  var th = radarTrendline(bars, pv, t, P, 'haut'), tb = radarTrendline(bars, pv, t, P, 'bas');
  if (th && radarLineIntact(bars, th, t - 1) && c > radarLineAt(th, t))
    ev.oblique = [1, 'Cassure de l\'oblique baissière (' + radarFmt(radarLineAt(th, t)) + ')'];
  else if (tb && radarLineIntact(bars, tb, t - 1) && c < radarLineAt(tb, t))
    ev.oblique = [-1, 'Cassure de l\'oblique haussière (' + radarFmt(radarLineAt(tb, t)) + ')'];

  // Fibonacci : rebond dans la zone 50-61,8 % dans le sens de la tendance de fond
  var f = radarFib(bars, t, P), tol = P.fibTolAtr * ind.atr[t];
  if (f && isFinite(tol)) {
    [0.5, 0.618].some(function (q) {
      var L = f.niveaux[q], pct = (q * 100).toFixed(1).replace('.', ',') + ' %';
      if (f.hausse && t - f.ih >= 3 && c > s200[t] && b.l <= L + tol && c > L && c > b.o) {
        ev.fib = [1, 'Rebond sur le retracement ' + pct + ' (' + radarFmt(L) + ')']; return true;
      }
      if (!f.hausse && t - f.il >= 3 && c < s200[t] && b.h >= L - tol && c < L && c < b.o) {
        ev.fib = [-1, 'Rejet sur le retracement ' + pct + ' (' + radarFmt(L) + ')']; return true;
      }
      return false;
    });
  }

  // Ichimoku : sortie du nuage, ou croisement tenkan / kijun du bon côté du nuage
  var top = Math.max(ind.spanA[t], ind.spanB[t]), bot = Math.min(ind.spanA[t], ind.spanB[t]);
  var top1 = Math.max(ind.spanA[t - 1], ind.spanB[t - 1]), bot1 = Math.min(ind.spanA[t - 1], ind.spanB[t - 1]);
  if (isFinite(top) && isFinite(top1)) {
    if (c > top && pc <= top1) ev.ichimoku = [1, 'Le cours sort du nuage Ichimoku par le haut'];
    else if (c < bot && pc >= bot1) ev.ichimoku = [-1, 'Le cours sort du nuage Ichimoku par le bas'];
    else if (c > top && ind.tenkan[t - 1] <= ind.kijun[t - 1] && ind.tenkan[t] > ind.kijun[t]) ev.ichimoku = [1, 'Croisement tenkan / kijun haussier au-dessus du nuage'];
    else if (c < bot && ind.tenkan[t - 1] >= ind.kijun[t - 1] && ind.tenkan[t] < ind.kijun[t]) ev.ichimoku = [-1, 'Croisement tenkan / kijun baissier sous le nuage'];
  }
  if (ind.stDir[t - 1] === -1 && ind.stDir[t] === 1) ev.supertrend = [1, 'Le SuperTrend passe à la hausse (' + radarFmt(ind.stLine[t]) + ')'];
  else if (ind.stDir[t - 1] === 1 && ind.stDir[t] === -1) ev.supertrend = [-1, 'Le SuperTrend passe à la baisse (' + radarFmt(ind.stLine[t]) + ')'];
  if (ind.adx[t - 1] < 25 && ind.adx[t] >= 25) {
    if (ind.diPlus[t] > ind.diMinus[t]) ev.adx = [1, 'L\'ADX passe 25 avec DI+ dominant : une tendance haussière s\'installe'];
    else ev.adx = [-1, 'L\'ADX passe 25 avec DI- dominant : une tendance baissière s\'installe'];
  }
  var k1 = ind.stK[t - 1], d1 = ind.stD[t - 1], k2 = ind.stK[t], d2 = ind.stD[t];
  if (k1 <= d1 && k2 > d2 && Math.min(k1, k2) < 20) ev.stochrsi = [1, 'Stoch RSI : croisement haussier en zone de survente'];
  else if (k1 >= d1 && k2 < d2 && Math.max(k1, k2) > 80) ev.stochrsi = [-1, 'Stoch RSI : croisement baissier en zone de surachat'];

  var O = ind.obv;
  if (t > 21) {
    if (O[t] > radarMax(O, t - 20, t - 1) && !(O[t - 1] > radarMax(O, t - 21, t - 2))) ev.obv = [1, 'L\'OBV atteint son plus haut de 20 séances : les volumes accompagnent la hausse'];
    else if (O[t] < radarMin(O, t - 20, t - 1) && !(O[t - 1] < radarMin(O, t - 21, t - 2))) ev.obv = [-1, 'L\'OBV atteint son plus bas de 20 séances : les volumes accompagnent la baisse'];
    var hh = radarMax(ind.high, t - 20, t - 1), ll = radarMin(ind.low, t - 20, t - 1);
    if (c > hh && pc <= radarMax(ind.high, t - 21, t - 2)) ev.donchian = [1, 'Clôture au-dessus du plus haut des 20 dernières séances (' + radarFmt(hh) + ')'];
    else if (c < ll && pc >= radarMin(ind.low, t - 21, t - 2)) ev.donchian = [-1, 'Clôture sous le plus bas des 20 dernières séances (' + radarFmt(ll) + ')'];
  }
  var rng = b.h - b.l, pos = rng > 0 ? (c - b.l) / rng : 0.5;
  if (b.v >= 2 * ind.volAvg[t - 1]) {
    if (c > pc && pos >= 0.75) ev.volume = [1, 'Séance à volume double de la moyenne, clôture près du plus haut'];
    else if (c < pc && pos <= 0.25) ev.volume = [-1, 'Séance à volume double de la moyenne, clôture près du plus bas'];
  }

  // Figures de bougies, seulement dans le bon contexte (après une baisse pour un signal haussier, et inversement)
  var p = bars[t - 1], body = Math.abs(c - b.o), lowW = Math.min(c, b.o) - b.l, upW = b.h - Math.max(c, b.o);
  var down = pc < ind.bbMid[t - 1], up = pc > ind.bbMid[t - 1];
  if (down && p.c < p.o && c > b.o && b.o <= p.c && c >= p.o && body > Math.abs(p.c - p.o)) ev.bougies = [1, 'Avalement haussier après une baisse'];
  else if (up && p.c > p.o && c < b.o && b.o >= p.c && c <= p.o && body > Math.abs(p.c - p.o)) ev.bougies = [-1, 'Avalement baissier après une hausse'];
  else if (down && rng > 0 && lowW >= 2 * body && upW <= 0.25 * rng && b.l <= radarMin(ind.low, t - 10, t - 1)) ev.bougies = [1, 'Marteau sur un plus bas de 10 séances'];
  else if (up && rng > 0 && upW >= 2 * body && lowW <= 0.25 * rng && b.h >= radarMax(ind.high, t - 10, t - 1)) ev.bougies = [-1, 'Étoile filante sur un plus haut de 10 séances'];

  // Force relative : ratio action / BTC qui croise sa moyenne 50 séances
  var R = ind.ratio, RS = ind.ratioSma;
  if (R && isFinite(R[t]) && isFinite(R[t - 1]) && isFinite(RS[t]) && isFinite(RS[t - 1])) {
    if (R[t - 1] <= RS[t - 1] && R[t] > RS[t]) ev.relatif = [1, 'Le ratio face au BTC repasse au-dessus de sa moyenne 50 séances : l\'action surperforme'];
    else if (R[t - 1] >= RS[t - 1] && R[t] < RS[t]) ev.relatif = [-1, 'Le ratio face au BTC repasse sous sa moyenne 50 séances : l\'action sous-performe'];
  }
  return ev;
}

/* ---------- Analyse complète ---------- */
function radarAnalyze(bars, params, benchmark) {
  var P = Object.assign({}, RADAR_DEFAULTS, params || {}), n = bars.length;
  if (n < 230) throw new Error('Historique trop court (' + n + ' séances, il en faut au moins 230).');
  var ind = radarIndicators(bars), pv = radarPivots(bars, P.pivot);
  if (benchmark && benchmark.length) { // cours de référence (BTC) pour la force relative
    var bm = {};
    benchmark.forEach(function (b) { bm[b.t] = b.c; });
    ind.ratio = bars.map(function (b) { return bm[b.t] ? b.c / bm[b.t] : NaN; });
    ind.ratioSma = radarSmaN(ind.ratio, 50);
  }
  var signals = RADAR_SIGNALS.filter(function (s) { return s[0] !== 'relatif' || ind.ratio; });
  var start = Math.max(210, n - P.backtestDays), first = start - P.window + 1, raw = {};
  for (var t = first; t < n; t++) raw[t] = radarEvents(bars, ind, pv, t, P);

  var rows = [];
  for (t = start; t < n; t++) {
    var votes = {}, bull = 0, bear = 0, fb = {}, fs = {};
    signals.forEach(function (s) {
      var key = s[0], hit = null, age = 0;
      if (key === 'tendance') hit = raw[t].tendance || null;
      else for (var u = t; u > t - P.window; u--) { if (raw[u][key]) { hit = raw[u][key]; age = t - u; break; } }
      if (hit) {
        votes[key] = { dir: hit[0], texte: hit[1], date: bars[t - age].t };
        if (hit[0] > 0) { bull++; fb[s[2]] = 1; } else { bear++; fs[s[2]] = 1; }
      }
    });
    var famBull = Object.keys(fb).length, famBear = Object.keys(fs).length;
    var verdict = bull >= P.minScore && famBull >= P.minFamilies && bear <= P.maxAgainst ? 1
      : bear >= P.minScore && famBear >= P.minFamilies && bull <= P.maxAgainst ? -1 : 0;
    rows.push({ i: t, t: bars[t].t, c: bars[t].c, bull: bull, bear: bear, famBull: famBull, famBear: famBear, verdict: verdict, votes: votes });
  }
  rows.forEach(function (r, k) {
    r.debut = r.verdict !== 0;
    for (var m = Math.max(0, k - P.cooldown); m < k && r.debut; m++) if (rows[m].verdict === r.verdict) r.debut = false;
  });

  // Backtest : que s'est-il passé après chaque début de convergence ?
  var H = [5, 10, 20], C = ind.close, trades = rows.filter(function (r) { return r.debut; }).map(function (r) {
    var o = { t: r.t, dir: r.verdict, score: r.verdict > 0 ? r.bull : r.bear, prix: r.c, ret: {} };
    H.forEach(function (h) { o.ret[h] = r.i + h < n ? C[r.i + h] / C[r.i] - 1 : null; });
    return o;
  });
  var stats = {};
  [1, -1].forEach(function (d) {
    var st = { n: trades.filter(function (x) { return x.dir === d; }).length, h: {} };
    H.forEach(function (h) {
      var done = trades.filter(function (x) { return x.dir === d && x.ret[h] != null; });
      var base = [];
      for (var i = start; i + h < n; i++) base.push(C[i + h] / C[i] - 1);
      st.h[h] = {
        n: done.length,
        reussite: done.length ? done.filter(function (x) { return x.ret[h] * d > 0; }).length / done.length : null,
        moyenne: done.length ? done.reduce(function (s, x) { return s + x.ret[h]; }, 0) / done.length : null,
        baseReussite: base.length ? base.filter(function (x) { return x * d > 0; }).length / base.length : null,
        baseMoyenne: base.length ? base.reduce(function (s, x) { return s + x; }, 0) / base.length : null
      };
    });
    stats[d] = st;
  });

  // Tracés à la dernière séance
  var last = n - 1, th = radarTrendline(bars, pv, last, P, 'haut'), tb = radarTrendline(bars, pv, last, P, 'bas');
  var current = {
    row: rows[rows.length - 1],
    zones: radarZones(bars, ind, pv, last, P),
    obliques: [th, tb].filter(function (x) { return x && radarLineIntact(bars, x, last); }),
    fib: radarFib(bars, last, P)
  };
  // Épisode de convergence en cours : date de début
  var cur = current.row;
  if (cur.verdict !== 0) {
    for (var q = rows.length - 1; q >= 0 && rows[q].verdict === cur.verdict; q--) current.depuis = rows[q].t;
  }
  return { params: P, signals: signals, ind: ind, pivots: pv, rows: rows, trades: trades, stats: stats, current: current };
}

if (typeof module !== 'undefined') module.exports = { radarAnalyze: radarAnalyze, RADAR_DEFAULTS: RADAR_DEFAULTS, RADAR_SIGNALS: RADAR_SIGNALS, RADAR_FAMILIES: RADAR_FAMILIES, radarFmt: radarFmt, radarLineAt: radarLineAt };
