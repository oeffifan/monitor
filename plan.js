/*
 * Fahrplan-Rückfall: Wenn die Echtzeit-Schnittstelle der Wiener Linien nicht
 * erreichbar ist, liefert der Server Abfahrten aus den GTFS-Fahrplandaten der
 * Wiener Linien (CC BY 4.0). Der Feed (~95 MB) wird einmal täglich geladen und
 * lokal gespeichert, damit er auch ohne Internet verfügbar ist. Aus ihm wird nur
 * ein kleiner Index für die tatsächlich angezeigten Haltestellen gebaut.
 *
 * Keine externen Abhängigkeiten: ZIP lesen mit node:zlib, CSV zeilenweise.
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const readline = require('node:readline');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const GTFS_URL = process.env.GTFS_URL || 'https://www.wienerlinien.at/ogd_realtime/doku/ogd/gtfs/gtfs.zip';
// systemd setzt STATE_DIRECTORY (StateDirectory=), sonst ein Ordner im Temp-Verzeichnis
const DATA_DIR = process.env.DATA_DIR || process.env.STATE_DIRECTORY || path.join(os.tmpdir(), 'abfahrtsmonitor');
const FEED_FILE = path.join(DATA_DIR, 'gtfs.zip');
const META_FILE = path.join(DATA_DIR, 'gtfs-meta.json');
const INDEX_FILE = path.join(DATA_DIR, 'plan-index.json');
const REFRESH_MS = 24 * 3600_000;
const MAX_DIVAS = 50;
const TZ = 'Europe/Vienna';

/* ------------------------------------------------------------------- ZIP */

async function zipEntries(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const tailLen = Math.min(size, 65_557);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('GTFS: kein gültiges ZIP');
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOff = tail.readUInt32LE(eocd + 16);
    if (cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) {
      // ZIP64: Locator steht direkt vor dem EOCD
      const loc = eocd - 20;
      if (loc < 0 || tail.readUInt32LE(loc) !== 0x07064b50) throw new Error('GTFS: ZIP64 ohne Locator');
      const z64off = Number(tail.readBigUInt64LE(loc + 8));
      const z = Buffer.alloc(56);
      await fh.read(z, 0, 56, z64off);
      if (z.readUInt32LE(0) !== 0x06064b50) throw new Error('GTFS: ZIP64-EOCD fehlt');
      cdSize = Number(z.readBigUInt64LE(40));
      cdOff = Number(z.readBigUInt64LE(48));
    }
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOff);
    const entries = new Map();
    for (let p = 0; p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
      const method = cd.readUInt16LE(p + 10);
      let comp = cd.readUInt32LE(p + 20);
      let uncomp = cd.readUInt32LE(p + 24);
      const nLen = cd.readUInt16LE(p + 28);
      const xLen = cd.readUInt16LE(p + 30);
      const cLen = cd.readUInt16LE(p + 32);
      let off = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nLen);
      // ZIP64-Zusatzfeld für große Einträge
      for (let x = p + 46 + nLen; x + 4 <= p + 46 + nLen + xLen;) {
        const id = cd.readUInt16LE(x);
        const len = cd.readUInt16LE(x + 2);
        if (id === 1) {
          let q = x + 4;
          if (uncomp === 0xFFFFFFFF) { uncomp = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (comp === 0xFFFFFFFF) { comp = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (off === 0xFFFFFFFF) { off = Number(cd.readBigUInt64LE(q)); }
        }
        x += 4 + len;
      }
      entries.set(path.posix.basename(name), { method, comp, uncomp, off });
      p += 46 + nLen + xLen + cLen;
    }
    return entries;
  } finally {
    await fh.close();
  }
}

async function entryStream(file, entry) {
  const fh = await fsp.open(file, 'r');
  const h = Buffer.alloc(30);
  try { await fh.read(h, 0, 30, entry.off); } finally { await fh.close(); }
  if (h.readUInt32LE(0) !== 0x04034b50) throw new Error('GTFS: ZIP-Eintrag defekt');
  const start = entry.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  if (!entry.comp) return Readable.from([]);
  const raw = fs.createReadStream(file, { start, end: start + entry.comp - 1 });
  if (entry.method === 0) return raw;
  if (entry.method !== 8) throw new Error(`GTFS: ZIP-Methode ${entry.method} nicht unterstützt`);
  return raw.pipe(zlib.createInflateRaw());
}

