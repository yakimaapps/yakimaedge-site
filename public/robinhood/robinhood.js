(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function el(t, c, txt) { var e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function ko(g) {
    if (!g.kickoff) return '';
    var d = new Date(g.kickoff), now = Date.now();
    var t = d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    if (g.result) return t + ' · Final';
    if (d.getTime() <= now) return t + ' · Locked, in progress';
    return t;
  }

  function bar(label, v, cls) {
    var b = el('div', 'bar');
    b.appendChild(el('span', null, label));
    var t = el('div', 'track'); var f = el('div', 'fill ' + cls); f.style.width = Math.round(v * 100) + '%'; t.appendChild(f); b.appendChild(t);
    b.appendChild(el('b', null, pct(v)));
    return b;
  }
  // probability for the side the edge is on
  function sideProbs(g) {
    var onHome = g.side === g.home_short;
    return { name: onHome ? g.home : g.away, model: onHome ? g.model_home : 1 - g.model_home, mkt: onHome ? g.market_home : 1 - g.market_home };
  }

  // sport icon next to start times (falls back to a clock for other sports)
  function sportIcon(sport) {
    var s = String(sport || '').toUpperCase();
    return s === 'NBA' ? '🏀' : s === 'NFL' ? '🏈' : '🕒';
  }

  // BC pick: edge of 20+ pts AND market (Robinhood/Polymarket) already favors the value side (>50%)
  function isBcPick(g) {
    var s = sideProbs(g);
    return g.edge_pts >= 20 && s.mkt != null && isFinite(s.mkt) && s.mkt > 0.5;
  }

  function card(g, sport) {
    var c = el('div', 'pcard' + (g.flag ? ' flag' : ''));
    if (g.result) c.appendChild(el('span', 'res ' + g.result.toLowerCase(), g.result === 'W' ? 'HIT' : 'MISS'));
    var e = el('div', 'edge', '+' + g.edge_pts); e.appendChild(el('small', null, 'PTS EDGE')); c.appendChild(e);
    var sp = el('div', 'sport', sport);
    if (isBcPick(g)) sp.appendChild(el('span', 'bcpick', 'BC pick'));
    c.appendChild(sp);
    if (g.kickoff) c.appendChild(el('div', 'ko', sportIcon(sport) + ' ' + ko(g)));
    c.appendChild(el('div', 'match', g.away + ' @ ' + g.home));
    var s = sideProbs(g);
    c.appendChild(el('span', 'call', 'Value side: ' + s.name));
    var bars = el('div', 'bars');
    bars.appendChild(bar('Model', s.model, 'model'));
    bars.appendChild(bar('Market', s.mkt, 'mkt'));
    c.appendChild(bars);
    c.appendChild(el('div', 'who', s.name + ' win chance'));
    if (g.notes && g.notes.length) {
      var ul = el('ul', 'notes');
      g.notes.slice(0, 3).forEach(function (n) { ul.appendChild(el('li', null, n)); });
      c.appendChild(ul);
    }
    return c;
  }

  function render(p) {
    var rec = p.record || {}, w = rec.w || 0, l = rec.l || 0, tot = w + l;
    var games = [];
    (p.slates || []).forEach(function (s) { (s.games || []).forEach(function (g) { games.push({ g: g, s: s }); }); });
    var flagged = games.filter(function (x) { return x.g.flag; });
    var score = $('score'); score.textContent = '';
    [[w + '-' + l, 'Flagged W-L'], [tot ? pct(w / tot) : '—', 'Hit rate'], [(rec.units >= 0 ? '+' : '') + (rec.units || 0).toFixed(2) + 'u', 'Units'], [String(flagged.length), 'Live flags']].forEach(function (x) {
      var d = el('div'); d.appendChild(el('b', null, x[0])); d.appendChild(el('span', null, x[1])); score.appendChild(d);
    });
    $('thr').textContent = p.flag_threshold || 7;

    var fb = $('flagged'); fb.textContent = '';
    if (!flagged.length) fb.appendChild(el('p', 'empty', 'No big edges on the board right now. The sheriff is winning today.'));
    flagged.sort(function (a, b) { return b.g.edge_pts - a.g.edge_pts; })
      .forEach(function (x) { fb.appendChild(card(x.g, x.s.sport)); });

    var board = $('board'); board.textContent = '';
    (p.slates || []).forEach(function (s) {
      var sec = el('div', 'slate');
      sec.appendChild(el('h3', null, s.sport + ' · ' + s.date));
      var rows = el('div', 'rows');
      (s.games || []).slice().sort(function (a, b) { return (a.kickoff || '').localeCompare(b.kickoff || '') || b.edge_pts - a.edge_pts; }).forEach(function (g) {
        var r = el('div', 'row' + (g.flag ? ' flag' : ''));
        var m = el('div', 'm', g.away + ' @ ' + g.home + ' ');
        if (g.result) m.appendChild(el('span', g.result === 'W' ? 'tagw' : 'tagl', g.result === 'W' ? '✓' : '✗'));
        if (g.market_home != null && isBcPick(g)) m.appendChild(el('span', 'bcpick', 'BC pick'));
        r.appendChild(m);
        if (g.kickoff) r.appendChild(el('div', 'd ko', sportIcon(s.sport) + ' ' + ko(g)));
        r.appendChild(el('div', 'd', 'Model ' + g.home_short + ' ' + pct(g.model_home) + ' · Market ' + (g.market_home != null ? pct(g.market_home) : 'n/a')));
        r.appendChild(el('div', 'e', (g.flag ? '⚑ ' : '') + g.edge_pts + ' on ' + g.side));
        rows.appendChild(r);
      });
      sec.appendChild(rows);
      board.appendChild(sec);
    });
    var upd = p.updated ? new Date(p.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    $('fine').textContent = (upd ? 'Board updated ' + upd + ' · ' : '') + (p.model || 'robinhood') + ' · ' + (rec.since ? 'tracking since ' + rec.since + ' · ' : '') + 'A model, not a crystal ball. For fun only.';
  }

  fetch('/data/picks.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(render)
    .catch(function () { $('flagged').textContent = 'Board unavailable right now.'; });
})();
