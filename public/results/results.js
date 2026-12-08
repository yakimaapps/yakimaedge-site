(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function el(t, c, txt) { var e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function u(x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(2) + 'u'; }
  function units(e) { if (!e.market_side || (e.result !== 'W' && e.result !== 'L')) return 0; return e.result === 'W' ? 1 / e.market_side - 1 : -1; }
  var all = [], filt = 'All';

  function stats(list) {
    var g = list.filter(function (e) { return e.result === 'W' || e.result === 'L'; });
    var w = g.filter(function (e) { return e.result === 'W'; }).length;
    var un = g.reduce(function (s, e) { return s + units(e); }, 0);
    return { w: w, l: g.length - w, n: g.length, u: un, pend: list.filter(function (e) { return !e.result; }).length };
  }

  function drawScore(list) {
    var s = stats(list), box = $('score'); box.textContent = '';
    [[s.w + '-' + s.l, 'W-L'], [s.n ? pct(s.w / s.n) : '—', 'Hit rate'], [u(s.u), 'Units'], [String(s.pend), 'Pending']].forEach(function (x, i) {
      var d = el('div'); var b = el('b', null, x[0]);
      if (i === 2) b.style.color = s.u >= 0 ? 'var(--win)' : 'var(--loss)';
      d.appendChild(b); d.appendChild(el('span', null, x[1])); box.appendChild(d);
    });
  }

  function drawChart(list) {
    var box = $('chart'); box.textContent = '';
    var g = list.filter(function (e) { return e.result === 'W' || e.result === 'L'; });
    if (g.length < 2) { box.appendChild(el('p', 'empty', 'The chart needs a couple of graded picks first.')); return; }
    var pts = [0], run = 0; g.forEach(function (e) { run += units(e); pts.push(run); });
    var W = 600, H = 150, pad = 10;
    var mn = Math.min.apply(null, pts.concat([0])), mx = Math.max.apply(null, pts.concat([0]));
    if (mx - mn < 1) { mx += .5; mn -= .5; }
    function X(i) { return pad + i * (W - 2 * pad) / (pts.length - 1); }
    function Y(v) { return pad + (mx - v) * (H - 2 * pad) / (mx - mn); }
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('preserveAspectRatio', 'none');
    var z = document.createElementNS(ns, 'line'); z.setAttribute('x1', pad); z.setAttribute('x2', W - pad); z.setAttribute('y1', Y(0)); z.setAttribute('y2', Y(0));
    z.setAttribute('stroke', '#2c4a36'); z.setAttribute('stroke-dasharray', '4 4'); svg.appendChild(z);
    var d = pts.map(function (v, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(' ');
    var p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none');
    p.setAttribute('stroke', run >= 0 ? '#4cc27a' : '#e0645a'); p.setAttribute('stroke-width', '3'); p.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(p);
    pts.forEach(function (v, i) { if (!i) return; var c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', X(i)); c.setAttribute('cy', Y(v)); c.setAttribute('r', 3.5); c.setAttribute('fill', g[i - 1].result === 'W' ? '#4cc27a' : '#e0645a'); svg.appendChild(c); });
    box.appendChild(svg);
    var cap = el('div', 'cap'); cap.appendChild(el('span', null, 'Pick 1')); cap.appendChild(el('span', null, 'Now: ' + u(run) + ' over ' + g.length + ' picks')); box.appendChild(cap);
  }

  function drawLedger(list) {
    var box = $('ledger'); box.textContent = '';
    if (!list.length) { box.appendChild(el('p', 'empty', 'Nothing here yet.')); return; }
    list.slice().reverse().forEach(function (e) {
      var r = el('div', 'lrow');
      var b = el('div', 'badge ' + (e.result || 'pend'), e.result === 'W' ? 'HIT' : e.result === 'L' ? 'MISS' : e.result === 'P' ? 'PUSH' : '…');
      r.appendChild(b);
      var m = el('div', 'm'); m.appendChild(el('span', null, e.sport + ' · ' + e.away_short + ' @ ' + e.home_short + ' · '));
      m.appendChild(el('span', 'pk', e.side + ' (+' + e.edge_pts + ')')); r.appendChild(m);
      var when = e.kickoff ? new Date(e.kickoff).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
      var fin = e.final ? 'Final ' + e.away_short + ' ' + e.final.away + ' - ' + e.home_short + ' ' + e.final.home : (e.kickoff && new Date(e.kickoff) < new Date() ? 'Locked, waiting on final' : 'Kickoff ' + when);
      r.appendChild(el('div', 'd', (e.final ? when + ' · ' : '') + fin + ' · Model ' + pct(e.model_side) + ' vs Mkt ' + (e.market_side ? pct(e.market_side) : 'n/a')));
      var x = units(e), uu = el('div', 'u ' + (x > 0 ? 'pos' : x < 0 ? 'neg' : ''), e.result ? u(x) : '—');
      uu.appendChild(el('small', null, e.result ? 'units' : 'pending')); r.appendChild(uu);
      box.appendChild(r);
    });
  }

  function apply() {
    var list = filt === 'All' ? all : all.filter(function (e) { return e.sport === filt; });
    drawScore(list); drawChart(list); drawLedger(list);
    [].forEach.call($('filters').children, function (b) { b.className = b.textContent === filt ? 'on' : ''; });
  }

  fetch('/data/results.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
    all = (d.entries || []).slice().sort(function (a, b) { return (a.kickoff || '').localeCompare(b.kickoff || ''); });
    var sports = ['All'].concat(all.map(function (e) { return e.sport; }).filter(function (s, i, a) { return a.indexOf(s) === i; }));
    sports.forEach(function (s) { var b = el('button', null, s); b.addEventListener('click', function () { filt = s; apply(); }); $('filters').appendChild(b); });
    apply();
    var upd = d.updated ? new Date(d.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    $('fine').textContent = 'Ledger updated ' + upd + ' · A model, not a crystal ball. For fun only.';
  }).catch(function () { $('ledger').textContent = 'Ledger unavailable right now.'; });
})();