/* ------------------------------------------------------------------- CSV */

function splitCsv(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

// Ruft onRow(cols, idx) für jede Datenzeile auf; idx: Spaltenname -> Index
async function eachRow(file, entries, name, onRow) {
  const e = entries.get(name);
  if (!e) return false;
  const rl = readline.createInterface({ input: await entryStream(file, e), crlfDelay: Infinity });
  let idx = null;
  for await (const line of rl) {
    if (!idx) {
      idx = {};
      splitCsv(line.replace(/^﻿/, '')).forEach((h, i) => { idx[h.trim()] = i; });
      continue;
    }
    if (line) onRow(splitCsv(line), idx);
  }
  return true;
}

const secs = (t) => {
  const m = /^\s*(\d+):(\d\d):(\d\d)/.exec(t || '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
};

/* -------------------------------------------------------------- Index bau */

const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

function distance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const toRad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Haltestellen-DIVA (z. B. 60200657) -> GTFS-Haltepunkte. Österreichische
// Haltestellen-IDs (DHID) „at:49:657:…“ enthalten die Wiener Nummer; falls das
// nicht passt, nach Name und Lage (≤ 400 m) zuordnen.
function matchStops(stops, station) {
  const num = /^6020(\d{4})$/.exec(station.diva);
  if (num) {
    const pre = `at:49:${Number(num[1])}:`;
    const hit = stops.filter((s) => s.id.startsWith(pre));
    if (hit.length) return { how: 'dhid', ids: hit.map((s) => s.id) };
  }
  if (!station.name || !Number.isFinite(station.lat)) return { how: 'none', ids: [] };
  const k = fold(station.name);
  const ids = stops.filter((s) => s.k === k && distance(s.lat, s.lon, station.lat, station.lon) <= 400).map((s) => s.id);
  return { how: ids.length ? 'name' : 'none', ids };
}

/**
 * Baut den Fahrplan-Index für die gegebenen Haltestellen.
 * stations: [{ diva, name, lat, lon }]
 */
async function buildIndex(file, stations) {
  const entries = await zipEntries(file);
  for (const f of ['stops.txt', 'stop_times.txt', 'trips.txt', 'routes.txt']) {
    if (!entries.has(f)) throw new Error(`GTFS: ${f} fehlt`);
  }
  const stops = [];
  await eachRow(file, entries, 'stops.txt', (c, i) => {
    stops.push({ id: c[i.stop_id], k: fold(c[i.stop_name] || ''), lat: Number(c[i.stop_lat]), lon: Number(c[i.stop_lon]) });
  });
  const stopToDiva = new Map();
  const result = {};
  for (const st of stations) {
    const m = matchStops(stops, st);
    result[st.diva] = { how: m.how, stops: m.ids.length, deps: [] };
    for (const id of m.ids) stopToDiva.set(id, st.diva);
  }

  // stop_times: nur Zeilen der gesuchten Haltepunkte, ohne Endhaltestelle der Fahrt
  const pending = []; // [diva, tripId, secs, seq]
  const maxSeq = new Map(); // tripId -> höchste gesehene stop_sequence
  await eachRow(file, entries, 'stop_times.txt', (c, i) => {
    const trip = c[i.trip_id];
    const seq = Number(c[i.stop_sequence]);
    if (maxSeq.has(trip) && seq > maxSeq.get(trip)) maxSeq.set(trip, seq);
    const diva = stopToDiva.get(c[i.stop_id]);
    if (!diva) return;
    if (i.pickup_type != null && c[i.pickup_type] === '1') return; // kein Einstieg
    const t = secs(c[i.departure_time] || c[i.arrival_time]);
    if (!Number.isFinite(t)) return;
    pending.push([diva, trip, t, seq]);
    if (!maxSeq.has(trip) || seq > maxSeq.get(trip)) maxSeq.set(trip, seq);
  });
  const wanted = new Set();
  const deps = pending.filter((p) => p[3] < maxSeq.get(p[1]));
  deps.forEach((p) => wanted.add(p[1]));

  const trips = new Map();
  const routeIds = new Set();
  const services = new Set();
  await eachRow(file, entries, 'trips.txt', (c, i) => {
    const id = c[i.trip_id];
    if (!wanted.has(id)) return;
    const dir = /\.(H|R)$/.exec(id);
    trips.set(id, {
      r: c[i.route_id],
      s: c[i.service_id],
      h: (c[i.trip_headsign] || '').trim(),
      d: dir ? dir[1] : (c[i.direction_id] === '1' ? 'R' : 'H'),
      w: c[i.wheelchair_accessible] === '1',
    });
    routeIds.add(c[i.route_id]);
    services.add(c[i.service_id]);
  });

  const routes = {};
  await eachRow(file, entries, 'routes.txt', (c, i) => {
    const id = c[i.route_id];
    if (routeIds.has(id)) routes[id] = { n: (c[i.route_short_name] || c[i.route_long_name] || '').trim(), t: Number(c[i.route_type]) };
  });

  const calendar = {};
  await eachRow(file, entries, 'calendar.txt', (c, i) => {
    const id = c[i.service_id];
    if (!services.has(id)) return;
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => (c[i[d]] === '1' ? 1 : 0));
    calendar[id] = { days, from: c[i.start_date], to: c[i.end_date], add: [], del: [] };
  });
  await eachRow(file, entries, 'calendar_dates.txt', (c, i) => {
    const id = c[i.service_id];
    if (!services.has(id)) return;
    const cal = calendar[id] || (calendar[id] = { days: [0, 0, 0, 0, 0, 0, 0], from: '', to: '', add: [], del: [] });
    (c[i.exception_type] === '1' ? cal.add : cal.del).push(c[i.date]);
  });

  // kompakt speichern: Fahrten durchnummerieren
  const tripList = [];
  const tripIdx = new Map();
  for (const [diva, trip, t] of deps) {
    const info = trips.get(trip);
    if (!info || !routes[info.r]) continue;
    if (!tripIdx.has(trip)) { tripIdx.set(trip, tripList.length); tripList.push(info); }
    result[diva].deps.push([t, tripIdx.get(trip)]);
  }
  for (const d of Object.values(result)) d.deps.sort((a, b) => a[0] - b[0]);
  return { built: new Date().toISOString(), stations, divas: result, trips: tripList, routes, calendar };
}

/* ---------------------------------------------------------------- Abfrage */

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function localParts(ms) {
  const p = {};
  for (const x of partsFmt.formatToParts(new Date(ms))) p[x.type] = Number(x.value);
  return p;
}

function tzOffsetMs(ms) {
  const p = localParts(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// Ortszeit Wien (Datum + Sekunden ab Mitternacht) -> Zeitstempel
function viennaTime(y, m, d, s) {
  const guess = Date.UTC(y, m - 1, d) + s * 1000;
  let t = guess - tzOffsetMs(guess);
  t = guess - tzOffsetMs(t);
  return t;
}

function isoVienna(ms) {
  const off = tzOffsetMs(ms) / 60_000;
  const local = new Date(ms + off * 60_000).toISOString().replace('Z', '');
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  return `${local}${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}${pad(off % 60)}`;
}

function runsOn(cal, ymd, weekday) {
  if (!cal) return false;
  if (cal.del.includes(ymd)) return false;
  if (cal.add.includes(ymd)) return true;
  return !!cal.days[weekday] && (!cal.from || ymd >= cal.from) && (!cal.to || ymd <= cal.to);
}

// Abgelaufener Feed: Tage nach dem letzten Gültigkeitstag nutzen den gleichen
// Wochentag aus den letzten Wochen des Feeds. Bevorzugt wird der jüngste Tag mit
// den wenigsten Ausnahmen (Feiertage haben viele Einträge in calendar_dates).
const SUBSTITUTE_MAX_DAYS = 42;
const SUBSTITUTE_WEEKS = 4;

function ymdToUtc(ymd) {
  return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
}

function utcToYmd(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

function feedRange(index) {
  if (index._range) return index._range;
  let start = '';
  let end = '';
  const exceptions = new Map();
  for (const cal of Object.values(index.calendar || {})) {
    if (cal.from && (!start || cal.from < start)) start = cal.from;
    if (cal.to && cal.to > end) end = cal.to;
    for (const d of cal.add.concat(cal.del)) {
      exceptions.set(d, (exceptions.get(d) || 0) + 1);
      if (d > end) end = d;
      if (!start || d < start) start = d;
    }
  }
  Object.defineProperty(index, '_range', { value: { start, end, exceptions }, enumerable: false });
  return index._range;
}

function serviceDay(index, ymd) {
  const { start, end, exceptions } = feedRange(index);
  if (!end || ymd <= end) return ymd;
  const day = ymdToUtc(ymd);
  const over = Math.round((day - ymdToUtc(end)) / 86_400_000);
  if (over > SUBSTITUTE_MAX_DAYS) return null;
  const firstBack = Math.ceil(over / 7);
  let best = null;
  for (let w = firstBack; w < firstBack + SUBSTITUTE_WEEKS; w++) {
    const cand = utcToYmd(day - w * 7 * 86_400_000);
    if (start && cand < start) break;
    const n = exceptions.get(cand) || 0;
    if (!best || n < best.n) best = { ymd: cand, n };
  }
  return best ? best.ymd : null;
}

const ROUTE_TYPE = { 0: 'ptTram', 1: 'ptMetro', 2: 'ptTrainS', 3: 'ptBusCity', 11: 'ptBusCity', 900: 'ptTram' };

// Alle Abfahrten je Haltestelle und Richtung im Zeitfenster [from, to] (ms)
function collect(index, divas, from, to) {
  const out = [];
  if (!index) return out;
  // Betriebstage, die das Fenster berühren (Fahrten nach Mitternacht haben Zeiten > 24:00)
  const days = [];
  for (let k = -1; k <= Math.ceil((to - from) / 86_400_000) + 1; k++) {
    const p = localParts(from + k * 86_400_000);
    const ymd = `${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}`;
    if (days.some((d) => d.ymd === ymd)) continue;
    const weekday = (new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 6) % 7;
    // GTFS: Zeiten zählen ab „Mittag minus 12 Stunden“
    const base = viennaTime(p.year, p.month, p.day, 12 * 3600) - 12 * 3600_000;
    const service = serviceDay(index, ymd);
    if (!service) continue;
    days.push({ ymd, service, weekday, base });
  }
  for (const diva of divas) {
    const entry = index.divas[diva];
    if (!entry || !entry.deps.length) continue;
    const station = (index.stations || []).find((s) => s.diva === diva) || {};
    const lines = new Map();
    for (const day of days) {
      for (const [t, ti] of entry.deps) {
        const ms = day.base + t * 1000;
        if (ms < from || ms > to) continue;
        const trip = index.trips[ti];
        if (!runsOn(index.calendar[trip.s], day.service, day.weekday)) continue;
        const route = index.routes[trip.r] || {};
        const key = `${route.n}|${trip.h}|${trip.d}`;
        let line = lines.get(key);
        if (!line) {
          line = {
            name: route.n, towards: trip.h, direction: trip.d, richtungsId: trip.d === 'R' ? '2' : '1',
            barrierFree: trip.w, type: ROUTE_TYPE[route.t] || 'ptBusCity', times: [],
          };
          lines.set(key, line);
        }
        line.times.push(ms);
      }
    }
    if (!lines.size) continue;
    for (const l of lines.values()) l.times = [...new Set(l.times)].sort((a, b) => a - b);
    out.push({ diva, station, lines: [...lines.values()] });
  }
  return out;
}

/**
 * Abfahrten aus dem Index im Format der WL-Echtzeit-Schnittstelle.
 * Liefert null, wenn für keine der Haltestellen Fahrplandaten vorliegen.
 */
function planMonitor(index, divas, now = Date.now(), horizonMin = 90) {
  const stations = collect(index, divas, now - 60_000, now + horizonMin * 60_000);
  if (!stations.length) return null;
  const monitors = stations.map(({ diva, station, lines }) => ({
    locationStop: {
      type: 'Feature',
      geometry: Number.isFinite(station.lat) ? { type: 'Point', coordinates: [station.lon, station.lat] } : null,
      properties: { name: diva, title: station.name || '', type: 'stop' },
    },
    lines: lines.map(({ times, ...l }) => ({
      ...l, realtimeSupported: false, trafficjam: false,
      departures: {
        departure: times.slice(0, 6).map((ms) => ({
          departureTime: { timePlanned: isoVienna(ms), countdown: Math.max(0, Math.round((ms - now) / 60_000)) },
        })),
      },
    })),
  }));
  return {
    data: { monitors },
    message: { value: 'Fahrplandaten (keine Echtzeit)', messageCode: 1, serverTime: isoVienna(now), planned: true },
  };
}

/**
 * Kompakter Fahrplan für den Browser (Speicher für den Fall, dass der Server
 * selbst nicht erreichbar ist). Zeiten als Sekunden ab „base“ (Unix-Sekunden).
 */
function planTimetable(index, divas, now = Date.now(), hours = 48) {
  const base = Math.floor(now / 60_000) * 60;
  const stations = collect(index, divas, now - 60_000, now + hours * 3600_000);
  if (!stations.length) return null;
  return {
    base,
    until: base + hours * 3600,
    stations: stations.map(({ diva, station, lines }) => ({
      diva,
      title: station.name || '',
      coords: Number.isFinite(station.lat) ? [station.lon, station.lat] : null,
      lines: lines.map(({ times, ...l }) => ({ ...l, t: times.map((ms) => Math.round(ms / 1000) - base) })),
    })),
  };
}

/* ------------------------------------------------------ Laden und Pflegen */

let index = null;
let known = new Map(); // diva -> { diva, name, lat, lon }
let busy = null;
let dirty = false;
let lookup = async () => null;

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
}

async function download(fetchTimeoutMs = 10 * 60_000) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const meta = (await readJson(META_FILE)) || {};
  const haveFeed = fs.existsSync(FEED_FILE);
  const headers = { 'User-Agent': 'departure-monitor/1.0' };
  if (haveFeed && meta.etag) headers['If-None-Match'] = meta.etag;
  if (haveFeed && meta.lastModified) headers['If-Modified-Since'] = meta.lastModified;
  const res = await fetch(GTFS_URL, { headers, signal: AbortSignal.timeout(fetchTimeoutMs) });
  if (res.status === 304) return false;
  if (!res.ok || !res.body) throw new Error(`GTFS HTTP ${res.status}`);
  const tmp = `${FEED_FILE}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  await zipEntries(tmp); // nur gültige Dateien übernehmen
  await fsp.rename(tmp, FEED_FILE);
  await fsp.writeFile(META_FILE, JSON.stringify({ etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), loaded: new Date().toISOString() }));
  return true;
}

async function rebuild() {
  if (busy) { dirty = true; return busy; }
  busy = (async () => {
    do {
      dirty = false;
      if (!fs.existsSync(FEED_FILE) || !known.size) break;
      const stations = [...known.values()];
      const t0 = Date.now();
      const next = await buildIndex(FEED_FILE, stations);
      index = next;
      await fsp.writeFile(INDEX_FILE, JSON.stringify(next)).catch(() => {});
      console.log(`Fahrplan-Index für ${stations.length} Haltestelle(n) in ${Math.round((Date.now() - t0) / 1000)} s erstellt`);
    } while (dirty);
  })().catch((e) => console.error('Fahrplan-Index fehlgeschlagen:', e.message)).finally(() => { busy = null; });
  return busy;
}

async function refresh() {
  try {
    const changed = await download();
    if (changed || !index) await rebuild();
  } catch (e) {
    console.warn('Fahrplandaten nicht aktualisiert:', e.message);
    if (!index) await rebuild();
  }
}

/**
 * Startet die Pflege: gespeicherten Index laden, Feed täglich aktualisieren.
 * stationLookup(diva) liefert { diva, name, lat, lon } aus der Haltestellenliste.
 */
async function start(stationLookup) {
  lookup = stationLookup;
  const saved = await readJson(INDEX_FILE);
  if (saved && saved.divas) {
    index = saved;
    for (const s of saved.stations || []) known.set(s.diva, s);
  }
  setTimeout(refresh, 15_000).unref();
  setInterval(refresh, REFRESH_MS).unref();
}

// Haltestellen merken, die ein Bildschirm anzeigt, und den Index bei Bedarf ergänzen
async function remember(divas) {
  let added = false;
  for (const diva of divas) {
    if (known.has(diva) || known.size >= MAX_DIVAS) continue;
    const st = await lookup(diva).catch(() => null);
    if (!st) continue;
    known.set(diva, st);
    added = true;
  }
  if (added && fs.existsSync(FEED_FILE)) rebuild();
}

function monitor(divas, now) {
  return planMonitor(index, divas, now);
}

function timetable(divas, now) {
  return planTimetable(index, divas, now);
}

function status() {
  return { divas: known.size, indexBuilt: index ? index.built : null, validUntil: index ? feedRange(index).end || null : null };
}

module.exports = { start, remember, monitor, timetable, status, buildIndex, planMonitor, planTimetable, zipEntries, splitCsv, viennaTime, isoVienna, matchStops, serviceDay, validUntil: (idx) => feedRange(idx).end || null };
