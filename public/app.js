(function () {
  'use strict';
  var g_fitLabels = function () {};

  var GAUGES = [
    { id: 'KEE', src: 'usbr', name: 'Martin', note: 'Below Keechelus Dam', ll: [47.3222, -121.3389], side: 'r' },
    { id: 'EASW', src: 'usbr', name: 'Easton', note: 'Upper Upper', ll: [47.2389, -121.1778], side: 'r' },
    { id: 'YUMW', src: 'usbr', name: 'Cle Elum', note: 'Yakima at Cle Elum', ll: [47.1919, -120.9456], side: 'l' },
    { id: 'ELNW', src: 'usbr', name: 'Ellensburg', note: 'Above the canyon', ll: [47.0, -120.6], side: 'r' },
    { id: '12484500', name: 'Umtanum', note: 'The canyon', egg: true, ll: [46.8626, -120.4801], side: 'r' }
  ];
  // Reclamation Hydromet, proxied same-origin by Netlify (see netlify.toml) because usbr.gov sends no CORS headers
  var USBR = '/api/usbr?pcode=Q&back=24&format=csv&station=';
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
  var OGC = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&parameter_code=00060&monitoring_location_id=USGS-';
  var IV = 'https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=00060&period=P1D&sites=';
  var STALE_MS = 3 * 86400000;

  function fetchT(url, ms) {
    var c = new AbortController();
    var t = setTimeout(function () { c.abort(); }, ms);
    return fetch(url, { signal: c.signal }).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(t); throw e; });
  }

  function ago(ms) {
    var m = Math.max(0, Math.round(ms / 60000));
    if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60);
    if (h < 48) return h + 'h ago';
    return Math.round(h / 24) + ' days ago';
  }

  function setVal(card, g, num, whenMs, cached) {
    var v = card.querySelector('.gval');
    v.textContent = fmt(num);
    v.appendChild(el('span', 'unit', ' cfs'));
    card.querySelector('.gsub').textContent = (cached ? 'last known, ' : 'updated ') + ago(Date.now() - whenMs);
    if (g.egg && !v.getAttribute('data-egg')) { v.setAttribute('data-egg', '1'); wireEgg(v); }
    g.cur = { num: num, when: whenMs, cached: cached };
    if (g.pinVal) g.pinVal.textContent = fmt(num); g_fitLabels();
  }

  function setMsg(card, txt) {
    var v = card.querySelector('.gval');
    if (v.textContent === '\u2026') v.textContent = '\u2014';
    card.querySelector('.gsub').textContent = txt;
  }

  function loadFlows() {
    var box = $('flowCards');
    GAUGES.forEach(function (g) {
      var c = el('div', 'card');
      c.appendChild(el('div', 'gname', g.name));
      c.appendChild(el('div', 'gnote', g.note));
      c.appendChild(el('div', 'gval', '\u2026'));
      c.appendChild(el('div', 'gsub', 'loading'));
      box.appendChild(c);
      loadGauge(c, g);
    });
    stamp();
  }

  // Hydromet timestamps are Pacific local time ('YYYY-MM-DD HH:MM')
  function pacificMs(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(s); if (!m) return NaN;
    var utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    var la = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
    var asUtc = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'UTC' }));
    return utc + (asUtc - la);
  }

  function fetchText(url, ms) {
    var c = new AbortController();
    var t = setTimeout(function () { c.abort(); }, ms);
    return fetch(url, { signal: c.signal }).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }, function (e) { clearTimeout(t); throw e; });
  }

  function loadUsbr(card, g, key, cached) {
    fetchText(USBR + g.id, 12000).then(function (txt) {
      var rows = txt.replace(/<[^>]*>/g, '').split(/\r?\n/).map(function (l) { return l.split(','); })
        .filter(function (r) { return r.length >= 2 && /^\d{4}-/.test(r[0].trim()); })
        .map(function (r) { return { t: pacificMs(r[0].trim()), v: parseFloat(r[1]) }; })
        .filter(function (p) { return isFinite(p.t) && isFinite(p.v) && p.v >= 0; });
      if (!rows.length) throw new Error('no data');
      var last = rows[rows.length - 1];
      if (Date.now() - last.t > STALE_MS) { setMsg(card, 'gauge offline'); if (g.pinVal) g.pinVal.textContent = 'off'; g_fitLabels(); return; }
      setVal(card, g, last.v, last.t, false);
      try { localStorage.setItem(key, JSON.stringify({ v: last.v, t: last.t })); } catch (e) {}
      var vals = rows.map(function (p) { return p.v; });
      if (vals.length < 4) return;
      var now = vals[vals.length - 1], then = vals[0];
      var pct = then > 0 ? (now - then) / then * 100 : 0;
      var dir = Math.abs(pct) < 3 ? 'steady' : (pct > 0 ? 'rising' : 'dropping');
      var arrow = dir === 'steady' ? '\u2192' : (dir === 'rising' ? '\u2191' : '\u2193');
      var text = arrow + ' ' + dir + (dir === 'steady' ? '' : ' ' + Math.abs(pct).toFixed(0) + '%') + ' in 24h';
      card.appendChild(el('div', 'trend ' + dir, text));
      card.appendChild(spark(vals));
      g.trend = { dir: dir, text: text, vals: vals };
      if (g.pinEl) { g.pinEl.className = 'pin ' + dir; g.pinUnit.textContent = 'cfs ' + arrow; }
    }).catch(function () {
      if (!cached) setMsg(card, 'Hydromet not responding, try again later');
      if (!cached && g.pinVal) g.pinVal.textContent = '\u2014'; g_fitLabels();
    });
  }

  function loadGauge(card, g) {
    var key = 'ye_flow_' + g.id, cached = null;
    try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    if (cached && isFinite(cached.v)) setVal(card, g, cached.v, cached.t, true);
    if (g.src === 'usbr') return loadUsbr(card, g, key, cached);
    fetchT(OGC + g.id, 8000).then(function (d) {
      var f = d.features && d.features[0];
      if (!f) throw new Error('no data');
      var num = parseFloat(f.properties.value), t = new Date(f.properties.time).getTime();
      if (!isFinite(num) || num < 0) throw new Error('bad value');
      if (Date.now() - t > STALE_MS) { setMsg(card, 'gauge offline'); if (g.pinVal) g.pinVal.textContent = 'off'; g_fitLabels(); return; }
      setVal(card, g, num, t, false);
      try { localStorage.setItem(key, JSON.stringify({ v: num, t: t })); } catch (e) {}
    }).catch(function () {
      if (!cached) setMsg(card, 'USGS not responding, try again later');
      if (!cached && g.pinVal) g.pinVal.textContent = '\u2014'; g_fitLabels();
    });
    fetchT(IV + g.id, 12000).then(function (d) {
      var ts = (d.value && d.value.timeSeries) || [];
      var vals = ts.length ? ts[0].values[0].value.map(function (p) { return parseFloat(p.value); })
        .filter(function (x) { return isFinite(x) && x >= 0; }) : [];
      if (vals.length < 4) return;
      var now = vals[vals.length - 1], then = vals[0];
      var pct = then > 0 ? (now - then) / then * 100 : 0;
      var dir = Math.abs(pct) < 3 ? 'steady' : (pct > 0 ? 'rising' : 'dropping');
      var arrow = dir === 'steady' ? '\u2192' : (dir === 'rising' ? '\u2191' : '\u2193');
      card.appendChild(el('div', 'trend ' + dir, arrow + ' ' + dir + (dir === 'steady' ? '' : ' ' + Math.abs(pct).toFixed(0) + '%') + ' in 24h'));
      card.appendChild(spark(vals));
      g.trend = { dir: dir, text: arrow + ' ' + dir + (dir === 'steady' ? '' : ' ' + Math.abs(pct).toFixed(0) + '%') + ' in 24h', vals: vals };
      if (g.pinEl) { g.pinEl.className = 'pin ' + dir; g.pinUnit.textContent = 'cfs ' + arrow; }
    }).catch(function () {});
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

  /* ---------- map ---------- */
  function popupFor(g) {
    var w = el('div', 'pop');
    w.appendChild(el('div', 'pop-name', g.name));
    w.appendChild(el('div', 'pop-note', g.note));
    if (g.cur) {
      w.appendChild(el('div', 'pop-val', fmt(g.cur.num) + ' cfs'));
      w.appendChild(el('div', 'pop-sub', (g.cur.cached ? 'last known, ' : 'updated ') + ago(Date.now() - g.cur.when)));
    } else { w.appendChild(el('div', 'pop-sub', 'loading')); }
    if (g.trend) { w.appendChild(el('div', 'trend ' + g.trend.dir, g.trend.text)); w.appendChild(spark(g.trend.vals)); }
    return w;
  }

  function initMap() {
    if (!window.L || !$('map')) return;
    var map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.25 });
    var base = 'https://basemap.nationalmap.gov/arcgis/rest/services/';
    var topo = L.tileLayer(base + 'USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'USGS The National Map' });
    var sat = L.tileLayer(base + 'USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'USGS The National Map' });
    topo.addTo(map);
    L.control.layers({ 'Topo': topo, 'Satellite': sat }, null, { position: 'topright' }).addTo(map);
    var FLOAT_BOUNDS = [[46.80, -121.38], [47.36, -120.42]];
    var RIVER_BOUNDS = [[46.12, -121.3], [47.42, -119.4]];
    map.fitBounds(FLOAT_BOUNDS, { padding: [12, 12] });
    fetch('data/river.geojson').then(function (r) { return r.json(); }).then(function (gj) {
      L.geoJSON(gj, { style: { color: '#ffffff', weight: 7, opacity: 0.85 }, interactive: false }).addTo(map);
      L.geoJSON(gj, { style: { color: '#1d7fd6', weight: 4, opacity: 0.95 }, interactive: false }).addTo(map);
      return fetch('data/sections.json').then(function (r) { return r.json(); });
    }).then(function (secs) { if (secs) drawSections(map, secs, FLOAT_BOUNDS, RIVER_BOUNDS); }).catch(function () {});
    GAUGES.forEach(function (g) {
      var d = el('div', 'pin');
      var b = el('b', null, '\u2026');
      var u = el('span', null, 'cfs');
      d.appendChild(b); d.appendChild(u);
      g.pinEl = d; g.pinVal = b; g.pinUnit = u;
      var icon = L.divIcon({ className: 'flow-pin side-' + (g.side || 'up'), html: d, iconSize: null });
      g.marker = L.marker(g.ll, { icon: icon, title: g.name, riseOnHover: true }).addTo(map);
      g.marker.bindPopup(function () { return popupFor(g); });
      if (g.egg) wireEgg(d);
    });
    // keep flow labels on-screen: flip a label to the other side when its pin is near an edge
    function fitLabels() {
      var w = map.getSize().x;
      GAUGES.forEach(function (g) {
        var e = g.marker && g.marker.getElement(); if (!e) return;
        var x = map.latLngToContainerPoint(g.ll).x;
        var lw = (g.pinEl && g.pinEl.offsetWidth || 90) + 18;
        var side = g.side || 'r';
        if (side === 'r' && x + lw > w) side = 'l';
        else if (side === 'l' && x - lw < 0) side = 'r';
        e.classList.remove('side-r', 'side-l', 'side-up');
        e.classList.add('side-' + side);
      });
    }
    map.on('moveend zoomend resize', fitLabels);
    setTimeout(fitLabels, 0);
    g_fitLabels = fitLabels;
  }

  function dirLink(p) {
    var a = el('a', 'dir', 'directions');
    a.href = 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lon;
    a.target = '_blank'; a.rel = 'noopener';
    return a;
  }
  function secPopup(s) {
    var w = el('div', 'sec-pop');
    var h = el('div', 'sec-name', s.name); h.style.borderLeftColor = s.color; w.appendChild(h);
    w.appendChild(el('div', 'sec-meta', s.miles + ' mi \u00b7 ' + s.time));
    var ul = el('ul', 'sec-notes');
    s.notes.forEach(function (n) { ul.appendChild(el('li', null, n)); });
    w.appendChild(ul);
    [['Put in', s.putIn, 'in'], ['Take out', s.takeOut, 'out']].forEach(function (x) {
      var r = el('div', 'sec-pt ' + x[2]);
      r.appendChild(el('b', null, x[0] + ': ')); r.appendChild(document.createTextNode(x[1].name + ' '));
      r.appendChild(dirLink(x[1])); w.appendChild(r);
    });
    return w;
  }
  function drawSections(map, secs, floatB, riverB) {
    var chips = $('secChips');
    var pts = {};
    secs.forEach(function (s) {
      L.polyline(s.line, { color: '#ffffff', weight: 10, opacity: 0.9, interactive: false }).addTo(map);
      s.layer = L.polyline(s.line, { color: s.color, weight: 6, opacity: 1 }).addTo(map);
      s.layer.bindPopup(function () { return secPopup(s); });
      [[s.putIn, 'in'], [s.takeOut, 'out']].forEach(function (x) {
        var k = x[0].name;
        if (!pts[k]) pts[k] = { p: x[0], roles: [] };
        pts[k].roles.push((x[1] === 'in' ? 'Put in for ' : 'Take out for ') + s.name);
      });
      if (chips) {
        var c = el('button', 'chip', s.name);
        c.style.setProperty('--c', s.color);
        c.addEventListener('click', function () { map.fitBounds(s.layer.getBounds(), { padding: [30, 30] }); s.layer.openPopup(s.line[Math.floor(s.line.length / 2)]); });
        chips.appendChild(c);
      }
    });
    Object.keys(pts).forEach(function (k) {
      var o = pts[k];
      var put = o.roles.some(function (r) { return r.indexOf('Put in') === 0; });
      var take = o.roles.some(function (r) { return r.indexOf('Take out') === 0; });
      var col = put && take ? '#f5f5f5' : put ? '#2fb344' : '#e03131';
      var m = L.circleMarker([o.p.lat, o.p.lon], { radius: 7, color: '#1b1f1d', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(map);
      m.bindPopup(function () {
        var w = el('div', 'sec-pop');
        w.appendChild(el('div', 'sec-name', o.p.name));
        o.roles.forEach(function (r) { w.appendChild(el('div', 'sec-meta', r)); });
        w.appendChild(dirLink(o.p));
        return w;
      });
    });
    if (chips) {
      var all = el('button', 'chip ghost', 'All floats');
      all.addEventListener('click', function () { map.closePopup(); map.fitBounds(floatB, { padding: [12, 12] }); });
      var riv = el('button', 'chip ghost', 'Whole river');
      riv.addEventListener('click', function () { map.closePopup(); map.fitBounds(riverB, { paddingTopLeft: [10, 30], paddingBottomRight: [10, 40], maxZoom: 10 }); });
      chips.insertBefore(all, chips.firstChild); chips.appendChild(riv);
    }
  }

  /* ---------- weather (NWS) ---------- */
  function loadWx() {
    var box = $('wx');
    fetchT(WX_URL, 10000).then(function (d) {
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

  /* ---------- upper basin teacups (rebuild of Reclamation yaktea map, upper section) ---------- */
  function loadBasin() {
    var box = $('basinMap'); if (!box) return;
    var NS = 'http://www.w3.org/2000/svg';
    var RES = [
      { id: 'KEE', name: 'Keechelus', cap: 157800, c: [52, 34] },
      { id: 'KAC', name: 'Kachess', cap: 239000, c: [165, 28] },
      { id: 'CLE', name: 'Cle Elum', cap: 436900, c: [302, 34] }
    ];
    var PTS = [
      { id: 'EASW', name: 'Easton', at: [105, 125], lab: [100, 141, 'end'] },
      { id: 'YUMW', name: 'Cle Elum', at: [180, 138], lab: [180, 155, 'middle'] },
      { id: 'TNAW', name: 'Teanaway', at: [250, 84], lab: [257, 87, 'start'] },
      { id: 'TEAW', name: 'Lambert Rd', at: [245, 114], lab: [252, 117, 'start'] },
      { id: 'YRWW', name: 'Horlick', at: [290, 172], lab: [286, 187, 'end'] },
      { id: '12484500', usgs: true, name: 'Umtanum', at: [325, 200], lab: [320, 216, 'end'] },
      { id: 'RBDW', name: 'Below Roza', at: [346, 230], lab: [339, 241, 'end'] }
    ];
    function s(tag, attrs, parent) {
      var n = document.createElementNS(NS, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      if (parent) parent.appendChild(n);
      return n;
    }
    function fmtN(n) { return Math.round(n).toLocaleString('en-US'); }
    var svg = s('svg', { viewBox: '0 0 380 245', role: 'img', 'aria-label': 'Upper Yakima basin: reservoirs and river gauges' });
    var defs = s('defs', {}, svg);
    s('path', { 'class': 'rv', d: 'M52 60 L70 100 L105 125 L160 135 L205 142 L245 150 L290 172 L325 200 L350 236' }, svg);
    s('path', { 'class': 'rv trib', d: 'M165 56 L152 133' }, svg);
    s('path', { 'class': 'rv trib', d: 'M302 60 Q272 118 205 142' }, svg);
    s('path', { 'class': 'rv trib', d: 'M250 78 L245 112 L249 150' }, svg);
    var cups = {};
    RES.forEach(function (r, i) {
      var cx = r.c[0], cy = r.c[1], tw = 28, bw = 11, hh = 13;
      var poly = (cx - tw) + ',' + (cy - hh) + ' ' + (cx + tw) + ',' + (cy - hh) + ' ' + (cx + bw) + ',' + (cy + hh) + ' ' + (cx - bw) + ',' + (cy + hh);
      var cp = s('clipPath', { id: 'cup' + i }, defs); s('polygon', { points: poly }, cp);
      s('polygon', { 'class': 'cup', points: poly }, svg);
      var water = s('rect', { 'class': 'water', x: cx - tw, y: cy + hh, width: tw * 2, height: 0, 'clip-path': 'url(#cup' + i + ')' }, svg);
      s('polygon', { points: poly, fill: 'none', 'class': 'cupline' }, svg);
      var t = s('text', { x: cx, y: cy + hh + 11, 'text-anchor': 'middle' }, svg);
      t.textContent = r.name;
      cups[r.id] = { water: water, top: cy - hh, bot: cy + hh, label: t, r: r };
    });
    var dots = {};
    PTS.forEach(function (p) {
      s('circle', { 'class': 'dot', cx: p.at[0], cy: p.at[1], r: 3.6 }, svg);
      var t = s('text', { x: p.lab[0], y: p.lab[1], 'text-anchor': p.lab[2] }, svg);
      t.textContent = p.name + ' ';
      var v = s('tspan', { 'class': 'v' }, t); v.textContent = '\u2026';
      dots[p.id] = v;
    });
    box.appendChild(svg);
    var cardsBox = $('resCards'), cards = {};
    RES.forEach(function (r) {
      var c = el('div', 'res');
      c.appendChild(el('b', null, r.name));
      var pct = el('div', 'pct', '\u2026'); c.appendChild(pct);
      var af = el('small', null, 'of ' + fmtN(r.cap) + ' AF'); c.appendChild(af);
      var out = el('small', null, 'outflow \u2026'); c.appendChild(out);
      cardsBox.appendChild(c);
      cards[r.id] = { pct: pct, af: af, out: out };
    });
    function lastRow(txt) {
      var rows = txt.replace(/<[^>]*>/g, '').split(/\r?\n/).map(function (l) { return l.split(','); })
        .filter(function (r) { return r.length >= 2 && /^\d{4}-/.test(r[0].trim()); })
        .map(function (r) { return { t: pacificMs(r[0].trim()), v: parseFloat(r[1]) }; })
        .filter(function (p) { return isFinite(p.t) && isFinite(p.v) && p.v >= 0; });
      if (!rows.length) throw new Error('no data');
      var last = rows[rows.length - 1];
      if (Date.now() - last.t > STALE_MS) throw new Error('stale');
      return last;
    }
    function usbr(st, pc) { return fetchText('/api/usbr?pcode=' + pc + '&back=24&format=csv&station=' + st, 12000).then(lastRow); }
    var stor = {}, newest = 0;
    function summary() {
      var have = RES.filter(function (r) { return stor[r.id] != null; });
      if (have.length !== RES.length) return;
      var tot = 0, cap = 0; RES.forEach(function (r) { tot += stor[r.id]; cap += r.cap; });
      $('basinSum').textContent = 'Upper three reservoirs: ' + fmtN(tot) + ' of ' + fmtN(cap) + ' acre-feet (' + Math.round(tot / cap * 100) + '% full)' + (newest ? ' \u00b7 updated ' + ago(Date.now() - newest) : '');
    }
    RES.forEach(function (r) {
      usbr(r.id, 'AF').then(function (p) {
        stor[r.id] = p.v; newest = Math.max(newest, p.t);
        var f = Math.max(0, Math.min(1, p.v / r.cap)), cu = cups[r.id], hgt = (cu.bot - cu.top) * f;
        cu.water.setAttribute('y', cu.bot - hgt); cu.water.setAttribute('height', hgt);
        cu.label.textContent = r.name + ' ' + Math.round(f * 100) + '%';
        cards[r.id].pct.textContent = Math.round(f * 100) + '% full';
        cards[r.id].af.textContent = fmtN(p.v) + ' of ' + fmtN(r.cap) + ' AF';
        summary();
      }).catch(function () { cards[r.id].pct.textContent = '\u2014'; });
      usbr(r.id, 'Q').then(function (p) { cards[r.id].out.textContent = 'outflow ' + fmtN(p.v) + ' cfs'; })
        .catch(function () { cards[r.id].out.textContent = 'outflow \u2014'; });
    });
    PTS.forEach(function (p) {
      var job = p.usgs
        ? fetchT(OGC + p.id, 8000).then(function (d) { var f = d.features && d.features[0]; if (!f) throw new Error('none'); return { v: parseFloat(f.properties.value) }; })
        : usbr(p.id, 'Q');
      job.then(function (x) { dots[p.id].textContent = isFinite(x.v) ? fmtN(x.v) + ' cfs' : '\u2014'; })
        .catch(function () { dots[p.id].textContent = '\u2014'; });
    });
  }

  /* ---------- gallery ---------- */
  // Pig Pen: random-order slideshow with a slow pan/tilt zoom (Ken Burns) and crossfade
  function loadGallery() {
    var box = $('gallery');
    var SLIDE_MS = 6500;
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    fetch('gallery/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (list) {
      if (!list || !list.length) { box.appendChild(el('p', 'empty', 'Pigs incoming.')); return; }
      var srcs = list.map(function (f) { return 'gallery/' + f; });
      var a = el('img'), b = el('img');
      [a, b].forEach(function (im) { im.alt = 'Rainbow trout'; im.decoding = 'async'; im.addEventListener('click', function () { openLB(im.src); }); box.appendChild(im); });
      var bag = [], last = null, front = a, back = b;
      function nextSrc() {
        if (!bag.length) {
          bag = srcs.slice();
          for (var i = bag.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = bag[i]; bag[i] = bag[j]; bag[j] = t; }
          if (bag.length > 1 && bag[bag.length - 1] === last) bag.unshift(bag.pop());
        }
        last = bag.pop(); return last;
      }
      function kb(im) {
        if (still) { im.style.transform = 'none'; return; }
        var s0 = 1.04 + Math.random() * 0.08, s1 = 1.16 + Math.random() * 0.12;
        var ang = Math.random() * Math.PI * 2, d = 4 + Math.random() * 4;
        var dx = (Math.cos(ang) * d).toFixed(2), dy = (Math.sin(ang) * d).toFixed(2);
        im.style.transition = 'none';
        im.style.transform = 'scale(' + s0 + ') translate(' + (-dx / 2) + '%,' + (-dy / 2) + '%)';
        void im.offsetWidth;
        im.style.transition = 'opacity 1.2s ease, transform ' + (SLIDE_MS + 1500) + 'ms linear';
        im.style.transform = 'scale(' + s1 + ') translate(' + dx + '%,' + dy + '%)';
      }
      function show() {
        var src = nextSrc(), pre = new Image();
        pre.onload = pre.onerror = function () {
          back.src = src; kb(back);
          back.classList.add('on'); front.classList.remove('on');
          var t = front; front = back; back = t;
          setTimeout(tick, SLIDE_MS);
        };
        pre.src = src;
      }
      function tick() { if (document.hidden) { setTimeout(tick, 1000); return; } show(); }
      show();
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

  try { initMap(); } catch (e) {}
  loadFlows();
  loadBasin();
  loadWx();
  loadGallery();
})();
