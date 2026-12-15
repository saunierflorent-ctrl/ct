/* Confluence Trading : script Google (gratuit).
   - Sert les cours journaliers à l'app web (BTC : Coinbase, Yahoo en secours ; actions : Yahoo) : ?action=bars&ticker=MSTR
   - Chaque matin, refait l'analyse (même moteur que l'app, fichier engine.gs) et envoie une
     notification push via ntfy quand plusieurs signaux convergent.
   Accès : code à 6 chiffres envoyé par e-mail aux adresses autorisées (le propriétaire, plus celles
   qu'il ajoute depuis l'app, écran Accès).
   Mise en route : exécuter setup() une fois, puis Déployer > Nouveau déploiement > Application Web
   (Exécuter en tant que : moi ; Accès : tout le monde). */

var TICKERS = [
  { ticker: 'BTC-USD', nom: 'BTC', coinbase: 'BTC-USD' },
  { ticker: 'MSTR', nom: 'MSTR' },
  { ticker: 'ASST', nom: 'ASST' }
];
var APP_URL = ''; // lien de l'app web, ouvert quand on touche la notification (rempli au déploiement)
var CHECK_HOUR = 7; // heure de la vérification quotidienne (fuseau Europe/Zurich, voir appsscript.json)

/* ---------- Données ---------- */
function fetchBars_(ticker) {
  var def = TICKERS.filter(function (x) { return x.ticker === ticker; })[0];
  if (def && def.coinbase) {
    try { return fetchCoinbase_(def.coinbase); }
    catch (e) { console.warn('Coinbase indisponible, repli sur Yahoo : ' + e.message); }
  }
  return fetchYahoo_(ticker);
}

// Coinbase Exchange, API publique sans clé : 300 bougies max par appel, plus récentes en premier
function fetchCoinbase_(product) {
  var day = 86400000, end = new Date(), today = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  var from = today - 5 * 365 * day, byDay = {};
  for (var s = from; s < today; s += 300 * day) {
    var e = Math.min(s + 299 * day, today - day);
    var url = 'https://api.exchange.coinbase.com/products/' + product + '/candles?granularity=86400&start=' +
      new Date(s).toISOString() + '&end=' + new Date(e).toISOString();
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'confluence-trading' } });
    if (res.getResponseCode() !== 200) throw new Error('Coinbase a répondu ' + res.getResponseCode());
    JSON.parse(res.getContentText()).forEach(function (k) { // [time, low, high, open, close, volume]
      if (k[0] * 1000 >= today) return; // journée UTC en cours : bougie pas encore close
      var d = new Date(k[0] * 1000).toISOString().slice(0, 10);
      byDay[d] = [d, k[3], k[2], k[1], k[4], Math.round(k[5])];
    });
  }
  var rows = Object.keys(byDay).sort().map(function (d) { return byDay[d]; });
  if (rows.length < 300) throw new Error('Coinbase : historique incomplet (' + rows.length + ' jours)');
  return rows;
}

function fetchYahoo_(ticker) {
  var url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(ticker) +
    '?range=5y&interval=1d&includePrePost=false';
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (res.getResponseCode() !== 200) throw new Error('Yahoo Finance a répondu ' + res.getResponseCode() + ' pour ' + ticker);
  var r = JSON.parse(res.getContentText()).chart.result[0];
  var q = r.indicators.quote[0], ts = r.timestamp || [], off = r.meta.gmtoffset || 0, per = r.meta.currentTradingPeriod;
  var p = function (x) { return Number(x.toPrecision(8)); }, byDay = {}, order = [];
  for (var i = 0; i < ts.length; i++) {
    if (q.open[i] == null || q.high[i] == null || q.low[i] == null || q.close[i] == null) continue;
    // Bougie du jour encore ouverte (séance en cours, ou journée UTC en cours pour le BTC) : ignorée
    if (i === ts.length - 1 && per && ts[i] >= per.regular.start && Date.now() / 1000 < per.regular.end) continue;
    var d = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (!(d in byDay)) order.push(d);
    byDay[d] = [d, p(q.open[i]), p(q.high[i]), p(q.low[i]), p(q.close[i]), q.volume[i] || 0];
  }
  return order.map(function (d) { return byDay[d]; });
}

function getBars_(ticker) {
  var cache = CacheService.getScriptCache(), key = 'bars_' + ticker, hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var rows = fetchBars_(ticker);
  try { cache.put(key, JSON.stringify(rows), 1800); } catch (e) { /* trop gros pour le cache : tant pis */ }
  return rows;
}

function toBars_(rows) {
  return rows.map(function (r) { return { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }; });
}

