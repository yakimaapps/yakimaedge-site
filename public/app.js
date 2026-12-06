(function () {
  'use strict';

  var GAUGES = [
    { id: '12479500', name: 'Cle Elum', note: 'Upper river' },
    { id: '12484500', name: 'Umtanum', note: 'The canyon', egg: true },
    { id: '12500450', name: 'Union Gap', note: 'Above Ahtanum Creek' },
    { id: '12510500', name: 'Kiona', note: 'Lower river' }
  ];
  var WX_URL = 'https://api.weather.gov/gridpoints/PDT/88,166/forecast';

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  function $(id) { return document.getElementById(id); }

  /* ---------- river flows (USGS) ---------- */
  function loadFlows() {
    var box = $('flowCards');
    GAUGES.forEach(function (g) {
      var c = el('div', 'card');
      c.id = 'g' + g.id;
      c.appendChild(el('div', 'gname', g.name));
      c.appendChild(el('div', 'gnote', g.note));
      c.appendChild(el('div', 'gval', '…'));
      box.appendChild(c);
    });
    var url = 'https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=00060&period=P1D&siteStatus=all&sites=' +
      GAUGES.map(function (g) { return g.id; }).join(',');
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('usgs ' + r.status);
      return r.json();
    }).then(function (d) {
      var ts = (d.value && d.value.timeSeries) || [];
      GAUGES.forEach(function (g) {
        var t = ts.filter(function (x) { return x.sourceInfo.siteCode[0].value === g.id; })[0];
        var vals = t ? t.values[0].value.map(function (p) { return parseFloat(p.value); })
          .filter(function (x) { return isFinite(x) && x >= 0; }) : [];
        renderGauge($('g' + g.id), g, vals);
      });
      stamp();
    }).catch(function () {
      GAUGES.forEach(function (g) { $('g' + g.id).querySelector('.gval').textContent = '—'; });
    });
  }

  function renderGauge(card, g, vals) {
    var v = card.querySelector('.gval');
    if (!vals.length) { latestFallback(card, g); return; }
    var now = vals[vals.length - 1], then = vals[0];
    v.textContent = fmt(now);
    v.appendChild(el('span', 'unit', ' cfs'));
    var pct = then > 0 ? (now - then) / then * 100 : 0;
    var dir = Math.abs(pct) < 3 ? 'steady' : (pct > 0 ? 'rising' : 'dropping');
    var arrow = dir === 'steady' ? '→' : (dir === 'rising' ? '↑' : '↓');
    card.appendChild(el('div', 'trend ' + dir, arrow + ' ' + dir + (dir === 'steady' ? '' : ' ' + Math.abs(pct).toFixed(0) + '%')));
    card.appendChild(spark(vals));
    if (g.egg) wireEgg(v);
  }


  function ago(ms) {
    var h = ms / 3600000;
    if (h < 48) return Math.round(h) + 'h ago';
    return Math.round(h / 24) + ' days ago';
  }

  function latestFallback(card, g) {
    var v = card.querySelector('.gval');
    var url = 'https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=00060&siteStatus=all&sites=' + g.id;
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      var ts = (d.value && d.value.timeSeries) || [];
      var pts = ts.length ? ts[0].values[0].value : [];
      var last = pts.length ? pts[pts.length - 1] : null;
      var num = last ? parseFloat(last.value) : NaN;
      if (!last || !isFinite(num) || num < 0) { v.textContent = '—'; card.appendChild(el('div', 'trend steady', 'gauge offline')); return; }
      v.textContent = fmt(num);
      v.appendChild(el('span', 'unit', ' cfs'));
      var age = Date.now() - new Date(last.dateTime).getTime();
      card.appendChild(el('div', 'trend steady', 'last reading ' + ago(age) + ' · gauge not reporting'));
      if (g.egg) wireEgg(v);
    }).catch(function () { v.textContent = '—'; });
  }

  function spark(vals) {
    var NS = 'http://www.w3.org/2000/svg', w = 120, h = 28;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'spark');
    svg.setAttribute('aria-hidden', 'true');
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), rng = (max - min) || 1;
    var step = w / Math.max(1, vals.length - 1);
    var pts = vals.map(function (x, i) {
      return (i * step).toFixed(1) + ',' + (h - 2 - (x - min) / rng * (h - 4)).toFixed(1);
    }).join(' ');
    var pl = document.createElementNS(NS, 'polyline');
    pl.setAttribute('points', pts);
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', 'currentColor');
    pl.setAttribute('stroke-width', '1.5');
    pl.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(pl);
    return svg;
  }

  /* ---------- weather (NWS) ---------- */
  function loadWx() {
    var box = $('wx');
    fetch(WX_URL).then(function (r) {
      if (!r.ok) throw new Error('nws ' + r.status);
      return r.json();
    }).then(function (d) {
      box.textContent = '';
      (d.properties.periods || []).slice(0, 6).forEach(function (p) {
        var c = el('div', 'wxc');
        c.appendChild(el('div', 'wxn', p.name));
        c.appendChild(el('div', 'wxt', p.temperature + '°' + (p.temperatureUnit || '')));
        c.appendChild(el('div', 'wxs', p.shortForecast));
        c.appendChild(el('div', 'wxw', 'Wind ' + (p.windSpeed || '?') + ' ' + (p.windDirection || '')));
        box.appendChild(c);
      });
    }).catch(function () {
      box.textContent = '';
      box.appendChild(el('p', 'empty', 'Forecast unavailable right now.'));
    });
  }

  /* ---------- gallery ---------- */
  function loadGallery() {
    var box = $('gallery');
    fetch('gallery/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (list) {
      if (!list || !list.length) { box.appendChild(el('p', 'empty', 'Pigs incoming.')); return; }
      list.forEach(function (f) {
        var img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = 'gallery/' + f;
        img.alt = 'Rainbow trout';
        img.addEventListener('click', function () { openLB(img.src); });
        box.appendChild(img);
      });
    }).catch(function () { box.appendChild(el('p', 'empty', 'Pigs incoming.')); });
  }
  function openLB(src) { var lb = $('lightbox'); lb.querySelector('img').src = src; lb.hidden = false; document.body.classList.add('noscroll'); }
  function closeLB() { $('lightbox').hidden = true; if ($('eddy').hidden) document.body.classList.remove('noscroll'); }

  /* ---------- the back eddy ---------- */
  var taps = [];
  function wireEgg(node) {
    node.addEventListener('click', function () {
      var t = Date.now();
      taps = taps.filter(function (x) { return t - x < 1500; });
      taps.push(t);
      if (taps.length >= 3) { taps = []; openEddy(); }
    });
  }
  var typed = '';
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeEddy(); closeLB(); return; }
    if (e.key && e.key.length === 1) {
      typed = (typed + e.key.toLowerCase()).slice(-4);
      if (typed === 'edge') openEddy();
    }
  });

  function openEddy() {
    var sel = window.getSelection && window.getSelection();
    if (sel && sel.removeAllRanges) sel.removeAllRanges();
    $('eddy').hidden = false;
    document.body.classList.add('noscroll');
    loadPicks();
  }
  function closeEddy() { $('eddy').hidden = true; document.body.classList.remove('noscroll'); }

  function pct(x) { return Math.round(x * 100) + '%'; }

  function loadPicks() {
    var body = $('eddyBody');
    body.textContent = 'Loading…';
    fetch('data/picks.json', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(renderPicks)
      .catch(function () { body.textContent = 'The eddy is empty right now.'; });
  }

  function renderPicks(p) {
    var body = $('eddyBody');
    body.textContent = '';
    var rec = p.record || {};
    var w = rec.w || 0, l = rec.l || 0, tot = w + l;
    var box = el('div', 'rec');
    [[w + '-' + l, 'Flagged picks W-L'], [tot ? pct(w / tot) : '—', 'Hit rate'], [String(rec.graded || tot), 'Graded']].forEach(function (x) {
      var d = el('div'); d.appendChild(el('b', null, x[0])); d.appendChild(el('span', null, x[1])); box.appendChild(d);
    });
    body.appendChild(box);
    if (rec.since) body.appendChild(el('p', 'since', 'Live tracking since ' + rec.since + '. No backfilled history.'));

    (p.slates || []).forEach(function (s) {
      var sec = el('div', 'slate');
      sec.appendChild(el('h3', null, s.sport + ' · ' + s.date));
      (s.games || []).forEach(function (g) {
        var row = el('div', 'pick' + (g.flag ? ' flag' : ''));
        if (g.result) row.appendChild(el('span', 'res ' + g.result.toLowerCase(), g.result));
        row.appendChild(el('div', 'pm', g.away + ' @ ' + g.home));
        row.appendChild(el('div', 'pl', 'Model ' + g.home_short + ' ' + pct(g.model_home) + ' · Market ' + pct(g.market_home)));
        row.appendChild(el('span', 'pill', (g.flag ? '⚑ ' : '') + g.edge_pts + ' pts on ' + g.side));
        sec.appendChild(row);
      });
      body.appendChild(sec);
    });
    var upd = p.updated ? new Date(p.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    body.appendChild(el('p', 'fine', (upd ? 'Updated ' + upd + '. ' : '') + 'A model, not a crystal ball. Flagged = gap of ' + (p.flag_threshold || 7) + '+ pts.'));
  }

  function stamp() {
    $('updated').textContent = 'Flows as of ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  $('eddyClose').addEventListener('click', closeEddy);
  $('lightbox').addEventListener('click', closeLB);

  loadFlows();
  loadWx();
  loadGallery();
})();
