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
    // Phones: one finger scrolls the page; two fingers pan/zoom the map (Leaflet touchZoom pans while pinching)
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      map.dragging.disable();
      if (map.tap) map.tap.disable();
      var mEl = map.getContainer(), hint = document.createElement('div'), hintT;
      mEl.classList.add('one-finger-scroll');
      hint.className = 'map-hint'; hint.textContent = 'Use two fingers to move the map';
      mEl.appendChild(hint);
      mEl.addEventListener('touchmove', function (ev) {
        if (ev.touches.length !== 1) { hint.classList.remove('show'); return; }
        hint.classList.add('show'); clearTimeout(hintT);
        hintT = setTimeout(function () { hint.classList.remove('show'); }, 1100);
      }, { passive: true });
    }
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

  /* ---------- upper basin: hand-drawn cartographer map with live data ----------
     Geometry: OSM lake shorelines + river courses (tools/build_basin.py -> data/basin.json).
     Live: Reclamation Hydromet storage (AF) + flows (Q) via /api/usbr, Umtanum via USGS. */
  function loadBasin() {
    var box = $('basinMap'); if (!box) return;
    var NS = 'http://www.w3.org/2000/svg';
    var ST = {
      KEE: [-121.3389, 47.3222], KAC: [-121.2044, 47.2647], CLE: [-121.0733, 47.2456],
      EASW: [-121.1778, 47.2389], YUMW: [-120.9456, 47.1919], TNAW: [-120.8611, 47.2464],
      TEAW: [-120.8222, 47.19], YRWW: [-120.7392, 47.1242], RBDW: [-120.4667, 46.75], UMT: [-120.4801, 46.8626]
    };
    var RES = [
      { id: 'KEE', name: 'Keechelus', lake: 'Keechelus Lake', cap: 157800, cup: [44, 268] },
      { id: 'KAC', name: 'Kachess', lake: 'Kachess Lake', cap: 239000, cup: [114, 268] },
      { id: 'CLE', name: 'Cle Elum', lake: 'Cle Elum Lake', cap: 436900, cup: [184, 268] }
    ];
    // gauge label: [anchor, dx, dy]
    var GA = [
      { id: 'EASW', name: 'Easton', lab: ['end', -8, 12] },
      { id: 'YUMW', name: 'Cle Elum', lab: ['end', -8, 18] },
      { id: 'TNAW', name: 'Teanaway Forks', lab: ['start', 9, -3] },
      { id: 'TEAW', name: 'Lambert Rd', lab: ['start', 9, 8] },
      { id: 'YRWW', name: 'Horlick', lab: ['end', -8, 18] },
      { id: 'UMT', usgs: '12484500', name: 'Umtanum', lab: ['end', -9, 4] },
      { id: 'RBDW', name: 'Below Roza', lab: ['end', -9, 2] }
    ];
    var TOWNS = { 'Roslyn': ['middle', 0, -9], 'Thorp': ['start', 8, 4], 'Ellensburg': ['end', -9, 16] };
    function s(tag, attrs, parent) {
      var n = document.createElementNS(NS, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      if (parent) parent.appendChild(n);
      return n;
    }
    function tx(parent, x, y, str, cls, anchor, rot) {
      var a = { x: x.toFixed(1), y: y.toFixed(1), 'class': cls };
      if (anchor) a['text-anchor'] = anchor;
      if (rot) a.transform = 'rotate(' + rot.toFixed(1) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')';
      var t = s('text', a, parent); t.textContent = str; return t;
    }
    function fmtN(n) { return Math.round(n).toLocaleString('en-US'); }
    function f1(p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }
    function smooth(pts, closed) {
      var n = pts.length; if (n < 3) return 'M' + pts.map(f1).join(' L');
      var core = closed && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1] ? pts.slice(0, -1) : pts;
      var m = core.length, dd = 'M' + f1(core[0]), last = closed ? m : m - 1;
      function at(i) { return closed ? core[(i + m) % m] : core[Math.max(0, Math.min(m - 1, i))]; }
      for (var i = 0; i < last; i++) {
        var p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
        var c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        var c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        dd += ' C' + f1(c1) + ' ' + f1(c2) + ' ' + f1(p2);
      }
      return dd + (closed ? ' Z' : '');
    }
    function axis(ring) { // principal-axis angle + centroid of a polygon ring
      var cx = 0, cy = 0, n = ring.length;
      ring.forEach(function (p) { cx += p[0]; cy += p[1]; }); cx /= n; cy /= n;
      var sxx = 0, syy = 0, sxy = 0;
      ring.forEach(function (p) { var dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      var ang = 0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI;
      if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      return { c: [cx, cy], ang: ang };
    }
    function nearAng(lines, x, y) { // angle of nearest river segment to (x,y)
      var best = 1e9, ang = 0;
      lines.forEach(function (l) { for (var i = 1; i < l.length; i++) {
        var a = l[i - 1], b = l[i], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, d = (mx - x) * (mx - x) + (my - y) * (my - y);
        if (d < best) { best = d; ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; }
      } });
      if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      return ang;
    }
    fetch('data/basin.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (D) {
      var Wd = D.viewBox[2], Ht = D.viewBox[3], S0 = D.bbox[0], W0 = D.bbox[1], N0 = D.bbox[2], E0 = D.bbox[3], kx = D.kx;
      var spx = (E0 - W0) * kx, spy = N0 - S0;
      function P(lon, lat) { return [(lon - W0) * kx / spx * Wd, (N0 - lat) / spy * Ht]; }
      var svg = s('svg', { viewBox: '0 0 ' + Wd + ' ' + Ht, role: 'img', 'aria-label': 'Hand-drawn map of the upper Yakima River basin with live reservoir levels and river flows' });
      var defs = s('defs', {}, svg);
      var fi = s('filter', { id: 'yeInk', x: '-5%', y: '-5%', width: '110%', height: '110%' }, defs);
      s('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.045', numOctaves: '2', seed: '7', result: 'n' }, fi);
      s('feDisplacementMap', { 'in': 'SourceGraphic', in2: 'n', scale: '2.4', xChannelSelector: 'R', yChannelSelector: 'G' }, fi);
      var fw = s('filter', { id: 'yeWash', x: '-10%', y: '-10%', width: '120%', height: '120%' }, defs);
      s('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.025', numOctaves: '3', seed: '3', result: 'n' }, fw);
      s('feDisplacementMap', { 'in': 'SourceGraphic', in2: 'n', scale: '7', xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' }, fw);
      s('feGaussianBlur', { 'in': 'd', stdDeviation: '1.6' }, fw);
      var hp = s('pattern', { id: 'yeHatch', width: '7', height: '4.5', patternUnits: 'userSpaceOnUse' }, defs);
      s('path', { d: 'M0.5 2.2 H5', 'class': 'hatch' }, hp);
      var clipR = s('clipPath', { id: 'yeFrame' }, defs); s('rect', { x: 0, y: 0, width: Wd, height: Ht }, clipR);
      var rg = s('radialGradient', { id: 'yePaper', cx: '52%', cy: '46%', r: '62%' }, defs);
      s('stop', { offset: '0', 'stop-color': '#ebe0c4', 'stop-opacity': '.85' }, rg);
      s('stop', { offset: '.62', 'stop-color': '#efe7d2', 'stop-opacity': '.5' }, rg);
      s('stop', { offset: '1', 'stop-color': '#f4f1ea', 'stop-opacity': '0' }, rg);
      s('rect', { x: 0, y: 0, width: Wd, height: Ht, fill: 'url(#yePaper)' }, svg);
      // graticule (real lat/long, a quiet accuracy cue)
      var gr = s('g', { 'class': 'grat' }, svg);
      [47.0, 47.25].forEach(function (lat) {
        var y = P(W0, lat)[1]; s('path', { d: 'M0 ' + y.toFixed(1) + ' H' + Wd }, gr);
        tx(gr, 4, y - 3, lat.toFixed(2).replace('.00', '') + '\u00b0N', 't-grat');
      });
      [-121.25, -121.0, -120.75, -120.5].forEach(function (lon) {
        var x = P(lon, N0)[0]; s('path', { d: 'M' + x.toFixed(1) + ' 0 V' + Ht }, gr);
        tx(gr, x + 3, 12, Math.abs(lon).toString() + '\u00b0W', 't-grat');
      });
      // rivers: soft wash under a crisp ink line
      var rivers = D.rivers || {}, rclip = s('g', { 'clip-path': 'url(#yeFrame)' }, svg), wash = s('g', { 'class': 'rwash', filter: 'url(#yeWash)' }, rclip), ink = s('g', { 'class': 'rink', filter: 'url(#yeInk)' }, rclip);
      Object.keys(rivers).forEach(function (nm) {
        var main = nm === 'Yakima River';
        rivers[nm].forEach(function (l) {
          var dd = smooth(l.map(function (p) { return [p[0], p[1]]; }), false);
          s('path', { d: dd, 'class': main ? 'w-main' : 'w-trib' }, wash);
          s('path', { d: dd, 'class': main ? 'r-main' : 'r-trib' }, ink);
        });
      });
      // lakes: wash + engraved hatching + ink shoreline
      var lakes = D.lakes || {}, lakeG = s('g', {}, svg);
      Object.keys(lakes).forEach(function (nm) {
        var L = lakes[nm], dd = L.outer.concat(L.inner || []).map(function (r) { return smooth(r, true); }).join(' ');
        s('path', { d: dd, 'class': 'l-wash', 'fill-rule': 'evenodd', filter: 'url(#yeWash)' }, lakeG);
        s('path', { d: dd, fill: 'url(#yeHatch)', 'fill-rule': 'evenodd' }, lakeG);
        s('path', { d: dd, 'class': 'l-ink', 'fill-rule': 'evenodd', filter: 'url(#yeInk)' }, lakeG);
      });
      var labels = s('g', {}, svg);
      // lake names along each lake's long axis
      Object.keys(lakes).forEach(function (nm) {
        var o = lakes[nm].outer[0]; if (!o) return;
        var ax = axis(o), c = ax.c;
        tx(labels, c[0] + 11, c[1], nm.replace(' Lake', ' L.'), 't-lake halo', 'middle', ax.ang);
      });
      // river names
      var yak = rivers['Yakima River'] || [];
      [['Yakima River', yak, -120.505, 46.925, 13], ['Cle Elum River', rivers['Cle Elum River'] || [], -121.085, 47.405, 10],
       ['Teanaway R.', rivers['Teanaway River'] || [], -120.86, 47.205, -10]].forEach(function (q) {
        if (!q[1].length) return;
        var p = P(q[2], q[3]), ang = nearAng(q[1], p[0], p[1]), rad = (ang + 90) * Math.PI / 180;
        tx(labels, p[0] + Math.cos(rad) * q[4], p[1] + Math.sin(rad) * q[4], q[0], 't-river halo', 'middle', ang);
      });
      // towns (Easton / Cle Elum are carried by their gauges)
      var elnTemp = null;
      (D.towns || []).forEach(function (t) {
        var o = TOWNS[t.name]; if (!o) return;
        s('rect', { x: t.xy[0] - 2.4, y: t.xy[1] - 2.4, width: 4.8, height: 4.8, 'class': 'town' }, labels);
        tx(labels, t.xy[0] + o[1], t.xy[1] + o[2], t.name, t.name === 'Ellensburg' ? 't-city halo' : 't-town halo', o[0]);
        if (t.name === 'Ellensburg') elnTemp = tx(labels, t.xy[0] + o[1], t.xy[1] + o[2] + 16, '', 't-temp halo', o[0]);
      });
      // teacups at each reservoir, with a dotted leader to the dam
      var cups = {}, cupG = s('g', {}, svg);
      RES.forEach(function (r, i) {
        var dam = P(ST[r.id][0], ST[r.id][1]), cx = r.cup[0], cy = r.cup[1], tw = 20, bw = 8, hh = 13;
        s('path', { d: 'M' + f1(dam) + ' L' + cx.toFixed(1) + ' ' + (cy - hh).toFixed(1), 'class': 'leader' }, cupG);
        s('path', { d: 'M' + (dam[0] - 3.5) + ' ' + dam[1] + ' h7', 'class': 'dam' }, cupG);
        var poly = (cx - tw) + ',' + (cy - hh) + ' ' + (cx + tw) + ',' + (cy - hh) + ' ' + (cx + bw) + ',' + (cy + hh) + ' ' + (cx - bw) + ',' + (cy + hh);
        var cp = s('clipPath', { id: 'yeCup' + i }, defs); s('polygon', { points: poly }, cp);
        s('polygon', { points: poly, 'class': 'cup-bg' }, cupG);
        var water = s('rect', { x: cx - tw, y: cy + hh, width: tw * 2, height: 0, 'class': 'cup-w', 'clip-path': 'url(#yeCup' + i + ')' }, cupG);
        s('polygon', { points: poly, 'class': 'cup-ink', filter: 'url(#yeInk)' }, cupG);
        var pct = tx(cupG, cx, cy + hh + 20, '\u2026', 't-cuppct halo', 'middle');
        var af = tx(cupG, cx, cy + hh + 34, '', 't-cupaf halo', 'middle');
        var out = tx(cupG, cx, cy + hh + 47, '', 't-cupout halo', 'middle');
        cups[r.id] = { water: water, top: cy - hh, bot: cy + hh, pct: pct, af: af, out: out };
      });
      // gauges
      var gaugeG = s('g', {}, svg), vals = {};
      GA.forEach(function (g) {
        var p = P(ST[g.id][0], ST[g.id][1]);
        s('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 4.6, 'class': 'g-ring' }, gaugeG);
        s('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 1.9, 'class': 'g-dot' }, gaugeG);
        var lx = p[0] + g.lab[1], ly = p[1] + g.lab[2];
        tx(gaugeG, lx, ly, g.name, 't-gname halo', g.lab[0]);
        vals[g.id] = tx(gaugeG, lx, ly + 15, '\u2026', 't-gval halo', g.lab[0]);
      });
      // compass rose
      var cr = s('g', { transform: 'translate(548 78)', 'class': 'rose', filter: 'url(#yeInk)' }, svg);
      s('circle', { r: 21, 'class': 'rose-ring' }, cr);
      s('path', { d: 'M0 -30 L5 0 L0 30 L-5 0 Z', 'class': 'rose-a' }, cr);
      s('path', { d: 'M-30 0 L0 -5 L30 0 L0 5 Z', 'class': 'rose-b' }, cr);
      s('path', { d: 'M0 -30 L5 0 L0 0 Z M0 30 L-5 0 L0 0 Z M-30 0 L0 5 L0 0 Z M30 0 L0 -5 L0 0 Z', 'class': 'rose-dark' }, cr);
      tx(svg, 548, 38, 'N', 't-rose', 'middle');
      // scale bar (true scale at this latitude)
      var pxPerMi = Wd / (spx * 111.32) * 1.60934, sb = s('g', { transform: 'translate(30 ' + (Ht - 26) + ')' }, svg);
      for (var k = 0; k < 4; k++) s('rect', { x: (k * 2.5 * pxPerMi).toFixed(1), y: 0, width: (2.5 * pxPerMi).toFixed(1), height: 5, 'class': k % 2 ? 'sb-l' : 'sb-d' }, sb);
      tx(sb, 0, -5, '0', 't-small', 'middle'); tx(sb, 5 * pxPerMi, -5, '5', 't-small', 'middle'); tx(sb, 10 * pxPerMi, -5, '10 miles', 't-small', 'start');
      // cartouche
      var ca = s('g', { transform: 'translate(28 ' + (Ht - 170) + ')' }, svg);
      s('rect', { x: 0, y: 0, width: 262, height: 118, rx: 3, 'class': 'ca-out', filter: 'url(#yeInk)' }, ca);
      s('rect', { x: 5, y: 5, width: 252, height: 108, rx: 2, 'class': 'ca-in' }, ca);
      tx(ca, 131, 38, 'The Upper Yakima', 't-title', 'middle');
      tx(ca, 131, 57, 'RESERVOIRS \u00b7 RIVER FLOWS', 't-sub', 'middle');
      s('path', { d: 'M40 66 H222', 'class': 'ca-rule' }, ca);
      var sumT = tx(ca, 131, 84, 'reading the gauges\u2026', 't-sum', 'middle');
      var updT = tx(ca, 131, 101, 'live from Reclamation Hydromet & USGS', 't-small', 'middle');
      box.appendChild(svg);
      // ---- live data ----
      var cardsBox = $('resCards'), cards = {};
      if (cardsBox) RES.forEach(function (r) {
        var c = el('div', 'res'); c.appendChild(el('b', null, r.name));
        var pc = el('div', 'pct', '\u2026'); c.appendChild(pc);
        var a2 = el('small', null, 'of ' + fmtN(r.cap) + ' AF'); c.appendChild(a2);
        var o2 = el('small', null, 'outflow \u2026'); c.appendChild(o2);
        cardsBox.appendChild(c); cards[r.id] = { pct: pc, af: a2, out: o2 };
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
      function usbr(st, pc) { return fetchText('/api/usbr?pcode=' + pc + '&back=24&format=csv&station=' + st, 20000).then(lastRow); }
      var stor = {}, newest = 0;
      function summary() {
        if (RES.some(function (r) { return stor[r.id] == null; })) return;
        var tot = 0, cap = 0; RES.forEach(function (r) { tot += stor[r.id]; cap += r.cap; });
        sumT.textContent = 'Reservoirs ' + Math.round(tot / cap * 100) + '% full \u00b7 ' + fmtN(tot) + ' af';
        if (newest) updT.textContent = 'Reclamation Hydromet & USGS \u00b7 updated ' + ago(Date.now() - newest);
      }
      RES.forEach(function (r) {
        var cu = cups[r.id], cd = cards[r.id];
        usbr(r.id, 'AF').then(function (p) {
          stor[r.id] = p.v; newest = Math.max(newest, p.t);
          var fr = Math.max(0, Math.min(1, p.v / r.cap)), hgt = (cu.bot - cu.top) * fr;
          cu.water.setAttribute('y', (cu.bot - hgt).toFixed(1)); cu.water.setAttribute('height', hgt.toFixed(1));
          cu.pct.textContent = Math.round(fr * 100) + '% full';
          cu.af.textContent = fmtN(p.v) + ' af';
          if (cd) { cd.pct.textContent = Math.round(fr * 100) + '% full'; cd.af.textContent = fmtN(p.v) + ' of ' + fmtN(r.cap) + ' AF'; }
          summary();
        }).catch(function () { cu.pct.textContent = '\u2014'; if (cd) cd.pct.textContent = '\u2014'; });
        usbr(r.id, 'Q').then(function (p) {
          cu.out.textContent = 'out ' + fmtN(p.v) + ' cfs';
          if (cd) cd.out.textContent = 'outflow ' + fmtN(p.v) + ' cfs';
        }).catch(function () { if (cd) cd.out.textContent = 'outflow \u2014'; });
      });
      // Ellensburg water temp: Hydromet ELNW instant WF (degF, ~15 min), daily mean WI as fallback
      if (elnTemp) usbr('ELNW', 'WF').then(function (p) {
        elnTemp.textContent = 'water ' + p.v.toFixed(1) + '\u00b0F';
      }).catch(function () {
        return fetchText('/api/usbr?pcode=WI&station=ELNW', 20000).then(function (txt) {
          var rows = txt.replace(/<[^>]*>/g, '').split(/\r?\n/).map(function (l) { return l.split(','); })
            .filter(function (r) { return r.length >= 2 && /^\d{4}-\d\d-\d\d/.test(r[0].trim()) && isFinite(parseFloat(r[1])); });
          if (!rows.length) throw new Error('no data');
          var r = rows[rows.length - 1], d = r[0].trim().split('-');
          elnTemp.textContent = 'water ' + Math.round(parseFloat(r[1])) + '\u00b0F \u00b7 ' + (+d[1]) + '/' + (+d[2]);
        });
      }).catch(function () { elnTemp.textContent = ''; });
      GA.forEach(function (g) {
        var job = g.usgs
          ? fetchT(OGC + g.usgs, 8000).then(function (d) { var f = d.features && d.features[0]; if (!f) throw new Error('none'); return { v: parseFloat(f.properties.value) }; })
          : usbr(g.id, 'Q');
        job.then(function (x) { vals[g.id].textContent = isFinite(x.v) ? fmtN(x.v) + ' cfs' : '\u2014'; })
          .catch(function () { vals[g.id].textContent = '\u2014'; });
      });
    }).catch(function () { box.appendChild(el('p', 'empty', 'Map is taking a breather. Try again in a bit.')); });
  }

  /* ---------- current conditions (written daily by the 9:30 job into data/conditions.json) ---------- */
  function loadConditions() {
    var body = $('condBody'); if (!body) return;
    fetch('data/conditions.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (c) {
      body.innerHTML = '';
      (c.paragraphs || []).forEach(function (p) { body.appendChild(el('p', null, p)); });
      var when = Date.parse(c.updated);
      $('condDate').textContent = (c.dateline || '') + (isFinite(when) ? ' \u00b7 written ' + ago(Date.now() - when) : '');
      $('condSrc').textContent = c.sources ? 'From the ' + c.sources : '';
    }).catch(function () { body.innerHTML = ''; body.appendChild(el('p', 'note', 'The morning report hasn\u2019t come down the trail yet.')); });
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

  // River temperature: Hydromet ELNW (Yakima at Ellensburg) instant water temp, last 24h, SVG line chart
  function loadRiverTemp() {
    var box = $('tempChart');
    if (!box) return;
    fetchText('/api/usbr?pcode=WF&back=24&format=csv&station=ELNW', 20000).then(function (txt) {
      var pts = txt.replace(/<[^>]*>/g, '').split(/\r?\n/).map(function (l) { return l.split(','); })
        .filter(function (r) { return r.length >= 2 && /^\d{4}-/.test(r[0].trim()); })
        .map(function (r) { return { t: pacificMs(r[0].trim()), v: parseFloat(r[1]) }; })
        .filter(function (p) { return isFinite(p.t) && isFinite(p.v) && p.v > 25 && p.v < 90; });
      if (pts.length < 2) throw new Error('no data');
      var last = pts[pts.length - 1], first = pts[0];
      if (Date.now() - last.t > STALE_MS) throw new Error('stale');
      var vals = pts.map(function (p) { return p.v; });
      var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
      var lo = Math.floor(mn - 0.3), hi = Math.ceil(mx + 0.3);
      if (hi - lo < 2) { hi = lo + 2; }
      var W = 600, H = 170, L = 38, R = 10, T = 10, B = 24;
      var t0 = first.t, t1 = last.t;
      function X(t) { return L + (t - t0) / (t1 - t0) * (W - L - R); }
      function Y(v) { return T + (hi - v) / (hi - lo) * (H - T - B); }
      var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.v).toFixed(1); }).join(' ');
      var area = d + ' L' + X(t1).toFixed(1) + ' ' + (H - B) + ' L' + X(t0).toFixed(1) + ' ' + (H - B) + ' Z';
      var mid = (lo + hi) / 2, grid = '';
      [hi, mid, lo].forEach(function (v) {
        grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" class="gl"/>' +
          '<text x="' + (L - 6) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + (Math.round(v * 10) / 10) + '°</text>';
      });
      function hm(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
      var xl = '<text x="' + L + '" y="' + (H - 6) + '" class="ax">' + hm(t0) + '</text>' +
        '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + hm((t0 + t1) / 2) + '</text>' +
        '<text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end" class="ax">' + hm(t1) + '</text>';
      var dv = last.v - first.v;
      var chg = Math.abs(dv) < 0.1 ? 'steady vs 24h ago' : (dv > 0 ? '▲ ' : '▼ ') + Math.abs(dv).toFixed(1) + '° vs 24h ago';
      box.innerHTML =
        '<div class="tnow"><span class="tval">' + last.v.toFixed(1) + '<span class="unit">°F</span></span>' +
        '<span class="tmeta">as of ' + hm(t1) + ' · ' + chg + ' · 24h range ' + mn.toFixed(1) + '–' + mx.toFixed(1) + '°F</span></div>' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Water temperature at Ellensburg, last 24 hours">' + grid +
        '<path d="' + area + '" class="ta"/><path d="' + d + '" class="tl"/>' +
        '<circle cx="' + X(t1).toFixed(1) + '" cy="' + Y(last.v).toFixed(1) + '" r="4" class="td"/>' + xl + '</svg>' +
        '<p class="tsrc">Source: Bureau of Reclamation Hydromet, station ELNW</p>';
    }).catch(function () { box.innerHTML = '<p class="empty">Water temperature unavailable right now.</p>'; });
  }

  $('eddyClose').addEventListener('click', closeEddy);
  $('lightbox').addEventListener('click', closeLB);

  try { initMap(); } catch (e) {}
  loadFlows();
  loadRiverTemp();
  loadBasin();
  loadConditions();
  loadWx();
  loadGallery();
})();