/* ---------- Web app ---------- */
// Toutes les requêtes passent en POST (corps JSON envoyé en text/plain). Sans connexion valide,
// seules les actions login et verify répondent.
function doGet() { return json_({ ok: true, app: 'Confluence Trading' }); }

function doPost(e) {
  var a = {}, out;
  try {
    a = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (a.action === 'login') out = login_(a.email);
    else if (a.action === 'verify') out = verify_(a.email, a.code);
    else {
      var me = auth_(a.token);
      if (a.action === 'bars') {
        var known = TICKERS.some(function (x) { return x.ticker === a.ticker; });
        if (!known) throw new Error('Ticker inconnu : ' + a.ticker);
        out = { ok: true, ticker: a.ticker, bars: getBars_(a.ticker), maj: new Date().toISOString() };
      } else if (a.action === 'log') {
        out = { ok: true, alertes: readLog_() };
      } else if (a.action === 'info') {
        out = { ok: true, email: me.email, admin: me.admin, topic: prop_('NTFY_TOPIC'), acces: me.admin ? allowed_() : undefined, owner: me.admin ? prop_('OWNER') : undefined };
      } else if (a.action === 'adduser' || a.action === 'deluser') {
        if (!me.admin) throw new Error('Réservé au propriétaire');
        var em = normEmail_(a.email), list = allowed_().filter(function (x) { return x !== em; });
        if (a.action === 'adduser') { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new Error('Adresse invalide'); list.push(em); }
        else revokeEmail_(em);
        PropertiesService.getScriptProperties().setProperty('ALLOWED', JSON.stringify(list));
        out = { ok: true, acces: list };
      } else if (a.action === 'logout') {
        var t = tokens_(); delete t[hash_(a.token)]; saveTokens_(t);
        out = { ok: true };
      } else throw new Error('Action inconnue');
    }
  } catch (err) {
    out = { ok: false, erreur: String(err.message || err) };
  }
  return json_(out);
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- Accès : code à 6 chiffres envoyé par e-mail, puis une clé par appareil ---------- */
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function normEmail_(e) { return String(e || '').trim().toLowerCase(); }
function hash_(x) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(x))
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function allowed_() { return JSON.parse(prop_('ALLOWED') || '[]'); }
function isAllowed_(em) { return !!em && (em === prop_('OWNER') || allowed_().indexOf(em) >= 0); }
function tokens_() { return JSON.parse(prop_('TOKENS') || '{}'); }
function saveTokens_(t) { PropertiesService.getScriptProperties().setProperty('TOKENS', JSON.stringify(t)); }
function revokeEmail_(em) {
  var t = tokens_();
  Object.keys(t).forEach(function (k) { if (t[k].email === em) delete t[k]; });
  saveTokens_(t);
}

function login_(email) {
  var em = normEmail_(email), cache = CacheService.getScriptCache();
  // Même réponse que l'adresse soit autorisée ou non : on ne révèle pas la liste
  if (isAllowed_(em) && !cache.get('wait_' + em)) {
    var code = String(Math.floor(100000 + Math.random() * 900000));
    cache.put('code_' + em, JSON.stringify({ h: hash_(code), n: 0 }), 600);
    cache.put('wait_' + em, '1', 60);
    MailApp.sendEmail(em, 'Confluence Trading : ton code ' + code,
      'Ton code de connexion à Confluence Trading : ' + code + '\n\nIl est valable 10 minutes. Si tu n\'as rien demandé, ignore ce message.');
  }
  return { ok: true };
}

function verify_(email, code) {
  var em = normEmail_(email), cache = CacheService.getScriptCache(), raw = cache.get('code_' + em);
  if (!raw || !isAllowed_(em)) throw new Error('Code expiré : redemande un code');
  var c = JSON.parse(raw);
  if (c.h !== hash_(String(code || '').trim())) {
    c.n++;
    if (c.n >= 5) cache.remove('code_' + em); else cache.put('code_' + em, JSON.stringify(c), 600);
    throw new Error(c.n >= 5 ? 'Trop d\'essais : redemande un code' : 'Code incorrect');
  }
  cache.remove('code_' + em);
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''), t = tokens_();
  t[hash_(token)] = { email: em, at: new Date().toISOString() };
  saveTokens_(t);
  return { ok: true, token: token, email: em, admin: em === prop_('OWNER') };
}

function auth_(token) {
  var rec = token ? tokens_()[hash_(token)] : null;
  if (!rec || !isAllowed_(rec.email)) throw new Error('AUTH');
  return { email: rec.email, admin: rec.email === prop_('OWNER') };
}

