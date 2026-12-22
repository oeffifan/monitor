#!/usr/bin/env node
/*
 * Abfahrtsmonitor – kleiner Proxy + statischer Webserver.
 *
 * Die Wiener Linien Open-Data-Schnittstelle sendet keine CORS-Header, deshalb
 * holt dieser Server die Daten serverseitig, cached sie kurz (schont das
 * Abfragelimit, wenn mehrere Bildschirme laufen) und liefert das Frontend aus.
 *
 * Keine externen Abhängigkeiten: benötigt nur Node.js >= 18.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const plan = require('./plan.js');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const UPSTREAM = (process.env.WL_BASE || 'https://www.wienerlinien.at/ogd_realtime').replace(/\/$/, '');
const STATIONS_CSV = process.env.WL_STATIONS_CSV ||
  'https://www.wienerlinien.at/ogd_realtime/doku/ogd/wienerlinien-ogd-haltestellen.csv';
const DEMO = /^(1|true|yes)$/i.test(process.env.DEMO || '');
// Fahrplan-Rückfall (GTFS) bei Ausfall der Echtzeitdaten; PLAN_FALLBACK=0 schaltet ihn ab
const PLAN = !DEMO && !/^(0|false|no)$/i.test(process.env.PLAN_FALLBACK || '');
// WienMobil Rad (Betreiber nextbike) – offener GBFS-Feed
const GBFS_URL = process.env.GBFS_URL || 'https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_wr/gbfs.json';
// WienMobil Auto (Carsharing der Wiener Linien) – Standortliste von Mobilitätsdaten
// Österreich. Nur Standorte, keine Echtzeit-Verfügbarkeit; wird jährlich erneuert.
const CARS_CSV = process.env.CARS_CSV ||
  'https://cipfileshareprod.blob.core.windows.net/wlcip/20261201_WMA_Liste_NAP.csv';
const CARS_TTL = 24 * 3600_000;      // ms – Carsharing-Standorte
const BIKES_TTL = 60_000;            // ms – Räder-Verfügbarkeit
const BIKE_INFO_TTL = 6 * 3600_000;  // ms – Stationsliste, Fahrzeugtypen
const MONITOR_TTL = 15_000;          // ms – Echtzeitdaten
const TRAFFIC_TTL = 60_000;          // ms – Störungsliste
const STATIONS_TTL = 24 * 3600_000;  // ms – Haltestellenliste
const PUBLIC_DIR = path.join(__dirname, 'public');
const FIXTURE_DIR = path.join(__dirname, 'fixtures');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// Sicherheits-Header für alle Antworten. Inline-Styles braucht das Frontend
// (Linienfarben als CSS-Variablen), Kartenkacheln und das Logo kommen per https.
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:", "font-src 'self'", "connect-src 'self'",
    "frame-src 'self'", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; '),
};

/* ------------------------------------------------------------------ cache */

const cache = new Map(); // key -> { t, value, pending }

async function cached(key, ttl, loader) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && hit.value !== undefined && now - hit.t < ttl) return hit.value;
  if (hit && hit.pending) return hit.pending;
  const pending = loader().then(
    (value) => { cache.set(key, { t: Date.now(), value }); return value; },
    (err) => {
      // Bei Fehlern alte Daten weiterverwenden (stale-if-error), sonst werfen.
      if (hit && hit.value !== undefined) { cache.set(key, hit); return hit.value; }
      cache.delete(key);
      throw err;
    },
  );
  cache.set(key, { ...(hit || {}), pending });
  return pending;
}

// Cache klein halten
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of cache) if (!v.pending && now - v.t > STATIONS_TTL * 2) cache.delete(k);
  if (cache.size > 500) cache.clear();
}, 600_000).unref();

