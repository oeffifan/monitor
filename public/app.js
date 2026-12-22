/* Abfahrtsmonitor – Frontend (ohne Build-Schritt, ohne Abhängigkeiten). */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'abfahrtsmonitor.config.v1';
  // Vorschau in der Einrichtung: Monitor läuft in einem iframe, Konfiguration kommt per postMessage
  const PREVIEW = new URLSearchParams(location.search).has('preview');
  const POLL_MS = 20_000;
  const TRAFFIC_MS = 60_000;
  const ALERT_ROTATE_MS = 12_000;
  const STALE_MS = 75_000;
  const VERY_STALE_MS = 10 * 60_000;

  const DEFAULTS = { t: '', s: [], c: 3, o: 'line', th: 'dark', sc: 1, a: true, l: true, col: false, m: true, lg: '', b: true, h: null, go: true, um: true, wx: 0, sv: false, ln: 'de', w: true, xl: false, ok: true, mx: 0 };

  /* =========================================================== utilities */

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  // Die API liefert Richtungen teils in GROSSBUCHSTABEN – schöner darstellen.
  function prettyTowards(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s || s !== s.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(s)) return s;
    const keepUpper = /^(U\d|S\d+|WLB|AKH|SMZ|ORF|UNO|VIC|ÖBB|II|III|IV)$/;
    return s.toLowerCase().replace(/[\p{L}\d]+/gu, (w) => {
      const up = w.toUpperCase();
      if (keepUpper.test(up)) return up;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).replace(/\bStr\b/g, 'Str').replace(/\bU\b/g, 'U');
  }

  function parseTime(s) {
    if (!s) return NaN;
    // "2026-12-10T18:03:00.000+0100" -> ISO-konform machen
    return Date.parse(String(s).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  }

  const fmtClock = new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
  const fmtDates = {
    de: new Intl.DateTimeFormat('de-AT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Vienna' }),
    en: new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Vienna' }),
  };

  // Schriften für die Corporate Identity. „brand“ lädt public/brand/font.woff2 (eigene Firmenschrift).
  const FONTS = {
    '': '',
    system: "system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    arial: "Arial, 'Helvetica Neue', Helvetica, sans-serif",
    verdana: 'Verdana, Geneva, sans-serif',
    georgia: "Georgia, 'Times New Roman', serif",
    brand: "'BrandFont', 'InterVar', 'Segoe UI', Roboto, Arial, sans-serif",
  };

  /* ---- Texte am Monitor (Deutsch / Englisch) ---- */
  const I18N = {
    de: {
      depIn: 'Abfahrt in Minuten', bikesNear: 'WienMobil Rad in der Nähe', bikesFree: 'freie Räder',
      carsNear: 'WienMobil Auto in der Nähe', carsCol: 'E-Carsharing',
      min: 'Min.', goNow: 'Jetzt losgehen', departing: 'fährt ab', inMin: (m) => `in ${m} Minuten`,
      realtime: 'Echtzeit', planned: 'Fahrplan', cooled: 'klimatisiert', missed: 'nicht mehr erreichbar', allOk: 'Alle Linien planmäßig unterwegs',
      allOkText: 'Derzeit sind keine Störungen für diese Haltestellen gemeldet.', lift: 'Aufzug',
      noDeps: 'Derzeit keine Abfahrten', loading: 'Lade Echtzeitdaten …', offline: 'Keine Verbindung · Stand',
      planMode: 'Keine Echtzeitdaten · Fahrplan', connecting: 'Verbinde mit Echtzeitdaten …', here: 'Sie sind hier', jam: 'Stau', platform: 'Bahnsteig',
      rainIn: (m) => `Regen in ${m} Min.`, snowIn: (m) => `Schnee in ${m} Min.`, rain: 'Regen', snow: 'Schnee',
      rainEnds: (m) => `Regen endet in ${m} Min.`, snowEnds: (m) => `Schnee endet in ${m} Min.`, dry: 'trocken',
    },
    en: {
      depIn: 'Departures in minutes', bikesNear: 'WienMobil bikes nearby', bikesFree: 'bikes available',
      carsNear: 'WienMobil car sharing nearby', carsCol: 'electric car sharing',
      min: 'min', goNow: 'Leave now', departing: 'departing', inMin: (m) => `in ${m} minutes`,
      realtime: 'live', planned: 'scheduled', cooled: 'air-conditioned', missed: 'no longer reachable', allOk: 'All lines running normally',
      allOkText: 'No disruptions reported for these stops.', lift: 'Elevator',
      noDeps: 'No departures at the moment', loading: 'Loading live data …', offline: 'Offline · last update',
      planMode: 'No live data · timetable', connecting: 'Connecting to live data …', here: 'You are here', jam: 'Traffic jam', platform: 'Platform',
      rainIn: (m) => `Rain in ${m} min`, snowIn: (m) => `Snow in ${m} min`, rain: 'Rain', snow: 'Snow',
      rainEnds: (m) => `Rain ends in ${m} min`, snowEnds: (m) => `Snow ends in ${m} min`, dry: 'dry',
    },
  };
  let lang = 'de';
  const T = (k, ...a) => { const v = (I18N[lang] || I18N.de)[k]; return typeof v === 'function' ? v(...a) : v; };

  /* ============================================================== config */

  function normalizeConfig(c) {
    c = Object.assign({}, DEFAULTS, c || {});
    c.s = (Array.isArray(c.s) ? c.s : []).filter((s) => s && /^\d+$/.test(String(s.d))).slice(0, 8)
      .map((s) => ({ d: String(s.d), n: String(s.n || s.d).slice(0, 60), x: Array.isArray(s.x) ? s.x.map(String).slice(0, 80) : [] }));
    c.c = Math.min(3, Math.max(1, Number(c.c) || 3));
    c.sc = Math.min(1.5, Math.max(0.6, Number(c.sc) || 1));
    c.t = String(c.t || '').slice(0, 40);
    c.lg = /^(https:\/\/|brand\/)[^\s"'<>()]{1,300}$/.test(String(c.lg || '')) ? String(c.lg) : '';
    // Corporate Identity: Akzentfarbe, Kopfzeilenfarbe, Schrift
    c.ac = /^#[0-9a-f]{6}$/i.test(String(c.ac || '')) ? String(c.ac).toLowerCase() : '';
    c.tb = /^#[0-9a-f]{6}$/i.test(String(c.tb || '')) ? String(c.tb).toLowerCase() : '';
    c.fn = Object.prototype.hasOwnProperty.call(FONTS, c.fn) ? c.fn : '';
    c.o = c.o === 'time' ? 'time' : 'line';
    c.th = ['dark', 'light', 'auto', 'contrast'].includes(c.th) ? c.th : 'dark';
    c.h = Array.isArray(c.h) && c.h.length === 2 && c.h.every((v) => Number.isFinite(Number(v)))
      ? [Math.round(Number(c.h[0]) * 1e5) / 1e5, Math.round(Number(c.h[1]) * 1e5) / 1e5] : null;
    c.go = c.go !== false;
    c.um = c.um !== false;
    c.wx = [0, 2, 5, 10].includes(Number(c.wx)) ? Number(c.wx) : 0;
    c.sv = !!c.sv;
    c.xl = !!c.xl;
    c.ok = c.ok !== false;
    // Abfahrten nur bis X Minuten in der Zukunft anzeigen (0 = alle)
    c.mx = [0, 10, 15, 20, 30, 45, 60, 90, 120].includes(Number(c.mx)) ? Number(c.mx) : 0;
    c.ln = ['de', 'en', 'both'].includes(c.ln) ? c.ln : 'de';
    c.w = c.w !== false;
    c.a = c.a !== false; c.l = c.l !== false; c.col = !!c.col; c.m = c.m !== false; c.b = c.b !== false;
    c.ca = !!c.ca;
    return c;
  }

  function loadConfig() {
    if (PREVIEW) return null;
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('config');
    // Wurde dieser Link schon einmal übernommen und danach am Gerät geändert,
    // gewinnen die gespeicherten Einstellungen (z. B. Kiosk-Neustart mit altem Link).
    if (fromUrl && fromUrl === localStorage.getItem(STORE_KEY + '.url') && localStorage.getItem(STORE_KEY)) {
      try { return normalizeConfig(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { /* weiter */ }
    }
    if (fromUrl) {
      try {
        const c = normalizeConfig(JSON.parse(b64urlDecode(fromUrl)));
        localStorage.setItem(STORE_KEY, JSON.stringify(c));
        localStorage.setItem(STORE_KEY + '.url', fromUrl);
        return c;
      } catch (e) { console.warn('Ungültige Konfiguration in URL', e); }
    }
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return normalizeConfig(JSON.parse(raw));
    } catch (e) { /* ignorieren */ }
    return null;
  }

  function configUrl(c) {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('config', b64urlEncode(JSON.stringify(c)));
    const sp = new URLSearchParams(location.search);
    if (sp.has('summer')) u.searchParams.set('summer', sp.get('summer'));
    return u.toString();
  }

  function saveConfig(c) {
    localStorage.setItem(STORE_KEY, JSON.stringify(c));
    history.replaceState(null, '', configUrl(c));
  }

  let config = loadConfig();

  /* ================================================================ data */

  const state = {
    monitor: null,          // letzte Antwort von /api/monitor
    traffic: null,          // letzte Antwort von /api/traffic
    clockOffset: 0,         // serverTime - lokale Zeit
    lastOk: 0,
    lastError: null,
    errorCount: 0,
    demo: false,
    alertIdx: 0,
    layoutSig: '',
    rowLimit: Infinity,     // Zeilen pro Seite, wenn bei Mindestschriftgröße geblättert wird
    boardLimit: Infinity,   // Haltestellen pro Seite
    page: 0,
    bikes: {},              // diva -> [Radstationen]
    cars: {},               // diva -> [WienMobil-Auto-Standorte]
  };

  async function getJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      return body;
    } finally { clearTimeout(timer); }
  }

  const now = () => Date.now() + state.clockOffset;

  // Wandelt die API-Antwort in Zeilen pro Haltestelle um.
  function buildBoards(cfg, json) {
    const fetchedAt = state.lastOk || Date.now();
    const monitors = (json && json.data && json.data.monitors) || [];
    const t = now();
    return cfg.s.map((st) => {
      const rows = new Map();
      const rbls = new Set();
      const coords = [];
      let title = st.n;
      for (const m of monitors) {
        const p = (m.locationStop && m.locationStop.properties) || {};
        if (String(p.name) !== st.d) continue;
        if (p.title) title = p.title;
        if (p.attributes && p.attributes.rbl) rbls.add(Number(p.attributes.rbl));
        const g = (m.locationStop || {}).geometry;
        if (g && Array.isArray(g.coordinates) && Number.isFinite(g.coordinates[0]) && Number.isFinite(g.coordinates[1])) {
          coords.push([g.coordinates[1], g.coordinates[0]]); // GeoJSON: [lon, lat]
        }
        for (const line of m.lines || []) {
          const deps = (line.departures && line.departures.departure) || [];
          for (const dep of deps) {
            const v = dep.vehicle || {};
            const name = v.name || line.name;
            const towards = prettyTowards(v.towards || line.towards);
            const key = `${name}|${towards}`;
            // Ausblenden nach Linie + Richtung (H/R), damit auch Kurzführungen mit
            // anderem Zieltext erfasst werden; alte Einträge "Linie|Ziel" gelten weiter.
            const dirKey = `${line.name}>${line.richtungsId || line.direction || ''}`;
            if (st.x.includes(key) || st.x.includes(dirKey)) continue;
            const dt = dep.departureTime || {};
            const planned = parseTime(dt.timePlanned);
            const real = parseTime(dt.timeReal);
            let time = Number.isFinite(real) ? real : planned;
            if (!Number.isFinite(time) && Number.isFinite(dt.countdown)) time = fetchedAt + dt.countdown * 60_000;
            if (!Number.isFinite(time) || time - t < -30_000) continue;
            let row = rows.get(key);
            if (!row) {
              row = {
                key, dirKey, name, towards,
                type: v.type || line.type,
                platform: line.platform || '',
                barrierFree: false,
                realtime: false,
                jam: false,
                deps: [],
              };
              rows.set(key, row);
            }
            const bf = v.barrierFree != null ? v.barrierFree : line.barrierFree;
            const rt = (v.realtimeSupported != null ? v.realtimeSupported : line.realtimeSupported) && Number.isFinite(real);
            row.jam = row.jam || !!(v.trafficjam || line.trafficjam);
            row.deps.push({
              time,
              barrierFree: !!bf,
              cooling: !!(v.cooling != null ? v.cooling : line.cooling),
              realtime: !!rt,
              delay: Number.isFinite(real) && Number.isFinite(planned) ? Math.round((real - planned) / 60_000) : 0,
            });
          }
        }
      }
      // Zeitfenster: Zeilen ausblenden, deren nächste Abfahrt später als X Minuten ist
      // (wie angezeigt gerundet). Folgeabfahrten einer sichtbaren Zeile bleiben stehen.
      const inWindow = (r) => !cfg.mx || r.deps.some((d) => Math.floor((d.time - t) / 60_000) <= cfg.mx);
      const list = [...rows.values()].filter(inWindow);
      for (const r of list) {
        r.deps.sort((a, b) => a.time - b.time);
        r.deps = r.deps.slice(0, Math.max(cfg.c, 1) + 4); // Reserve für „nicht mehr erreichbar“
        r.barrierFree = r.deps.length > 0 && r.deps[0].barrierFree;
        r.realtime = r.deps.some((d) => d.realtime);
      }
      if (cfg.o === 'time') list.sort((a, b) => (a.deps[0] ? a.deps[0].time : Infinity) - (b.deps[0] ? b.deps[0].time : Infinity));
      else list.sort((a, b) => Lines.compare(a, b) || a.towards.localeCompare(b.towards, 'de'));
      const pos = coords.length
        ? [coords.reduce((a, c) => a + c[0], 0) / coords.length, coords.reduce((a, c) => a + c[1], 0) / coords.length]
        : null;
      return { diva: st.d, title, rows: list, rbls, pos };
    });
  }

  // Störungen aus Monitor- und Störungs-Antwort zusammenführen.
  function collectAlerts(cfg, boards) {
    const infos = new Map();
    const cats = new Map();
    const add = (json) => {
      const d = (json && json.data) || {};
      const lists = [d.trafficInfos];
      for (const m of d.monitors || []) lists.push(m.trafficInfos);
      for (const c of d.trafficInfoCategories || []) cats.set(c.id, c.name);
      for (const m of d.monitors || []) for (const c of m.trafficInfoCategories || []) cats.set(c.id, c.name);
      for (const l of lists) for (const ti of l || []) if (ti && ti.name && !infos.has(ti.name)) infos.set(ti.name, ti);
    };
    if (lang === 'en') add(state.trafficEn);
    add(state.monitor);
    add(state.traffic);

    const lines = new Set();
    const rbls = new Set();
    const names = new Set();
    for (const b of boards) {
      b.rows.forEach((r) => lines.add(String(r.name).toUpperCase()));
      b.rbls.forEach((r) => rbls.add(r));
      names.add(b.title.toLowerCase());
    }
    const t = now();
    const out = [];
    for (const ti of infos.values()) {
      if (ti.status && ti.status !== 'active') continue;
      const time = ti.time || {};
      const start = parseTime(time.start);
      const end = parseTime(time.end);
      if (Number.isFinite(start) && start > t + 30 * 60_000) continue; // noch nicht aktiv
      if (Number.isFinite(end) && end < t) continue;
      const cat = cats.get(ti.refTrafficInfoCategoryId) || '';
      const isLift = /aufzug|fahrtreppe/i.test(cat) || !!ti.elevatorId;
      const related = (ti.relatedLines || []).map((l) => String(l).toUpperCase());
      const stops = (ti.relatedStops || []).map(Number);
      if (isLift) {
        if (!cfg.l) continue;
        const atr = ti.attributes || {};
        const stationMatch = atr.station && names.has(String(atr.station).toLowerCase());
        if (!stops.some((s) => rbls.has(s)) && !stationMatch) continue;
      } else {
        if (!cfg.a) continue;
        if (related.length && !related.some((l) => lines.has(l))) continue;
      }
      out.push({
        id: ti.name,
        kind: isLift ? 'lift' : 'alert',
        title: cleanTitle(ti.title, related),
        text: plain(ti.description || (ti.attributes && ti.attributes.reason) || ''),
        lines: related.filter((l) => lines.has(l) || !isLift),
        priority: Number(ti.priority) || 9,
        start: Number.isFinite(start) ? start : 0,
      });
    }
    out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'alert' ? -1 : 1) || a.priority - b.priority || b.start - a.start);
    return out;
  }

  // HTML aus der Störungsliste in reinen Text wandeln. DOMParser statt innerHTML:
  // ein Dokument aus DOMParser führt keine Skripte oder onerror-Handler aus.
  function plain(s) {
    const doc = new DOMParser().parseFromString(String(s).replace(/<br\s*\/?>/gi, ' '), 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function cleanTitle(title, lines) {
    // "U3: Verspätungen" -> "Verspätungen" (Linie wird als Badge gezeigt)
    let t = plain(title || '');
    if (lines.length) t = t.replace(new RegExp(`^(${lines.map((l) => l.replace(/[^\w]/g, '')).join('|')})\\s*[:\\-–]\\s*`, 'i'), '');
    return t || 'Hinweis';
  }

  async function refreshMonitor() {
    if (!config || !config.s.length) return;
    const qs = new URLSearchParams();
    config.s.forEach((s) => qs.append('diva', s.d));
    try {
      const json = await getJson(`api/monitor?${qs}`);
      const st = parseTime(json && json.message && json.message.serverTime);
      if (Number.isFinite(st)) state.clockOffset = Math.abs(st - Date.now()) < 6 * 3600_000 ? st - Date.now() : 0;
      state.monitor = json;
      state.lastOk = Date.now();
      state.errorCount = 0;
      state.lastError = null;
    } catch (e) {
      state.errorCount++;
      state.lastError = e.message;
      console.warn('Monitor-Abfrage fehlgeschlagen:', e.message);
      // Server nicht erreichbar: nach kurzer Zeit auf den im Browser gespeicherten Fahrplan wechseln
      const local = Date.now() - state.lastOk > STALE_MS || !state.monitor ? localPlanMonitor() : null;
      if (local) state.monitor = local;
    }
    render();
    const delay = state.errorCount ? Math.min(60_000, POLL_MS * (1 + state.errorCount * 0.5)) : POLL_MS;
    clearTimeout(refreshMonitor.timer);
    refreshMonitor.timer = setTimeout(refreshMonitor, delay);
  }

  /* ---- Fahrplan im Browser speichern (falls der Server selbst ausfällt) ---- */
  const PLAN_KEY = STORE_KEY + '.plan';
  const PLAN_MS = 3 * 3600_000;
  const planDivas = () => config.s.map((s) => s.d).join(',');

  async function refreshPlan() {
    clearTimeout(refreshPlan.timer);
    if (PREVIEW || !config || !config.s.length) return;
    let wait = PLAN_MS;
    try {
      const qs = new URLSearchParams();
      config.s.forEach((s) => qs.append('diva', s.d));
      const data = await getJson(`api/plan?${qs}`);
      if (data && Array.isArray(data.stations) && Number.isFinite(data.base)) {
        localStorage.setItem(PLAN_KEY, JSON.stringify({ divas: planDivas(), data }));
      }
    } catch (e) {
      wait = 15 * 60_000; // Server lädt den Fahrplan evtl. gerade erst
      console.warn('Fahrplan nicht geladen:', e.message);
    }
    refreshPlan.timer = setTimeout(refreshPlan, wait);
  }

  // Gespeicherten Fahrplan in das Format der Echtzeit-Antwort umwandeln
  function localPlanMonitor() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null'); } catch (e) { stored = null; }
    if (!stored || stored.divas !== planDivas() || !stored.data) return null;
    const { base, until, stations } = stored.data;
    const t = now();
    if (!(until * 1000 > t)) return null;
    const monitors = (stations || []).map((st) => ({
      locationStop: {
        type: 'Feature',
        geometry: Array.isArray(st.coords) ? { type: 'Point', coordinates: st.coords } : null,
        properties: { name: String(st.diva), title: st.title || '' },
      },
      lines: (st.lines || []).map((l) => {
        const upcoming = (l.t || []).map((x) => (base + x) * 1000).filter((ms) => ms >= t - 30_000).slice(0, 6);
        return {
          name: l.name, towards: l.towards, direction: l.direction, richtungsId: l.richtungsId,
          barrierFree: !!l.barrierFree, type: l.type, realtimeSupported: false,
          departures: { departure: upcoming.map((ms) => ({ departureTime: { timePlanned: new Date(ms).toISOString() } })) },
        };
      }).filter((l) => l.departures.departure.length),
    }));
    return { data: { monitors }, message: { planned: true, local: true } };
  }

  async function refreshTraffic() {
    clearTimeout(refreshTraffic.timer);
    refreshTraffic.timer = setTimeout(refreshTraffic, TRAFFIC_MS);
    if (!config || !config.a || !state.monitor) return;
    const lines = new Set();
    buildBoards(config, state.monitor).forEach((b) => b.rows.forEach((r) => lines.add(r.name)));
    if (!lines.size) return;
    const qs = new URLSearchParams();
    lines.forEach((l) => qs.append('line', l));
    try {
      state.traffic = await getJson(`api/traffic?${qs}`);
      if (config.ln !== 'de') state.trafficEn = await getJson(`api/traffic?${qs}&lang=en`).catch(() => state.trafficEn);
      render();
    } catch (e) { console.warn('Störungsabfrage fehlgeschlagen:', e.message); }
  }

  const BIKES_MS = 60_000;
  async function refreshBikes() {
    clearTimeout(refreshBikes.timer);
    refreshBikes.timer = setTimeout(refreshBikes, BIKES_MS);
    if (!config || !showBikes() || !state.monitor) return;
    const boards = buildBoards(config, state.monitor).filter((b) => b.pos);
    await Promise.all(boards.map(async (b) => {
      try {
        const json = await getJson(`api/bikes?lat=${b.pos[0].toFixed(6)}&lon=${b.pos[1].toFixed(6)}&r=450&n=2`);
        state.bikes[b.diva] = json.stations || [];
      } catch (e) { console.warn('Rad-Abfrage fehlgeschlagen:', e.message); }
    }));
    render();
  }

  // WienMobil Auto: nur Standorte (keine Echtzeit-Verfügbarkeit), selten neu laden
  const CARS_MS = 6 * 3600_000;
  async function refreshCars() {
    clearTimeout(refreshCars.timer);
    refreshCars.timer = setTimeout(refreshCars, CARS_MS);
    if (!config || !showCars() || !state.monitor) return;
    const boards = buildBoards(config, state.monitor).filter((b) => b.pos);
    await Promise.all(boards.map(async (b) => {
      try {
        const json = await getJson(`api/cars?lat=${b.pos[0].toFixed(6)}&lon=${b.pos[1].toFixed(6)}&r=600&n=1`);
        state.cars[b.diva] = json.stations || [];
      } catch (e) { console.warn('Carsharing-Abfrage fehlgeschlagen:', e.message); }
    }));
    render();
  }

  /* ---- Wetter (GeoSphere Austria) ---- */
  const WEATHER_MS = 10 * 60_000;
  function weatherPos() {
    if (config.h) return config.h;
    const b = state.monitor && buildBoards(config, state.monitor).find((x) => x.pos);
    return b ? b.pos : null;
  }
  async function refreshWeather() {
    clearTimeout(refreshWeather.timer);
    refreshWeather.timer = setTimeout(refreshWeather, WEATHER_MS);
    if (!config || !config.w) { state.weather = null; return; }
    const pos = weatherPos();
    if (!pos) return;
    try {
      state.weather = await getJson(`api/weather?lat=${pos[0].toFixed(4)}&lon=${pos[1].toFixed(4)}`);
      render();
    } catch (e) { console.warn('Wetter nicht verfügbar:', e.message); }
  }
  function renderWeather() {
    const el = $('weather');
    $('weather-credit').hidden = !config.w;
    const w = config.w && state.weather;
    if (!w || w.temp == null) { el.hidden = true; return; }
    el.hidden = false;
    const ic = w.raining ? (w.snow ? 'snow' : 'rain')
      : w.cloud == null ? 'cloud' : w.cloud < 30 ? (isNight() ? 'moon' : 'sun') : w.cloud < 75 ? 'partly' : 'cloud';
    let hint = '';
    if (w.raining) hint = w.endsIn ? T(w.snow ? 'snowEnds' : 'rainEnds', w.endsIn) : T(w.snow ? 'snow' : 'rain');
    else if (w.startsIn) hint = T(w.snow ? 'snowIn' : 'rainIn', w.startsIn);
    el.className = `weather${hint ? ' warn' : ''}`;
    el.innerHTML = `${icon('w-' + ic)}<span class="weather-temp">${w.temp}°</span>${hint ? `<span class="weather-hint">${esc(hint)}</span>` : ''}`;
  }
  function isNight() {
    const h = Number(new Intl.DateTimeFormat('de-AT', { hour: 'numeric', hour12: false, timeZone: 'Europe/Vienna' }).format(new Date()));
    return h < 7 || h >= 17;
  }

  /* ============================================================== render */

  // Kontrastverhältnis zweier Hex-Farben nach WCAG
  function contrast(a, b) {
    const L = (hex) => {
      let h = String(hex).replace('#', '');
      if (h.length === 3) h = h.replace(/./g, '$&$&');
      if (!/^[0-9a-f]{6}$/i.test(h)) return null;
      const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const x = L(a), y = L(b);
    if (x == null || y == null) return 21;
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function badge(name, type, extra = '') {
    const s = Lines.style(name, type);
    const len = String(name).length;
    const low = contrast(s.bg, s.fg) < 3 ? 'low-contrast' : '';
    return `<span class="badge k-${s.kind} ${len > 3 ? 'long' : ''} ${low} ${extra}" style="--lc:${s.bg};--fg:${s.fg}">${esc(name)}</span>`;
  }

  // Klimatisierte Fahrzeuge nur im Sommer hervorheben (Juni–September).
  // Zum Testen erzwingbar mit ?summer=1 bzw. abschaltbar mit ?summer=0.
  const SUMMER_OVERRIDE = new URLSearchParams(location.search).get('summer');
  function isSummer() {
    if (SUMMER_OVERRIDE === '1') return true;
    if (SUMMER_OVERRIDE === '0') return false;
    const m = Number(new Intl.DateTimeFormat('de-AT', { month: 'numeric', timeZone: 'Europe/Vienna' }).format(new Date(now())));
    return m >= 6 && m <= 9;
  }

  function minutesFor(dep, t) {
    return Math.max(0, Math.floor((dep.time - t) / 60_000));
  }

  function depCell(dep, t, primary, go) {
    if (!dep) return `<span class="dep ${primary ? 'first' : 'next'} empty"></span>`;
    const m = minutesFor(dep, t);
    const cls = [primary ? 'first' : 'next'];
    if (go) cls.push('go');
    if (dep.missed) cls.push('missed');
    if (m === 0) cls.push('now');
    if (dep.realtime) cls.push('rt');
    // Abfahrt jetzt: Stern wie auf den U-Bahn-Anzeigen der Wiener Linien, modern gezeichnet
    const value = m === 0 ? '<svg class="now-star" aria-hidden="true"><use href="#i-star"/></svg>' : `<span aria-hidden="true">${m}</span>`;
    // Grüne Wellen = Echtzeit (wie in der WienMobil-App), ohne Wellen = Fahrplanzeit
    const live = dep.realtime ? '<svg class="rt-waves" aria-hidden="true"><use href="#i-rt"/></svg>' : '';
    const cooled = dep.cooling && isSummer();
    const cool = cooled ? '<svg class="cool" aria-hidden="true"><use href="#i-ice"/></svg>' : '';
    // Vorlesetext für Screenreader, damit nichts nur über Farbe oder Symbol erkennbar ist
    const sr = [m === 0 ? T('departing') : T('inMin', m), dep.realtime ? T('realtime') : T('planned'),
      cooled ? T('cooled') : '', dep.missed ? T('missed') : ''].filter(Boolean).join(', ');
    return `<span class="dep ${cls.join(' ')}">${cool}${value}${live}<span class="sr-only">${sr}</span></span>`;
  }

  function renderBoards(boards, alertLines) {
    const t = now();
    const stale = state.lastOk && Date.now() - state.lastOk > VERY_STALE_MS;
    const cnt = config.sv ? 1 : config.c;
    // Blättern über Haltestellen (bei Mindestschriftgröße)
    const bLimit = state.boardLimit;
    const bPages = Number.isFinite(bLimit) ? Math.max(1, Math.ceil(boards.length / bLimit)) : 1;
    const bPg = state.page % bPages;
    const rowPage = Math.floor(state.page / bPages);
    if (bPages > 1) boards = boards.slice(bPg * bLimit, bPg * bLimit + bLimit);
    const html = boards.map((b) => {
      const walk = config.go && config.h && b.pos ? walkMinutes(haversine(config.h, b.pos)) + config.wx : null;
      // Blättern: passt bei der gewünschten Schriftgröße nicht alles, seitenweise zeigen
      const limit = state.rowLimit;
      const pages = Number.isFinite(limit) ? Math.max(1, Math.ceil(b.rows.length / limit)) : 1;
      const pg = rowPage % pages;
      const shown = pages > 1 ? b.rows.slice(pg * limit, pg * limit + limit) : b.rows;
      const [pNow, pAll] = pages > 1 ? [pg + 1, pages] : [bPg + 1, bPages];
      const pageInd = pAll > 1 ? `<span class="page-ind" aria-label="Seite ${pNow} von ${pAll}">${pNow}/${pAll}</span>` : '';
      const rows = shown.length ? shown.map((r) => {
        const warn = alertLines.has(String(r.name).toUpperCase());
        // „Jetzt losgehen“: nur noch erreichbare Abfahrten zeigen, knappe hervorheben
        let list = r.deps;
        let goNow = false;
        let goIdx = -1;
        if (walk != null) {
          // nicht mehr erreichbare Abfahrten: ausgegraut zeigen (Option) oder weglassen
          list = list.map((d) => ({ ...d, missed: minutesFor(d, t) < walk }));
          if (!config.um) list = list.filter((d) => !d.missed);
          goIdx = list.findIndex((d) => !d.missed);
          goNow = goIdx >= 0 && minutesFor(list[goIdx], t) - walk <= 1;
        }
        const meta = [
          !config.sv && r.platform && Lines.kind(r.name, r.type) === 'metro' ? `<span class="meta plat" title="${T('platform')}">${esc(r.platform)}</span>` : '',
          r.jam && !goNow ? `<span class="meta jam">${icon('jam')}${T('jam')}</span>` : '',
        ].join('');
        const showGo = goNow && goIdx < cnt;
        // „Jetzt losgehen“ mittig unter den Zeiten
        const goTag = showGo ? `<span class="go-now">${icon('walk')}${T('goNow')}</span>` : '';
        // Die nächste erreichbare Abfahrt ist immer groß (wie sonst die erste Abfahrt)
        const big = goIdx > 0 && goIdx < cnt ? goIdx : 0;
        const deps = [];
        for (let i = 0; i < cnt; i++) deps.push(depCell(list[i], t, i === big, goNow && i === goIdx));
        return `<div class="row${warn ? ' has-warn' : ''}${walk != null ? ' go-slot' : ''}${showGo ? ' has-go' : ''}" style="--lc:${Lines.style(r.name, r.type).bg}">
            ${badge(r.name, r.type)}
            <span class="dest"><span class="dest-name">${esc(r.towards)}</span>${meta}</span>
            <span class="flags">${warn ? icon('warn', 'warn') : ''}${r.barrierFree && !config.sv ? icon('wheel', 'bf') : ''}</span>
            <span class="deps c${cnt}${big ? ` big${big}` : ''}">${deps.join('')}${goTag}</span>
          </div>`;
      }).join('') : `<div class="empty-board">${state.monitor ? T('noDeps') : T('loading')}</div>`;
      return `<article class="board${stale ? ' stale' : ''}">
          <header class="board-head">
            <h2>${esc(b.title)}</h2>${walkInfo(b)}${pageInd}
            <span class="board-cols">${icon('live', 'live')}<span>${T('depIn')}</span></span>
          </header>
          <div class="rows">${rows}</div>
          ${renderBikes(b)}
          ${renderCars(b)}
        </article>`;
    }).join('');
    $('boards').innerHTML = html;
  }

  // Fußweg vom Bildschirm-Standort: Luftlinie × 1,3 Umwegfaktor, 80 m pro Minute
  const walkMinutes = (air) => Math.max(1, Math.round((air * 1.3) / 80));
  function walkText(m) {
    return `${icon('walk')}${fmtDist(m * 1.3)} · ${walkMinutes(m)} ${T('min')}`;
  }
  function walkInfo(b) {
    if (!config.h || !b.pos) return '';
    return `<span class="walk">${walkText(haversine(config.h, b.pos))}</span>`;
  }

  function haversine(a, b) {
    const R = 6371e3, rad = Math.PI / 180;
    const x = Math.sin((b[0] - a[0]) * rad / 2) ** 2 +
      Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function fmtDist(m) {
    return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  }

  function renderBikes(b) {
    const list = showBikes() ? state.bikes[b.diva] : null;
    $('bike-credit').hidden = !showBikes();
    if (!list || !list.length) return '';
    return `<div class="bikes">
        <div class="bikes-head">${icon('bike')}<span>${T('bikesNear')}</span><span class="bikes-cols">${T('bikesFree')}</span></div>
        ${list.map((s) => `<div class="row bike-row${!s.renting || !s.bikes ? ' empty' : ''}">
            <span class="badge k-bike">${icon('bike')}</span>
            <span class="dest"><span class="dest-name">${esc(s.name)}</span><span class="walk sm">${walkText(config.h ? haversine(config.h, [s.lat, s.lon]) : s.distance)}</span></span>
            <span class="flags">${s.ebikes ? `<span class="ebikes" title="E-Bikes">${icon('bolt')}${s.ebikes}</span>` : ''}</span>
            <span class="bike-count c${config.sv ? 1 : config.c}">${s.renting ? s.bikes : '–'}</span>
          </div>`).join('')}
      </div>`;
  }

  function renderCars(b) {
    const list = showCars() ? state.cars[b.diva] : null;
    $('car-credit').hidden = !showCars();
    if (!list || !list.length) return '';
    return `<div class="bikes cars">
        <div class="bikes-head">${icon('car')}<span>${T('carsNear')}</span><span class="bikes-cols">${T('carsCol')}</span></div>
        ${list.map((s) => `<div class="row bike-row car-row">
            <span class="badge k-bike k-car">${icon('car')}</span>
            <span class="dest"><span class="dest-name">${esc(s.name)}</span><span class="walk sm">${walkText(config.h ? haversine(config.h, [s.lat, s.lon]) : s.distance)}${s.address ? ` · ${esc(s.address)}` : ''}</span></span>
          </div>`).join('')}
      </div>`;
  }

  function renderAlerts(alerts) {
    const box = $('alerts');
    if (!alerts.length) {
      // „planmäßig“ nur zeigen, wenn die Störungsliste wirklich geladen ist (nicht im Fahrplan-Modus)
      const planned = !!(state.monitor && state.monitor.message && state.monitor.message.planned);
      if (config.a && config.ok && state.traffic && !planned) {
        box.hidden = false;
        box.className = 'alerts ok';
        $('alert-icon').innerHTML = icon('check');
        $('alert-lines').innerHTML = '';
        $('alert-title').textContent = T('allOk');
        $('alert-text').textContent = T('allOkText');
        $('alert-pager').innerHTML = '';
      } else box.hidden = true;
      return;
    }
    state.alertIdx %= alerts.length;
    const a = alerts[state.alertIdx];
    box.hidden = false;
    box.className = `alerts ${a.kind}`;
    $('alert-icon').innerHTML = icon(a.kind === 'lift' ? 'lift' : 'warn');
    $('alert-lines').innerHTML = a.lines.slice(0, 6).map((l) => badge(l, null, 'sm')).join('');
    $('alert-title').textContent = a.kind === 'lift' ? `${T('lift')} · ${a.title}` : a.title;
    $('alert-text').textContent = a.text;
    $('alert-pager').innerHTML = alerts.length > 1
      ? `<span class="pager-count">${state.alertIdx + 1}/${alerts.length}</span>` +
        alerts.map((_, i) => `<i class="${i === state.alertIdx ? 'on' : ''}"></i>`).join('')
      : '';
  }

  function renderStatus() {
    const el = $('status');
    const age = state.lastOk ? Date.now() - state.lastOk : Infinity;
    const planned = !!(state.monitor && state.monitor.message && state.monitor.message.planned);
    if (planned) {
      el.hidden = false;
      el.textContent = T('planMode');
    } else if (state.lastError && age > STALE_MS) {
      el.hidden = false;
      el.textContent = state.lastOk
        ? `${T('offline')} ${fmtClock.format(new Date(state.lastOk))}`
        : T('connecting');
    } else el.hidden = true;
  }

  function renderClock() {
    const d = new Date(now());
    $('time').textContent = fmtClock.format(d);
    $('date').textContent = fmtDates[lang].format(d);
  }

  // Firmenfarben und Schrift (Corporate Identity) auf den Monitor anwenden
  function applyBrand(c) {
    const st = document.body.style;
    const set = (k, v) => (v ? st.setProperty(k, v) : st.removeProperty(k));
    const onColor = (bg) => (contrast(bg, '#ffffff') >= contrast(bg, '#000000') ? '#ffffff' : '#000000');
    const ac = c && c.ac;
    set('--red', ac);
    set('--red-deep', ac ? `color-mix(in srgb, ${ac} 80%, #000)` : '');
    set('--on-accent', ac ? onColor(ac) : '');
    // Kopfzeilenfarbe nicht im Hochkontrast-Modus (dort bleibt sie schwarz)
    const tb = c && c.tb && c.th !== 'contrast' ? c.tb : '';
    set('--topbar', tb);
    set('--topbar-text', tb ? onColor(tb) : '');
    document.body.classList.toggle('custom-topbar', !!tb);
    st.fontFamily = c && c.fn ? FONTS[c.fn] : '';
  }

  function applyTheme() {
    let th = config ? config.th : 'dark';
    if (th === 'auto') {
      const h = Number(new Intl.DateTimeFormat('de-AT', { hour: 'numeric', hour12: false, timeZone: 'Europe/Vienna' }).format(new Date()));
      th = h >= 7 && h < 18 ? 'light' : 'dark';
    }
    document.body.classList.toggle('theme-dark', th === 'dark' || th === 'contrast');
    document.body.classList.toggle('theme-contrast', th === 'contrast');
    document.body.classList.toggle('theme-light', th === 'light');
    document.querySelector('meta[name=theme-color]').setAttribute('content', th === 'light' ? '#eef0f3' : '#0d1117');
    applyBrand(config);
  }

  let lastAlerts = [];
  function render() {
    if (!config || $('monitor').hidden) return;
    applyTheme();
    renderClock();
    renderStatus();
    const boards = buildBoards(config, state.monitor);
    const alerts = collectAlerts(config, boards);
    lastAlerts = alerts;
    const alertLines = new Set();
    alerts.forEach((a) => { if (a.kind === 'alert') a.lines.forEach((l) => alertLines.add(l)); });
    renderBoards(boards, alertLines);
    renderAlerts(alerts);
    renderWeather();
    $('monitor').classList.toggle('has-map', useMap());
    $('monitor').classList.toggle('simple', config.sv);
    $('monitor').classList.toggle('xl', config.xl);
    document.documentElement.lang = lang;
    const sig = [innerWidth, innerHeight, config.sc, config.col, config.c, config.sv, config.m, config.xl, !!state.weather, boards.map((b) => `${b.rows.length}/${(showBikes() && state.bikes[b.diva] || []).length}/${(showCars() && state.cars[b.diva] || []).length}`).join(','), alerts.length ? 1 : 0, $('alerts').hidden].join('|');
    const relayout = sig !== state.layoutSig;
    if (relayout) { state.layoutSig = sig; fit(boards.length, () => renderBoards(boards, alertLines)); }
    centerGo();
    updateMap(boards, relayout);
  }

  /* „Jetzt losgehen“ genau mittig unter der Zeit, die man beim Losgehen noch erreicht. */
  function centerGo() {
    for (const tag of document.querySelectorAll('.go-now')) {
      const box = tag.parentElement;
      const dep = box.querySelector('.dep.go');
      if (!dep) continue;
      const d = dep.getBoundingClientRect();
      const bx = box.getBoundingClientRect();
      const row = box.closest('.row').getBoundingClientRect();
      let c = (d.left + d.right) / 2;
      // nicht über den rechten Rand der Tafel hinausragen
      c = Math.min(c, row.right - 4 - tag.offsetWidth / 2);
      tag.style.left = (c - bx.left) + 'px';
    }
  }

  /* Skaliert die Schrift so, dass alles ohne Scrollen auf den Bildschirm passt. */
  function fit(n, rerender = () => {}) {
    const root = document.documentElement;
    const boardsEl = $('boards');
    // Großanzeige: deutlich größere Schrift erlaubt, die Tafeln füllen den ganzen Bildschirm
    const basePx = config.xl ? Math.min(innerHeight / 11, innerWidth / 20) : Math.min(innerHeight / 20, innerWidth / 34);
    const maxPx = Math.max(10, basePx * config.sc);
    if (Number.isFinite(state.rowLimit) || Number.isFinite(state.boardLimit)) { state.rowLimit = Infinity; state.boardLimit = Infinity; rerender(); }
    // scrollWidth/clientWidth sind gerundet: schon 0,1 px zu wenig Platz ergäbe „Erdberg…“, daher exakt messen
    const range = document.createRange();
    const textFits = (d) => {
      range.selectNodeContents(d);
      return range.getBoundingClientRect().width <= d.getBoundingClientRect().width + 0.01;
    };
    const fits = () => boardsEl.scrollHeight <= boardsEl.clientHeight + 1 && boardsEl.scrollWidth <= boardsEl.clientWidth + 1 &&
      [...boardsEl.querySelectorAll('.board')].every((b) => b.scrollHeight <= b.clientHeight + 1) &&
      // Fahrtziele und Haltestellennamen immer vollständig zeigen – lieber kleinere Schrift als „Simmeri…“.
      // Nur außergewöhnlich lange Namen (über 24 Zeichen) dürfen ab 14 Zeichen Breite gekürzt werden.
      [...boardsEl.querySelectorAll('.dest-name, .board-head h2')].every((d) =>
        textFits(d) ||
        (d.textContent.length > 24 && d.clientWidth >= parseFloat(getComputedStyle(d).fontSize) * 14));
    // Großanzeige: Kopfzeile und Störungsleiste wachsen nicht mit, sonst werden sie riesig
    const chromePx = Math.min(innerHeight / 38, innerWidth / 68) * config.sc;
    const setPx = (px) => {
      root.style.fontSize = px + 'px';
      $('monitor').style.setProperty('--cz', config.xl ? String(Math.min(1, chromePx / px)) : '1');
    };
    // Endgültige Größe auf 0,1 px abgerundet; falls es dort knapp nicht passt, minimal kleiner
    const setFinalPx = (px) => {
      let t = Math.floor(px * 10);
      setPx(t / 10);
      for (let i = 0; i < 10 && t > 80 && !fits(); i++) setPx(--t / 10);
    };
    const withMap = useMap();
    const maxCols = withMap ? 2 : 4;
    const tryCols = config.col ? [Math.max(1, Math.min(n, maxCols))] : Array.from({ length: Math.min(n, maxCols) }, (_, i) => i + 1);
    // Mit Karte bleiben die Tafeln links, rechts ist Platz für die Karte
    const widthFor = (cols) => (withMap ? (cols === 1 ? '46%' : '66%') : '');
    let best = { px: 0, cols: tryCols[0] };
    for (const cols of tryCols) {
      boardsEl.style.setProperty('--cols', cols);
      boardsEl.style.width = widthFor(cols);
      let lo = 8, hi = maxPx;
      setPx(hi);
      if (fits()) { lo = hi; } else {
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          setPx(mid);
          if (fits()) lo = mid; else hi = mid;
        }
      }
      // Leichter Bonus für weniger Spalten (ruhigeres Bild) bei fast gleicher Größe
      if (lo > best.px * 1.06) best = { px: lo, cols };
    }
    // „Groß“/„Sehr groß“: mindestens 30 % bzw. 60 % größer als ohne Blättern möglich.
    // Passt dann nicht mehr alles auf den Bildschirm, wird seitenweise geblättert.
    const minPx = config.sc > 1 ? Math.min(maxPx, best.px * (1 + (config.sc - 1) * 2)) : 0;
    if (minPx && best.px < minPx - 0.5) {
      // Haltestellen und Zeilen pro Seite suchen, die bei Mindestgröße passen:
      // möglichst viele Zeilen gleichzeitig, bei Gleichstand mehr Haltestellen
      const maxRows = Math.max(1, ...[...boardsEl.querySelectorAll('.board')].map((b) => b.querySelectorAll('.rows > .row').length));
      let page = { score: 0, boards: n, rows: 1, cols: 1, px: minPx };
      // Breite lässt sich nicht wegblättern: notfalls die Mindestgröße schrittweise senken
      for (let target = minPx; !page.score && target > best.px; target *= 0.93) {
      for (let bl = n; bl >= 1; bl--) {
        state.boardLimit = bl < n ? bl : Infinity;
        for (const cols of tryCols.filter((c) => c <= bl)) {
          boardsEl.style.setProperty('--cols', cols);
          boardsEl.style.width = widthFor(cols);
          setPx(target);
          for (let r = maxRows; r >= 1; r--) {
            state.rowLimit = r < maxRows ? r : Infinity;
            rerender();
            if (fits()) {
              const score = bl * r;
              if (score > page.score) page = { score, boards: bl, rows: r, cols, px: target };
              break;
            }
          }
        }
      }
      }
      if (!page.score) {
        // nichts passt größer als ohne Blättern: normale Darstellung
        state.boardLimit = Infinity; state.rowLimit = Infinity; rerender();
        boardsEl.style.setProperty('--cols', best.cols);
        boardsEl.style.width = widthFor(best.cols);
        setFinalPx(best.px);
        return;
      }
      state.boardLimit = page.boards < n ? page.boards : Infinity;
      state.rowLimit = page.rows < maxRows ? page.rows : Infinity;
      rerender();
      boardsEl.style.setProperty('--cols', page.cols);
      boardsEl.style.width = widthFor(page.cols);
      // mit dieser Zeilenzahl so groß wie möglich
      let lo = page.px, hi = maxPx;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        setPx(mid);
        if (fits()) lo = mid; else hi = mid;
      }
      setFinalPx(lo);
      return;
    }
    boardsEl.style.setProperty('--cols', best.cols);
    boardsEl.style.width = widthFor(best.cols);
    setFinalPx(best.px);
  }

  /* ================================================================= map */

  // Kostenlose Grundkarte von basemap.at (Verwaltungsgrundkarte Österreich, CC BY 4.0).
  const TILE_URL = 'https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png';
  let map = null;
  let mapLayer = null;
  let mapSig = '';

  // Großanzeige: nur Abfahrten, ohne Karte und Räder
  const showBikes = () => !!(config && config.b && !config.xl);
  const showCars = () => !!(config && config.ca && !config.xl);
  const useMap = () => !!(config && config.m && !config.xl && window.L);

  function updateMap(boards, relayout) {
    const el = $('map');
    $('map-credit').hidden = !useMap();
    if (!useMap()) { el.hidden = true; return; }
    el.hidden = false;
    if (!map) {
      map = L.map(el, {
        zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
        doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0.25,
        fadeAnimation: true, zoomAnimation: false,
      });
      L.tileLayer(TILE_URL, { maxZoom: 19, detectRetina: false, crossOrigin: false }).addTo(map);
      mapLayer = L.layerGroup().addTo(map);
    }
    const pts = boards.filter((b) => b.pos);
    const bikeList = config.b ? pts.flatMap((b) => state.bikes[b.diva] || []) : [];
    const carList = config.ca ? pts.flatMap((b) => state.cars[b.diva] || []) : [];
    const sig = pts.map((b) => `${b.title}@${b.pos[0].toFixed(5)},${b.pos[1].toFixed(5)}`).join('|') +
      '#' + bikeList.map((s) => `${s.id}:${s.bikes}`).join(',') + '#' + carList.map((s) => s.id).join(',') + '#' + (config.h || '');
    if (sig === mapSig && !relayout) return;
    mapSig = sig;
    map.invalidateSize(false);
    mapLayer.clearLayers();
    if (!pts.length) { map.setView([48.2083, 16.3731], 13); return; }

    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    for (const b of pts) {
      L.marker(b.pos, {
        interactive: false, keyboard: false,
        icon: L.divIcon({
          className: 'map-pin',
          html: `<span class="map-pin-dot"><svg><use href="#i-pin"/></svg></span><span class="map-pin-label">${esc(b.title)}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(mapLayer);
    }

    const seen = new Set();
    for (const s of bikeList) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      L.marker([s.lat, s.lon], {
        interactive: false, keyboard: false,
        icon: L.divIcon({
          className: 'map-bike',
          html: `<span class="map-bike-dot${s.bikes ? '' : ' empty'}"><svg><use href="#i-bike"/></svg><b>${s.renting ? s.bikes : '–'}</b></span>`,
          iconSize: [0, 0],
        }),
      }).addTo(mapLayer);
    }

    for (const s of carList) {
      if (seen.has('car:' + s.id)) continue;
      seen.add('car:' + s.id);
      L.marker([s.lat, s.lon], {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'map-bike', html: '<span class="map-bike-dot map-car-dot"><svg><use href="#i-car"/></svg></span>', iconSize: [0, 0] }),
      }).addTo(mapLayer);
    }

    if (config.h) {
      L.marker(config.h, {
        interactive: false, keyboard: false, zIndexOffset: 1000,
        icon: L.divIcon({ className: 'map-here', html: `<span class="map-here-dot"></span><span class="map-here-label">${T('here')}</span>`, iconSize: [0, 0] }),
      }).addTo(mapLayer);
    }

    // Haltestellen in den freien Bereich rechts neben den Tafeln legen
    const mapBox = el.getBoundingClientRect();
    const boardsBox = $('boards').getBoundingClientRect();
    const topBox = document.querySelector('.topbar').getBoundingClientRect();
    const alertBox = $('alerts').hidden ? null : $('alerts').getBoundingClientRect();
    const left = Math.max(0, boardsBox.right - mapBox.left) + rem * 2;
    const top = topBox.bottom - mapBox.top + rem * 1.5;
    const bottom = (alertBox ? mapBox.bottom - alertBox.top : 0) + rem * 1.5;
    let bounds = L.latLngBounds(pts.map((b) => b.pos));
    pts.forEach((b) => bounds.extend(L.latLng(b.pos).toBounds(160)));
    bikeList.forEach((s) => bounds.extend([s.lat, s.lon]));
    carList.forEach((s) => bounds.extend([s.lat, s.lon]));
    if (config.h) bounds.extend(L.latLng(config.h).toBounds(80));
    const labelW = Math.max(...pts.map((b) => b.title.length)) * rem * 0.55 + rem * 3; // Platz für die Beschriftung
    map.fitBounds(bounds, { paddingTopLeft: [left, top], paddingBottomRight: [labelW, bottom], maxZoom: 18, animate: false });
  }

  function updateMapLabels() { mapSig = ''; }

  /* =============================================================== setup */

  let draft = null;
  const previewCache = new Map();

  function showSetup() {
    draft = normalizeConfig(JSON.parse(JSON.stringify(config || DEFAULTS)));
    document.documentElement.style.fontSize = '';
    applyBrand(null);
    $('monitor').hidden = true;
    $('setup').hidden = false;
    startPreview();
    document.body.classList.remove('theme-dark', 'theme-light');
    document.body.classList.add('theme-light', 'setup-mode');
    $('cfg-title').value = draft.t;
    $('cfg-logo').value = draft.lg;
    $('cfg-ac-on').checked = !!draft.ac;
    $('cfg-ac').value = draft.ac || '#e2001a';
    $('cfg-ac').disabled = !draft.ac;
    $('cfg-tb-on').checked = !!draft.tb;
    $('cfg-tb').value = draft.tb || '#2b3038';
    $('cfg-tb').disabled = !draft.tb;
    $('cfg-fn').value = draft.fn;
    $('cfg-count').value = String(draft.c);
    $('cfg-sort').value = draft.o;
    $('cfg-theme').value = draft.th;
    $('cfg-scale').value = String(draft.sc);
    $('cfg-alerts').checked = draft.a;
    $('cfg-lifts').checked = draft.l;
    $('cfg-cols').checked = draft.col;
    $('cfg-map').checked = draft.m;
    $('cfg-bikes').checked = draft.b;
    $('cfg-cars').checked = draft.ca;
    $('cfg-go').checked = draft.go;
    $('cfg-um').checked = draft.um;
    $('cfg-wx').value = String(draft.wx);
    $('cfg-sv').checked = draft.sv;
    $('cfg-xl').checked = draft.xl;
    $('cfg-ok').checked = draft.ok;
    $('cfg-mx').value = String(draft.mx);
    $('cfg-ln').value = draft.ln;
    $('cfg-weather').checked = draft.w;
    $('cfg-cancel').hidden = !config;
    renderStationList();
    setupHereMap();
    $('cfg-search').focus();
  }

  function readDraft() {
    draft.t = $('cfg-title').value.trim();
    draft.lg = $('cfg-logo').value.trim();
    draft.ac = $('cfg-ac-on').checked ? $('cfg-ac').value : '';
    draft.tb = $('cfg-tb-on').checked ? $('cfg-tb').value : '';
    draft.fn = $('cfg-fn').value;
    $('cfg-ac').disabled = !$('cfg-ac-on').checked;
    $('cfg-tb').disabled = !$('cfg-tb-on').checked;
    draft.c = Number($('cfg-count').value);
    draft.o = $('cfg-sort').value;
    draft.th = $('cfg-theme').value;
    draft.sc = Number($('cfg-scale').value);
    draft.a = $('cfg-alerts').checked;
    draft.l = $('cfg-lifts').checked;
    draft.col = $('cfg-cols').checked;
    draft.m = $('cfg-map').checked;
    draft.b = $('cfg-bikes').checked;
    draft.ca = $('cfg-cars').checked;
    draft.go = $('cfg-go').checked;
    draft.um = $('cfg-um').checked;
    draft.wx = Number($('cfg-wx').value);
    draft.sv = $('cfg-sv').checked;
    draft.xl = $('cfg-xl').checked;
    draft.ok = $('cfg-ok').checked;
    draft.mx = Number($('cfg-mx').value);
    $('cfg-map').disabled = draft.xl;
    $('cfg-bikes').disabled = draft.xl;
    $('cfg-cars').disabled = draft.xl;
    draft.ln = $('cfg-ln').value;
    draft.w = $('cfg-weather').checked;
    $('cfg-here-info').textContent = draft.h ? `Standort: ${draft.h[0].toFixed(5)}, ${draft.h[1].toFixed(5)}` : 'Kein Standort gesetzt';
    $('cfg-link').textContent = draft.s.length ? configUrl(normalizeConfig(draft)) : '—';
    schedulePreview();
  }

  /* Live-Vorschau: der Monitor läuft in einem iframe und bekommt jede Änderung sofort */
  let previewTimer = null;
  let previewReady = false;
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(sendPreview, 250);
  }
  function sendPreview() {
    const frame = $('cfg-preview');
    if (!draft || $('setup').hidden) return;
    $('preview-empty').hidden = draft.s.length > 0;
    if (!frame || !previewReady || !draft.s.length) return;
    frame.contentWindow.postMessage({ type: 'monitor-preview', config: normalizeConfig(draft) }, location.origin);
  }
  function fitPreview() {
    const box = $('preview-box');
    const w = box.clientWidth;
    if (w) $('cfg-preview').style.transform = `scale(${w / 1920})`;
  }
  function bindPreview() {
    if (PREVIEW) return;
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'monitor-preview-ready') return;
      previewReady = true;
      sendPreview();
    });
    if ('ResizeObserver' in window) new ResizeObserver(fitPreview).observe($('preview-box'));
    addEventListener('resize', fitPreview);
  }
  // Vorschau nur laden, solange die Einrichtung offen ist
  function startPreview() {
    if (PREVIEW) return;
    previewReady = false;
    $('cfg-preview').src = '?preview=1';
  }
  function stopPreview() {
    if (PREVIEW) return;
    previewReady = false;
    $('cfg-preview').removeAttribute('src');
  }

  async function loadPreview(diva) {
    if (previewCache.has(diva)) return previewCache.get(diva);
    const p = getJson(`api/monitor?diva=${encodeURIComponent(diva)}`).then((json) => {
      const tmp = normalizeConfig({ s: [{ d: diva, n: '' }], c: 3 });
      const prev = state.lastOk;
      const b = buildBoards(tmp, json)[0];
      state.lastOk = prev;
      // Ein Schalter pro Linie und Richtung für das übliche Ziel (das mit den meisten
      // Fahrten); er blendet die ganze Richtung aus, auch künftige Kurzführungen.
      // Fahrten mit abweichendem Ziel bekommen je einen eigenen Schalter („Linie|Ziel“).
      const byDir = new Map();
      for (const r of b.rows) {
        if (!byDir.has(r.dirKey)) byDir.set(r.dirKey, []);
        byDir.get(r.dirKey).push(r);
      }
      const out = [];
      for (const [dirKey, list] of byDir) {
        const first = (r) => (r.deps[0] ? r.deps[0].time : Infinity);
        const main = list.slice().sort((a, b2) => b2.deps.length - a.deps.length || first(a) - first(b2))[0];
        out.push({ key: dirKey, legacy: main.key, name: main.name, type: main.type, towards: main.towards });
        for (const r of list) {
          if (r !== main) out.push({ key: r.key, legacy: '', dir: dirKey, name: r.name, type: r.type, towards: r.towards, variant: true });
        }
      }
      return out;
    }).catch((e) => { previewCache.delete(diva); throw e; });
    previewCache.set(diva, p);
    return p;
  }

  function renderStationList() {
    const ol = $('cfg-stations');
    $('cfg-empty').hidden = draft.s.length > 0;
    ol.innerHTML = draft.s.map((s, i) => `
      <li class="station" data-i="${i}">
        <div class="station-head">
          <span class="station-name">${esc(s.n)}</span>
          <span class="station-actions">
            <button class="icon-btn" data-act="up" title="Nach oben" aria-label="${esc(s.n)} nach oben" ${i === 0 ? 'disabled' : ''}>▲</button>
            <button class="icon-btn" data-act="down" title="Nach unten" aria-label="${esc(s.n)} nach unten" ${i === draft.s.length - 1 ? 'disabled' : ''}>▼</button>
            <button class="icon-btn" data-act="remove" title="Entfernen" aria-label="${esc(s.n)} entfernen">${icon('x')}</button>
          </span>
        </div>
        <div class="station-lines" id="prev-${i}"><span class="hint">Linien werden geladen …</span></div>
      </li>`).join('');
    draft.s.forEach((s, i) => {
      loadPreview(s.d).then((rows) => {
        const el = $(`prev-${i}`);
        if (!el) return;
        if (!rows.length) { el.innerHTML = '<span class="hint">Derzeit keine Abfahrten – alle Linien werden angezeigt.</span>'; return; }
        const hidden = (r) => s.x.includes(r.key) || (r.legacy && s.x.includes(r.legacy)) || (r.variant && s.x.includes(r.dir));
        el.innerHTML = '<span class="hint">Angezeigte Linien und Richtungen (antippen zum Ein-/Ausblenden):</span>' + rows.map((r) => `
          <button type="button" class="chip ${hidden(r) ? 'off' : ''}${r.variant ? ' variant' : ''}" aria-pressed="${hidden(r) ? 'false' : 'true'}" data-key="${esc(r.key)}" data-legacy="${esc(r.legacy)}"${r.variant ? ` data-dir="${esc(r.dir)}" title="Abweichendes Ziel"${s.x.includes(r.dir) ? ' disabled' : ''}` : ''}>
            ${badge(r.name, r.type, 'sm')}<span>${esc(r.towards)}</span>
          </button>`).join('')
          + (rows.some((r) => r.variant) ? '<span class="hint">Fahrten mit abweichendem Ziel (z. B. Kurzführungen) lassen sich einzeln ausblenden. Ist die Richtung ausgeblendet, sind sie es auch.</span>' : '');
      }).catch(() => {
        const el = $(`prev-${i}`);
        if (el) el.innerHTML = '<span class="hint">Vorschau nicht verfügbar – alle Linien werden angezeigt.</span>';
      });
    });
    readDraft();
  }

  // Karte in der Einrichtung zum Festlegen des Bildschirm-Standorts
  let hereMap = null;
  let hereMarker = null;
  function setupHereMap() {
    if (!window.L) { $('cfg-here-map').hidden = true; return; }
    if (!hereMap) {
      hereMap = L.map('cfg-here-map', { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: 'Grundkarte: basemap.at' }).addTo(hereMap);
      hereMap.on('click', (e) => setHere([e.latlng.lat, e.latlng.lng]));
    }
    setTimeout(() => {
      hereMap.invalidateSize();
      if (draft.h) hereMap.setView(draft.h, 16); else hereMap.setView([48.2083, 16.3731], 12);
      setHere(draft.h, true);
    }, 0);
  }
  function setHere(pos, silent) {
    draft.h = pos ? [Math.round(pos[0] * 1e5) / 1e5, Math.round(pos[1] * 1e5) / 1e5] : null;
    if (hereMarker) { hereMarker.remove(); hereMarker = null; }
    if (draft.h && hereMap) {
      hereMarker = L.marker(draft.h, { icon: L.divIcon({ className: 'map-here', html: '<span class="map-here-dot"></span>', iconSize: [0, 0] }) }).addTo(hereMap);
      if (!silent) hereMap.panTo(draft.h);
    }
    readDraft();
  }

  let searchTimer = null;
  let searchSeq = 0;
  function onSearch() {
    clearTimeout(searchTimer);
    const q = $('cfg-search').value.trim();
    const ul = $('cfg-results');
    if (q.length < 2) { ul.hidden = true; return; }
    searchTimer = setTimeout(async () => {
      const seq = ++searchSeq;
      try {
        const json = await getJson(`api/stations?q=${encodeURIComponent(q)}`);
        if (seq !== searchSeq) return;
        const list = json.stations || [];
        ul.innerHTML = list.length
          ? list.map((s) => `<li role="option" tabindex="-1" data-diva="${esc(s.diva)}" data-name="${esc(s.name)}">
              ${icon('pin')}<span>${esc(s.name)}</span><small>${esc(s.municipality)}</small></li>`).join('')
          : '<li class="none">Keine Haltestelle gefunden</li>';
        ul.hidden = false;
      } catch (e) {
        ul.innerHTML = `<li class="none">Suche nicht möglich: ${esc(e.message)}</li>`;
        ul.hidden = false;
      }
    }, 180);
  }

  function addStation(diva, name) {
    if (!draft.s.some((s) => s.d === diva)) draft.s.push({ d: diva, n: name, x: [] });
    $('cfg-search').value = '';
    $('cfg-results').hidden = true;
    renderStationList();
  }

  function bindSetup() {
    $('cfg-search').addEventListener('input', onSearch);
    $('cfg-search').addEventListener('keydown', (e) => {
      const items = [...$('cfg-results').querySelectorAll('li[data-diva]')];
      if (e.key === 'Enter' && items.length) { e.preventDefault(); addStation(items[0].dataset.diva, items[0].dataset.name); }
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); items[0].focus(); }
    });
    $('cfg-results').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-diva]');
      if (li) addStation(li.dataset.diva, li.dataset.name);
    });
    $('cfg-results').addEventListener('keydown', (e) => {
      const li = e.target.closest('li[data-diva]');
      if (!li) return;
      if (e.key === 'Enter') addStation(li.dataset.diva, li.dataset.name);
      if (e.key === 'ArrowDown' && li.nextElementSibling) li.nextElementSibling.focus();
      if (e.key === 'ArrowUp') (li.previousElementSibling || $('cfg-search')).focus();
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.search')) $('cfg-results').hidden = true; });
    $('cfg-stations').addEventListener('click', (e) => {
      const li = e.target.closest('.station');
      if (!li) return;
      const i = Number(li.dataset.i);
      const btn = e.target.closest('[data-act]');
      const chip = e.target.closest('.chip');
      if (btn) {
        const act = btn.dataset.act;
        if (act === 'remove') draft.s.splice(i, 1);
        if (act === 'up' && i > 0) [draft.s[i - 1], draft.s[i]] = [draft.s[i], draft.s[i - 1]];
        if (act === 'down' && i < draft.s.length - 1) [draft.s[i + 1], draft.s[i]] = [draft.s[i], draft.s[i + 1]];
        renderStationList();
      } else if (chip) {
        const key = chip.dataset.key;
        const x = draft.s[i].x;
        const off = chip.classList.contains('off');
        // alte und neue Schlüssel entfernen bzw. neuen setzen
        draft.s[i].x = x.filter((k) => k !== key && k !== chip.dataset.legacy);
        if (!off) draft.s[i].x.push(key);
        chip.classList.toggle('off', !off);
        chip.setAttribute('aria-pressed', String(off));
        // Abweichende Ziele dieser Richtung folgen dem Richtungsschalter
        li.querySelectorAll('.chip.variant').forEach((v) => {
          if (v.dataset.dir !== key) return;
          const vOff = !off || draft.s[i].x.includes(v.dataset.key);
          v.disabled = !off;
          v.classList.toggle('off', vOff);
          v.setAttribute('aria-pressed', String(!vOff));
        });
        readDraft();
      }
    });
    ['cfg-title', 'cfg-logo', 'cfg-ac-on', 'cfg-ac', 'cfg-tb-on', 'cfg-tb', 'cfg-fn', 'cfg-count', 'cfg-sort', 'cfg-theme', 'cfg-scale', 'cfg-alerts', 'cfg-lifts', 'cfg-cols', 'cfg-map', 'cfg-bikes', 'cfg-cars', 'cfg-go', 'cfg-um', 'cfg-wx', 'cfg-sv', 'cfg-xl', 'cfg-ok', 'cfg-mx', 'cfg-ln', 'cfg-weather']
      .forEach((id) => $(id).addEventListener('input', readDraft));
    $('cfg-copy').addEventListener('click', async () => {
      readDraft();
      try { await navigator.clipboard.writeText($('cfg-link').textContent); $('cfg-copy').textContent = 'Kopiert ✓'; }
      catch (e) { $('cfg-copy').textContent = 'Bitte manuell kopieren'; }
      setTimeout(() => { $('cfg-copy').textContent = 'Link kopieren'; }, 2000);
    });
    $('cfg-here-clear').addEventListener('click', () => setHere(null));
    $('cfg-here-locate').addEventListener('click', () => {
      if (!navigator.geolocation) { $('cfg-here-info').textContent = 'Ortung wird von diesem Browser nicht unterstützt.'; return; }
      $('cfg-here-info').textContent = 'Standort wird ermittelt …';
      navigator.geolocation.getCurrentPosition(
        (p) => { setHere([p.coords.latitude, p.coords.longitude]); hereMap && hereMap.setView(draft.h, 16); },
        (e) => { $('cfg-here-info').textContent = `Ortung nicht möglich (${e.message || 'verweigert'}). Bitte auf die Karte klicken.`; },
        { enableHighAccuracy: true, timeout: 15000 });
    });
    $('cfg-cancel').addEventListener('click', () => { if (config) showMonitor(); });
    $('cfg-save').addEventListener('click', () => {
      readDraft();
      if (!draft.s.length) { $('cfg-search').focus(); $('cfg-empty').classList.add('shake'); setTimeout(() => $('cfg-empty').classList.remove('shake'), 500); return; }
      config = normalizeConfig(draft);
      saveConfig(config);
      state.monitor = null; state.traffic = null; state.trafficEn = null; state.weather = null; state.lastOk = 0; state.layoutSig = ''; state.bikes = {}; state.cars = {};
      showMonitor();
    });
  }

  /* ============================================================= monitor */

  function showMonitor() {
    $('setup').hidden = true;
    stopPreview();
    $('monitor').hidden = false;
    document.body.classList.remove('setup-mode');
    $('logo-box').hidden = !config.lg;
    if (config.lg) {
      $('logo').onerror = () => { $('logo-box').hidden = true; };
      $('logo').src = config.lg;
    }
    $('title').textContent = config.t || (config.s.length === 1 ? 'Abfahrten' : 'Abfahrtsmonitor');
    document.title = config.t ? `${config.t} – Abfahrtsmonitor` : 'Abfahrtsmonitor';
    state.layoutSig = '';
    render();
    lang = config.ln === 'en' ? 'en' : 'de';
    refreshMonitor().then(() => { refreshTraffic(); refreshBikes(); refreshCars(); refreshWeather(); refreshPlan(); });
    if (!PREVIEW) requestWakeLock();
  }

  let wakeLock = null;
  async function requestWakeLock() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } }
    catch (e) { /* nicht unterstützt */ }
  }

  function bindMonitor() {
    $('open-setup').addEventListener('click', showSetup);
    document.addEventListener('keydown', (e) => {
      if (PREVIEW) return;
      if (!$('setup').hidden) { if (e.key === 'Escape' && config) showMonitor(); return; }
      if (e.key === 's' || e.key === 'S' || e.key === 'Enter' || e.key === 'ContextMenu') showSetup();
    });
    // Mauszeiger und Einstellungs-Knopf nur kurz nach Bewegung zeigen
    let idle;
    const wake = () => {
      document.body.classList.add('pointer-active');
      clearTimeout(idle);
      idle = setTimeout(() => document.body.classList.remove('pointer-active'), 3000);
    };
    document.addEventListener('mousemove', wake);
    document.addEventListener('touchstart', wake, { passive: true });
    addEventListener('resize', () => { state.layoutSig = ''; render(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !$('monitor').hidden) { requestWakeLock(); refreshMonitor(); }
    });

    // Countdown & Uhr laufend aktualisieren, Störungen rotieren
    setInterval(() => { if (!$('monitor').hidden) render(); }, 5_000);
    setInterval(() => {
      if ($('monitor').hidden || lastAlerts.length < 2) return;
      state.alertIdx = (state.alertIdx + 1) % lastAlerts.length;
      const box = $('alerts');
      box.classList.add('swap');
      setTimeout(() => { renderAlerts(lastAlerts); box.classList.remove('swap'); }, 350);
    }, ALERT_ROTATE_MS);

    // Blättern bei Mindestschriftgröße: alle 10 Sekunden nächste Seite
    setInterval(() => {
      if ($('monitor').hidden || (!Number.isFinite(state.rowLimit) && !Number.isFinite(state.boardLimit))) return;
      state.page++;
      render();
    }, 10_000);

    // Zweisprachig: alle 15 Sekunden zwischen Deutsch und Englisch wechseln
    setInterval(() => {
      if ($('monitor').hidden || !config || config.ln !== 'both') return;
      lang = lang === 'de' ? 'en' : 'de';
      updateMapLabels();
      render();
    }, 15_000);

    // Für den Dauerbetrieb: einmal pro Nacht neu laden (Speicher, Updates)
    const scheduleReload = () => {
      const d = new Date();
      const target = new Date(d); target.setHours(3, 30, 0, 0);
      if (target <= d) target.setDate(target.getDate() + 1);
      // nur neu laden, wenn der Server erreichbar ist – sonst bliebe der Bildschirm leer
      const tryReload = () => getJson('api/health').then(() => location.reload()).catch(() => setTimeout(tryReload, 10 * 60_000));
      setTimeout(tryReload, target - d);
    };
    if (!PREVIEW) scheduleReload();
  }

  /* ================================================================ init */

  async function init() {
    if (PREVIEW) {
      document.body.classList.add('preview');
      bindMonitor();
      getJson('api/health').then((h) => { if (h.demo) $('demo-flag').textContent = ' · DEMO-DATEN'; }).catch(() => {});
      addEventListener('message', (e) => {
        if (e.origin !== location.origin || !e.data || e.data.type !== 'monitor-preview') return;
        config = normalizeConfig(e.data.config);
        showMonitor();
      });
      parent.postMessage({ type: 'monitor-preview-ready' }, location.origin);
      return;
    }
    bindSetup();
    bindPreview();
    bindMonitor();
    getJson('api/health').then((h) => {
      state.demo = !!h.demo;
      if (h.demo) $('demo-flag').textContent = ' · DEMO-DATEN';
    }).catch(() => {});
    const params = new URLSearchParams(location.search);
    if (!config || !config.s.length || params.has('setup')) showSetup();
    else showMonitor();
  }

  init();
})();