/* ---------- Alertes ---------- */
function dailyCheck() {
  var props = PropertiesService.getScriptProperties(), sent = JSON.parse(props.getProperty('SENT') || '{}'), errors = [];
  var btc = null;
  try { btc = toBars_(fetchBars_('BTC-USD')); } catch (e) { errors.push('BTC : ' + (e.message || e)); }
  TICKERS.forEach(function (x) {
    try {
      var bars = x.ticker === 'BTC-USD' ? btc : toBars_(fetchBars_(x.ticker));
      if (!bars) return;
      var a = radarAnalyze(bars, null, x.ticker === 'BTC-USD' ? null : btc);
      // Débuts de convergence des 3 dernières séances, au cas où une vérification aurait sauté
      a.rows.slice(-3).forEach(function (r) {
        if (!r.debut) return;
        var id = x.ticker + '|' + r.t + '|' + r.verdict;
        if (sent[id]) return;
        notifyConvergence_(x, r, a);
        sent[id] = new Date().toISOString();
      });
    } catch (err) {
      errors.push(x.nom + ' : ' + (err.message || err));
    }
  });
  // On ne garde que les 200 dernières traces
  var keys = Object.keys(sent).sort(function (p, q) { return sent[p] < sent[q] ? -1 : 1; });
  keys.slice(0, Math.max(0, keys.length - 200)).forEach(function (k) { delete sent[k]; });
  props.setProperty('SENT', JSON.stringify(sent));
  // Erreur persistante (Yahoo indisponible…) : prévenir au 2e jour consécutif
  var fails = errors.length ? Number(props.getProperty('FAILS') || 0) + 1 : 0;
  props.setProperty('FAILS', String(fails));
  if (fails === 2) push_('Confluence Trading : vérification impossible', errors.join('\n'), 3, ['warning']);
}

function notifyConvergence_(x, r, a) {
  var up = r.verdict > 0, dir = up ? 'haussière' : 'baissière', score = up ? r.bull : r.bear;
  var lines = Object.keys(r.votes).filter(function (k) { return r.votes[k].dir === r.verdict; })
    .map(function (k) { return '• ' + r.votes[k].texte; });
  var st = a.stats[r.verdict].h[20], hist = '';
  if (st.n >= 5) hist = '\nHistorique : ' + Math.round(st.reussite * 100) + ' % de réussite à 20 j sur ' + st.n + ' signaux.';
  var fam = up ? r.famBull : r.famBear;
  var title = x.nom + ' : confluence ' + dir + ' (' + score + ' signaux, ' + fam + ' familles)';
  var body = 'Clôture du ' + r.t.split('-').reverse().join('.') + ' à ' + radarFmt(r.c) + '\n' + lines.join('\n') + hist;
  push_(title, body, 4, [up ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend'], x.ticker);
  appendLog_({ t: r.t, ticker: x.ticker, nom: x.nom, dir: r.verdict, score: score, prix: r.c, signaux: lines, envoye: new Date().toISOString() });
}

function push_(title, message, priority, tags, ticker) {
  var topic = PropertiesService.getScriptProperties().getProperty('NTFY_TOPIC');
  if (!topic) throw new Error('Sujet ntfy absent : exécuter setup()');
  var body = { topic: topic, title: title, message: message, priority: priority || 3, tags: tags || [] };
  if (APP_URL) body.click = APP_URL + (ticker ? '#' + ticker.replace(/[^A-Za-z0-9]/g, '') : '');
  UrlFetchApp.fetch('https://ntfy.sh/', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true
  });
}

function readLog_() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('LOG') || '[]'); }
function appendLog_(item) {
  var log = readLog_();
  log.unshift(item);
  PropertiesService.getScriptProperties().setProperty('LOG', JSON.stringify(log.slice(0, 40)));
}

/* ---------- Mise en route ---------- */
function setup() {
  var props = PropertiesService.getScriptProperties(), topic = props.getProperty('NTFY_TOPIC');
  props.setProperty('OWNER', normEmail_(Session.getEffectiveUser().getEmail()));
  if (!topic) {
    topic = 'confluence-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    props.setProperty('NTFY_TOPIC', topic);
  }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyCheck') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(CHECK_HOUR).create();
  push_('Confluence Trading est prêt', 'Tu recevras ici les alertes de confluence sur BTC, MSTR et ASST.', 3, ['white_check_mark']);
  Logger.log('Propriétaire : ' + props.getProperty('OWNER') + ' · sujet ntfy : ' + topic);
}

function testPush() {
  push_('Confluence Trading : test', 'Si tu lis ceci, les notifications fonctionnent.', 3, ['bell']);
}