async function fetchUpstream(url, asText = false) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(url, {
      headers: { Accept: asText ? 'text/csv,*/*' : 'application/json', 'User-Agent': 'departure-monitor/1.0' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    return asText ? await res.text() : await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/* --------------------------------------------------------------- stations */

function parseStationsCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(';').map((h) => h.trim().replace(/^"|"$/g, ''));
  const idx = (n) => header.findIndex((h) => h.toLowerCase() === n.toLowerCase());
  const iDiva = idx('DIVA');
  const iName = idx('PlatformText') >= 0 ? idx('PlatformText') : idx('StopText');
  const iMun = idx('Municipality');
  const iLon = idx('Longitude');
  const iLat = idx('Latitude');
  const byDiva = new Map();
  for (const line of lines) {
    const c = line.split(';').map((s) => s.trim().replace(/^"|"$/g, ''));
    const diva = c[iDiva];
    if (!diva || byDiva.has(diva)) continue;
    byDiva.set(diva, {
      diva,
      name: c[iName],
      municipality: c[iMun] || '',
      lat: Number(String(c[iLat]).replace(',', '.')) || null,
      lon: Number(String(c[iLon]).replace(',', '.')) || null,
    });
  }
  return [...byDiva.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

async function getStations() {
  return cached('stations', STATIONS_TTL, async () => {
    const text = DEMO
      ? fs.readFileSync(path.join(FIXTURE_DIR, 'stations.csv'), 'utf8')
      : await fetchUpstream(STATIONS_CSV, true);
    const list = parseStationsCsv(text);
    for (const s of list) s._k = fold(s.name);
    return list;
  });
}

async function searchStations(q, limit = 15) {
  const stations = await getStations();
  const f = fold(q);
  if (!f) return [];
  const words = f.split(' ');
  const scored = [];
  for (const s of stations) {
    if (!words.every((w) => s._k.includes(w))) continue;
    let score = 0;
    if (s._k === f) score -= 100;
    if (s._k.startsWith(f)) score -= 50;
    if (s.municipality === 'Wien') score -= 10;
    score += s._k.length / 10;
    scored.push([score, s]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map(([, s]) => ({ diva: s.diva, name: s.name, municipality: s.municipality }));
}

/* ---------------------------------------------------------------- monitor */

const ID_RE = /^\d{1,12}$/;
const LINE_RE = /^[A-Za-z0-9]{1,6}$/;

function ids(params, name) {
  return [...new Set(params.getAll(name).flatMap((v) => v.split(',')).map((v) => v.trim()).filter((v) => ID_RE.test(v)))].slice(0, 20);
}

async function getMonitor(divas, stopIds, lang = 'de') {
  const qs = new URLSearchParams();
  if (lang === 'en') qs.append('languageId', 'en');
  divas.forEach((d) => qs.append('diva', d));
  stopIds.forEach((s) => qs.append('stopId', s));
  ['stoerungkurz', 'stoerunglang', 'aufzugsinfo', 'fahrtreppeninfo'].forEach((n) => qs.append('activateTrafficInfo', n));
  const key = 'monitor:' + qs.toString();
  return cached(key, MONITOR_TTL, async () => {
    if (DEMO) return demoMonitor(divas);
    try {
      const json = await fetchUpstream(`${UPSTREAM}/monitor?${qs}`);
      const code = json && json.message && json.message.messageCode;
      if (code && code !== 1 && code !== 312 && code !== 322) {
        throw new Error(`API ${code}: ${json.message.value}`);
      }
      return json;
    } catch (err) {
      // Echtzeit nicht erreichbar: Abfahrten laut Fahrplan (GTFS) anzeigen
      const fallback = PLAN && !stopIds.length && plan.monitor(divas);
      if (fallback) {
        console.warn(new Date().toISOString(), 'Echtzeit nicht erreichbar, zeige Fahrplan:', err.message);
        return fallback;
      }
      throw err;
    }
  });
}

async function getTraffic(lines, lang = 'de') {
  const qs = new URLSearchParams();
  if (lang === 'en') qs.append('languageId', 'en');
  lines.forEach((l) => qs.append('relatedLine', l));
  ['stoerungkurz', 'stoerunglang', 'aufzugsinfo', 'fahrtreppeninfo'].forEach((n) => qs.append('name', n));
  const key = 'traffic:' + qs.toString();
  return cached(key, TRAFFIC_TTL, async () => {
    if (DEMO) return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, lang === 'en' ? 'traffic-en.json' : 'traffic.json'), 'utf8'));
    return fetchUpstream(`${UPSTREAM}/trafficInfoList?${qs}`);
  });
}

/* ------------------------------------------------------------ WienMobil Rad */

async function gbfsFeeds() {
  return cached('gbfs:feeds', BIKE_INFO_TTL, async () => {
    const json = await fetchUpstream(GBFS_URL);
    const langs = (json && json.data) || {};
    const pick = langs.de || langs.en || Object.values(langs)[0] || {};
    const feeds = {};
    for (const f of pick.feeds || []) feeds[f.name] = f.url;
    if (!feeds.station_information || !feeds.station_status) throw new Error('GBFS: Feeds fehlen');
    return feeds;
  });
}

async function getBikeStations() {
  return cached('gbfs:stations', BIKES_TTL, async () => {
    if (DEMO) return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'bikes.json'), 'utf8'));
    const feeds = await gbfsFeeds();
    const [info, types] = await Promise.all([
      cached('gbfs:info', BIKE_INFO_TTL, () => fetchUpstream(feeds.station_information)),
      feeds.vehicle_types
        ? cached('gbfs:types', BIKE_INFO_TTL, () => fetchUpstream(feeds.vehicle_types)).catch(() => null)
        : Promise.resolve(null),
    ]);
    const status = await fetchUpstream(feeds.station_status);
    const electric = new Set(((types && types.data && types.data.vehicle_types) || [])
      .filter((t) => /electric/.test(t.propulsion_type || '')).map((t) => String(t.vehicle_type_id)));
    const st = new Map(((status.data && status.data.stations) || []).map((x) => [String(x.station_id), x]));
    return ((info.data && info.data.stations) || []).map((x) => {
      const s = st.get(String(x.station_id)) || {};
      const ebikes = (s.vehicle_types_available || [])
        .filter((v) => electric.has(String(v.vehicle_type_id))).reduce((a, v) => a + (Number(v.count) || 0), 0);
      return {
        id: String(x.station_id),
        name: x.name,
        lat: Number(x.lat),
        lon: Number(x.lon),
        capacity: Number.isFinite(x.capacity) ? x.capacity : null,
        bikes: Number(s.num_bikes_available) || 0,
        ebikes,
        docks: Number.isFinite(s.num_docks_available) ? s.num_docks_available : null,
        renting: s.is_renting !== false && s.is_installed !== false,
      };
    }).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
  });
}

function distance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const toRad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function nearbyBikes(lat, lon, radius, limit) {
  const list = await getBikeStations();
  return list
    .map((s) => ({ ...s, distance: Math.round(distance(lat, lon, s.lat, s.lon)) }))
    .filter((s) => s.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

/* ---------------------------------------------------------- WienMobil Auto */

// Spalten: Bezirk;Adresse;Titel;Koordinaten;Link  (Koordinaten als „48.2, 16.3“)
function parseCarsCsv(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = (lines.shift() || '').split(';').map((h) => h.trim().toLowerCase());
  const iAdr = head.indexOf('adresse');
  const iTit = head.indexOf('titel');
  const iKo = head.indexOf('koordinaten');
  if (iTit < 0 || iKo < 0) throw new Error('Carsharing-CSV: Spalten Titel/Koordinaten fehlen');
  const clean = (v) => String(v || '').trim().replace(/[\s,;]+$/, '')
    .replace(/\s*\(([^)]*)$/, ' ($1)').replace(/\s+/g, ' ');
  const out = [];
  for (const line of lines) {
    const c = line.split(';');
    const m = String(c[iKo] || '').match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (!m) continue;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (!(lat > 47 && lat < 49 && lon > 15 && lon < 18)) continue;
    // Mehrere Stellplätze am selben Ort sind als „Name #1“, „Name #2“ … gelistet
    const name = clean(c[iTit]).replace(/\s*#\d+$/, '').slice(0, 80);
    if (!name) continue;
    // gleichnamige Plätze innerhalb von 50 m zu einem Standort zusammenfassen
    if (out.some((o) => o.name === name && distance(o.lat, o.lon, lat, lon) < 50)) continue;
    out.push({ id: `${lat.toFixed(5)},${lon.toFixed(5)}`, name, address: iAdr >= 0 ? clean(c[iAdr]).slice(0, 80) : '', lat, lon });
  }
  return out;
}

async function getCarStations() {
  return cached('cars', CARS_TTL, async () => {
    const text = DEMO
      ? fs.readFileSync(path.join(FIXTURE_DIR, 'cars.csv'), 'utf8')
      : await fetchUpstream(CARS_CSV, true);
    const list = parseCarsCsv(text);
    if (!list.length) throw new Error('Carsharing-CSV: keine Standorte');
    return list;
  });
}

async function nearbyCars(lat, lon, radius, limit) {
  const list = await getCarStations();
  return list
    .map((s) => ({ ...s, distance: Math.round(distance(lat, lon, s.lat, s.lon)) }))
    .filter((s) => s.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

/* ----------------------------------------------------------------- Wetter */

// GeoSphere Austria (CC BY 4.0): Nowcast im 15-Minuten-Raster für Temperatur
// und Niederschlag der nächsten 3 Stunden, Bewölkung aus dem Wettermodell.
const GEOSPHERE = (process.env.GEOSPHERE_BASE || 'https://dataset.api.hub.geosphere.at/v1').replace(/\/$/, '');
const WEATHER_TTL = 10 * 60_000;
// ab 0,02 mm pro 15 Minuten (≈ 0,1 mm/h) gilt es als Niederschlag. Leichter Regen
// liegt bei 0,03–0,1 mm pro 15 Minuten, eine höhere Schwelle würde ihn übersehen.
const RAIN_MM = 0.02;

function seriesOf(json, name) {
  const f = json && json.features && json.features[0];
  const d = f && f.properties && f.properties.parameters && f.properties.parameters[name];
  return (d && d.data) || [];
}

async function getWeather(lat, lon) {
  const key = `weather:${lat.toFixed(2)},${lon.toFixed(2)}`;
  return cached(key, WEATHER_TTL, async () => {
    if (DEMO) return demoWeather();
    const ll = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    const [now, nwp] = await Promise.all([
      fetchUpstream(`${GEOSPHERE}/timeseries/forecast/nowcast-v1-15min-1km?parameters=t2m&parameters=rr&lat_lon=${ll}&output_format=geojson`),
      fetchUpstream(`${GEOSPHERE}/timeseries/forecast/nwp-v2-1h-1km?parameters=tcc&parameters=2t&lat_lon=${ll}&output_format=geojson`).catch(() => null),
    ]);
    const times = (now.timestamps || []).map((t) => Date.parse(t));
    const t2m = seriesOf(now, 't2m');
    const rr = seriesOf(now, 'rr');
    const nowMs = Date.now();
    let i0 = times.findIndex((t) => t + 15 * 60_000 > nowMs);
    if (i0 < 0) i0 = 0;
    const steps = [];
    for (let i = i0; i < times.length && times[i] - nowMs < 2 * 3600_000; i++) {
      steps.push({ t: times[i], rr: Number(rr[i]) || 0, temp: Number(t2m[i]) });
    }
    let temp = Number(t2m[i0]);
    let cloud = null;
    if (nwp) {
      const nt = (nwp.timestamps || []).map((t) => Date.parse(t));
      let j = nt.findIndex((t) => t + 3600_000 > nowMs);
      if (j < 0) j = 0;
      cloud = Number(seriesOf(nwp, 'tcc')[j]);
      if (!Number.isFinite(temp)) temp = Number(seriesOf(nwp, '2t')[j]);
    }
    return summarizeWeather(steps, temp, cloud, nowMs);
  });
}

function summarizeWeather(steps, temp, cloud, nowMs) {
  const wet = (s) => s.rr >= RAIN_MM;
  const raining = steps.length > 0 && wet(steps[0]);
  let startsIn = null;
  let endsIn = null;
  if (raining) {
    const k = steps.findIndex((s) => !wet(s));
    if (k > 0) endsIn = Math.max(5, Math.round((steps[k].t - nowMs) / 60_000 / 5) * 5);
  } else {
    const k = steps.findIndex(wet);
    if (k > 0) startsIn = Math.max(5, Math.round((steps[k].t - nowMs) / 60_000 / 5) * 5);
  }
  const ref = raining ? steps[0] : steps.find(wet);
  const snow = ref ? (Number.isFinite(ref.temp) ? ref.temp : temp) <= 0.5 : false;
  return {
    temp: Number.isFinite(temp) ? Math.round(temp) : null,
    cloud: Number.isFinite(cloud) ? Math.round(cloud) : null,
    raining, snow, startsIn, endsIn,
  };
}

function demoWeather() {
  return { temp: 4, cloud: 80, raining: false, snow: false, startsIn: 15, endsIn: null };
}

/* ------------------------------------------------------------------- demo */

// Demo-Modus: liefert Beispieldaten aus fixtures/ mit Abfahrtszeiten relativ
// zur aktuellen Uhrzeit – für Entwicklung, Screenshots und Präsentationen.
function demoMonitor(divas) {
  const all = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'monitor.json'), 'utf8'));
  const now = Date.now();
  const toIso = (ms) => {
    const d = new Date(ms);
    const off = -d.getTimezoneOffset();
    const pad = (n) => String(Math.abs(n)).padStart(2, '0');
    const local = new Date(ms + off * 60_000).toISOString().replace('Z', '');
    return `${local}${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}${pad(off % 60)}`;
  };
  const monitors = all.data.monitors.filter((m) => !divas.length || divas.includes(String(m.locationStop.properties.name)));
  for (const m of monitors) {
    for (const line of m.lines) {
      for (const dep of line.departures.departure) {
        const cd = dep.departureTime.countdown;
        const planned = now + cd * 60_000 + 20_000;
        dep.departureTime.timePlanned = toIso(planned - (dep._delay || 0) * 60_000);
        dep.departureTime.timeReal = toIso(planned);
        delete dep._delay;
      }
    }
  }
  return { ...all, data: { ...all.data, monitors }, message: { ...all.message, serverTime: toIso(now) } };
}

// Demo: erfundener Fahrplan aus den Beispiel-Linien (alle 5–12 Minuten, 48 h)
function demoTimetable(divas) {
  const all = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'monitor.json'), 'utf8'));
  const base = Math.floor(Date.now() / 60_000) * 60;
  const stations = all.data.monitors
    .filter((m) => divas.includes(String(m.locationStop.properties.name)))
    .map((m, i) => ({
      diva: String(m.locationStop.properties.name),
      title: m.locationStop.properties.title,
      coords: m.locationStop.geometry.coordinates,
      lines: m.lines.map((l, j) => {
        const step = 300 + ((i * 7 + j * 3) % 8) * 60;
        const t = [];
        for (let x = 60 * (j % 5); x < 48 * 3600; x += step) t.push(x);
        return { name: l.name, towards: l.towards, direction: l.direction, richtungsId: l.richtungsId, barrierFree: l.barrierFree, type: l.type, t };
      }),
    }));
  return stations.length ? { base, until: base + 48 * 3600, stations } : null;
}

/* ----------------------------------------------------------------- server */

// Texte gzip-komprimieren, wenn der Browser es unterstützt. Die Echtzeitdaten
// schrumpfen dabei auf rund ein Zwanzigstel. Sehr kleine Antworten lohnen nicht.
const GZIP_MIN = 256; // Bytes
const GZIP_TYPES = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest']);

function acceptsGzip(req) {
  const m = /(?:^|,)\s*gzip\s*(?:;\s*q=([\d.]+)\s*)?(?:,|$)/i.exec(req.headers['accept-encoding'] || '');
  return !!m && (m[1] === undefined || Number(m[1]) > 0);
}

function send(res, status, body, headers = {}) {
  const data = Buffer.from(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  const head = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
    ...SECURITY_HEADERS,
    ...headers,
  };
  const plain = () => { res.writeHead(status, { ...head, 'Content-Length': data.length }); res.end(data); };
  if (data.length < GZIP_MIN || !acceptsGzip(res.req)) return plain();
  zlib.gzip(data, (err, zipped) => {
    if (err) return plain();
    res.writeHead(status, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': zipped.length });
    res.end(zipped);
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'bad request' }); }
  if (rel.includes('\0')) return send(res, 400, { error: 'bad request' });
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { error: 'forbidden' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // SPA-Fallback
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) =>
        e2 ? send(res, 404, { error: 'not found' }) : send(res, 200, html, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }));
    }
    const ext = path.extname(file);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (GZIP_TYPES.has(ext)) {
      return fs.readFile(file, (e2, data) => (e2 ? send(res, 404, { error: 'not found' }) : send(res, 200, data, headers)));
    }
    res.writeHead(200, { ...headers, ...SECURITY_HEADERS });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.searchParams;
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
  try {
    switch (url.pathname) {
      case '/api/health':
        return send(res, 200, { ok: true, demo: DEMO, plan: PLAN ? plan.status() : null });
      case '/api/stations':
        return send(res, 200, { demo: DEMO, stations: await searchStations(p.get('q') || '') });
      case '/api/monitor': {
        const divas = ids(p, 'diva');
        const stopIds = ids(p, 'stopId');
        if (!divas.length && !stopIds.length) return send(res, 400, { error: 'diva oder stopId fehlt' });
        if (PLAN) plan.remember(divas).catch(() => {});
        return send(res, 200, await getMonitor(divas, stopIds, p.get('lang') === 'en' ? 'en' : 'de'));
      }
      case '/api/plan': {
        // Fahrplan der nächsten 48 h zum Speichern im Browser
        const divas = ids(p, 'diva');
        if (!divas.length) return send(res, 400, { error: 'diva fehlt' });
        if (PLAN) plan.remember(divas).catch(() => {});
        const tt = DEMO ? demoTimetable(divas) : PLAN ? plan.timetable(divas) : null;
        if (!tt) return send(res, 404, { error: 'keine Fahrplandaten' });
        return send(res, 200, tt);
      }
      case '/api/bikes': {
        const lat = Number(p.get('lat'));
        const lon = Number(p.get('lon'));
        if (!(lat > 40 && lat < 55 && lon > 5 && lon < 25)) return send(res, 400, { error: 'lat/lon fehlen' });
        const radius = Math.min(1500, Math.max(50, Number(p.get('r')) || 500));
        const limit = Math.min(5, Math.max(1, Number(p.get('n')) || 2));
        return send(res, 200, { stations: await nearbyBikes(lat, lon, radius, limit) });
      }
      case '/api/cars': {
        const lat = Number(p.get('lat'));
        const lon = Number(p.get('lon'));
        if (!(lat > 40 && lat < 55 && lon > 5 && lon < 25)) return send(res, 400, { error: 'lat/lon fehlen' });
        const radius = Math.min(1500, Math.max(50, Number(p.get('r')) || 600));
        const limit = Math.min(5, Math.max(1, Number(p.get('n')) || 1));
        return send(res, 200, { stations: await nearbyCars(lat, lon, radius, limit) });
      }
      case '/api/weather': {
        const lat = Number(p.get('lat'));
        const lon = Number(p.get('lon'));
        if (!(lat > 46 && lat < 49.1 && lon > 9.4 && lon < 17.2)) return send(res, 400, { error: 'Standort außerhalb Österreichs' });
        return send(res, 200, await getWeather(lat, lon));
      }
      case '/api/traffic': {
        const lines = [...new Set(p.getAll('line').flatMap((v) => v.split(',')).map((v) => v.trim()).filter((v) => LINE_RE.test(v)))].slice(0, 40);
        return send(res, 200, await getTraffic(lines, p.get('lang') === 'en' ? 'en' : 'de'));
      }
      default:
        if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
        return serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    console.error(new Date().toISOString(), url.pathname, err.message);
    return send(res, 502, { error: 'Datenquelle nicht erreichbar', detail: err.message });
  }
});

if (require.main === module) {
  if (PLAN) {
    plan.start(async (diva) => {
      const s = (await getStations()).find((x) => x.diva === diva);
      return s ? { diva, name: s.name, lat: s.lat, lon: s.lon } : null;
    });
  }
  server.listen(PORT, HOST, () => {
    console.log(`Abfahrtsmonitor läuft auf http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${DEMO ? '  (DEMO-Modus)' : ''}`);
  });
}

module.exports = { server, parseStationsCsv, parseCarsCsv, searchStations, fold, distance, summarizeWeather };
